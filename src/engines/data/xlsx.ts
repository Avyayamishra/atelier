/**
 * ATELIER — XLSX READER
 * Layer 1 (data engine), browser-side only.
 *
 * Thin wrapper around SheetJS (the "xlsx" package). The library is loaded
 * with a DYNAMIC import inside the function so it never loads during SSR
 * or when the user only ever opens CSV files. Cells are returned as raw
 * unknown values (numbers, strings, booleans, Dates); column typing and
 * normalisation happen in infer.ts, exactly like the CSV path.
 *
 * PHASE 2 returns every worksheet name of the workbook (so the import
 * review can offer a sheet switch) plus the raw grid of the sheet that was
 * read, and lets the caller choose the sheet. extractSheet now also
 * supports header-less grids ("Column N" names, first row kept as data).
 */

/** A sheet grid: first row = headers, remaining rows = raw cells. */
export interface RawSheet {
  headers: string[];
  rows: unknown[][];
  sheetName: string;
}

/**
 * A worksheet read from a workbook: the extracted sheet (header assumed,
 * exactly like phase 1), the raw header:1 grid it came from (used by the
 * JS engine for header detection) and every worksheet name.
 */
export interface XlsxSheet extends RawSheet {
  sheetNames: string[];
  grid: unknown[][];
}

/** Options controlling which worksheet gets read. */
export interface XlsxReadOptions {
  sheetName?: string;
}

/**
 * Read a worksheet of an Excel workbook: opts.sheetName when given (a
 * missing sheet is a hard error), otherwise the first usable sheet in tab
 * order (at least 2 rows and 1 column). Returns the extracted sheet, the
 * raw grid and every worksheet name.
 */
export async function parseXlsx(
  buffer: ArrayBuffer,
  opts?: XlsxReadOptions,
): Promise<XlsxSheet> {
  const XLSX = await import("xlsx"); // dynamic: keeps SheetJS out of the SSR bundle
  const workbook = XLSX.read(buffer, { type: "array", cellDates: true });

  let sheetName: string | null = null;
  let grid: unknown[][] | null = null;

  const requested = opts?.sheetName;
  if (requested !== undefined && requested !== "") {
    if (!workbook.SheetNames.includes(requested) || !workbook.Sheets[requested]) {
      throw new Error(`Sheet "${requested}" was not found in this workbook.`);
    }
    sheetName = requested;
    grid = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[requested], {
      header: 1,
      raw: true,
      defval: "",
    });
  } else {
    for (const name of workbook.SheetNames) {
      const sheet = workbook.Sheets[name];
      if (!sheet) continue;
      const candidateGrid = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        raw: true,
        defval: "",
      });
      if (candidateGrid.length >= 2 && candidateGrid[0].length >= 1) {
        sheetName = name;
        grid = candidateGrid;
        break;
      }
    }
  }

  if (sheetName === null || grid === null) {
    throw new Error("This file has no data rows.");
  }
  const extracted = extractSheet(grid, sheetName);
  return { ...extracted, sheetNames: workbook.SheetNames, grid };
}

/**
 * Convert a header-1 grid into the shared raw-sheet shape.
 *
 * With hasHeader (default, phase-1 behaviour): the first row is the
 * header; empty header cells become "Column N" and columns whose header
 * is empty AND whose every data cell is empty are dropped.
 *
 * With hasHeader false: the first row stays data, columns are named
 * "Column 1..N" (N = width of the widest row) and only columns that carry
 * data are kept.
 */
export function extractSheet(grid: unknown[][], sheetName: string, hasHeader = true): RawSheet {
  const headerRow = hasHeader ? (grid[0] ?? []) : [];
  const dataRows = hasHeader ? grid.slice(1) : grid;
  let width = headerRow.length;
  if (!hasHeader) {
    for (const row of grid) {
      if (row.length > width) width = row.length;
    }
  }

  // Keep a column when its header is non-empty, or when it carries data.
  const keptColumns: number[] = [];
  for (let c = 0; c < width; c++) {
    const rawHeader = headerRow[c];
    const headerText = rawHeader == null ? "" : String(rawHeader).trim();
    if (hasHeader && headerText !== "") {
      keptColumns.push(c);
      continue;
    }
    let hasData = false;
    for (const row of dataRows) {
      const v = c < row.length ? row[c] : "";
      if (v !== "" && v != null) {
        hasData = true;
        break;
      }
    }
    if (hasData) keptColumns.push(c);
  }

  const headers = keptColumns.map((c, i) => {
    if (!hasHeader) return `Column ${i + 1}`;
    const rawHeader = headerRow[c];
    const text = rawHeader == null ? "" : String(rawHeader).trim();
    return text === "" ? `Column ${i + 1}` : text;
  });
  const rows = dataRows.map((row) =>
    keptColumns.map((c) => (c < row.length ? row[c] : "")),
  );
  return { headers, rows, sheetName };
}
