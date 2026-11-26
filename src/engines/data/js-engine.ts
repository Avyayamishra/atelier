/**
 * ATELIER — JS DATA ENGINE
 * Layer 1 (data engine), pure TypeScript, browser-side only.
 *
 * The always-available engine: it reads files with FileReader (progress
 * events), parses CSV / XLSX with the phase-2 detection pipeline
 * (encoding, delimiter, header row — every step overridable), infers
 * column types with presentations, profiles the dataset, computes the
 * deterministic intelligence report and answers aggregates with plain
 * JS. The DuckDB engine delegates parsing and profiling to this module.
 */

import { parseCsv } from "./csv";
import { detectDelimiter, detectEncodingFromBuffer, detectHeader } from "./detect";
import {
  inferColumnFull,
  normalizeCell,
  profileDataset,
  type ColumnInference,
  type InferenceContext,
} from "./infer";
import { foldCells } from "./aggregate-utils";
import { heavyIntelligence, heavyProfile } from "@/lib/perf/heavy";
import type {
  AggregateParams,
  AggregatePoint,
  CellValue,
  DataColumn,
  DataEngine,
  ImportDiagnostics,
  ParseOptions,
  ParsedDataset,
} from "./types";
import { extractSheet, parseXlsx, type RawSheet } from "./xlsx";

/** Truncate aggregate labels so charts stay readable. */
const LABEL_MAX = 40;
/** Default number of aggregate points returned. */
const DEFAULT_LIMIT = 8;
/** Characters of CSV text sampled for header detection. */
const HEADER_SAMPLE_CHARS = 65536;
/** Rows of the sample grid passed to the header heuristic. */
const HEADER_SAMPLE_ROWS = 50;

/** Let the browser paint / animate between heavy synchronous phases. */
function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Lowercased extension of a file name ("" when there is none). */
function extensionOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i < 0 ? "" : name.slice(i).toLowerCase();
}

/** File name without its extension. */
function stripExtension(name: string): string {
  const i = name.lastIndexOf(".");
  return i <= 0 ? name : name.slice(0, i);
}

/* ------------------------------------------------------------------ *
 * File reading (FileReader for progress, graceful fallback)
 * ------------------------------------------------------------------ */

function readWithFileReader(
  file: File,
  mode: "text" | "buffer",
  onChunk: (fraction: number) => void,
): Promise<string | ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (e: ProgressEvent) => {
      if (e.lengthComputable && e.total > 0) onChunk(e.loaded / e.total);
    };
    reader.onload = () => resolve(reader.result as string | ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read file."));
    reader.onabort = () => reject(new Error("File read was aborted."));
    if (mode === "text") reader.readAsText(file);
    else reader.readAsArrayBuffer(file);
  });
}

async function readFileBuffer(
  file: File,
  onChunk: (fraction: number) => void,
): Promise<ArrayBuffer> {
  if (typeof FileReader !== "undefined") {
    const result = await readWithFileReader(file, "buffer", onChunk);
    return result instanceof ArrayBuffer ? result : new ArrayBuffer(0);
  }
  return file.arrayBuffer(); // fallback when FileReader is unavailable
}

/* ------------------------------------------------------------------ *
 * Phase 2 pipeline helpers
 * ------------------------------------------------------------------ */

/**
 * Decode a buffer with the given encoding label, falling back to UTF-8
 * (non-fatal) when the label is unknown to the platform. The BOM is
 * stripped from the decoded text in every case.
 */
function decodeBuffer(
  buffer: ArrayBuffer,
  encoding: string,
): { text: string; encoding: string; note: string } {
  try {
    let text = new TextDecoder(encoding).decode(buffer);
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    return { text, encoding, note: "" };
  } catch {
    let text = new TextDecoder("utf-8").decode(buffer);
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    return { text, encoding: "utf-8", note: `Unknown encoding "${encoding}" — decoded as UTF-8` };
  }
}

/** Stringify one raw XLSX cell for the header heuristic (dates as ISO). */
function stringifyCell(value: unknown): string {
  if (value == null) return "";
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isNaN(time) ? "" : value.toISOString().slice(0, 10);
  }
  return String(value);
}

/**
 * Drop trailing columns whose header is empty and that carry no data
 * (a common artefact of trailing separators / stray sheet columns).
 */
function trimEmptyTrailingColumns(sheet: RawSheet): void {
  while (sheet.headers.length > 0) {
    const last = sheet.headers.length - 1;
    if (sheet.headers[last] !== "") break;
    let hasData = false;
    for (const row of sheet.rows) {
      const v = row[last] ?? null;
      if (v !== null && v !== "") {
        hasData = true;
        break;
      }
    }
    if (hasData) break;
    sheet.headers.pop();
    for (const row of sheet.rows) row.pop();
  }
}

/**
 * Infer column types (with presentations and formats), normalise every
 * cell of a raw grid and collect the inference hints for the profiler.
 */
function normalizeSheet(
  headers: string[],
  rawRows: unknown[][],
  ctx?: InferenceContext,
): { columns: DataColumn[]; rows: CellValue[][]; hints: Map<string, ColumnInference> } {
  const inferences: ColumnInference[] = headers.map((_, c) =>
    inferColumnFull(rawRows.map((row) => (c < row.length ? row[c] : null)), ctx),
  );
  const columns: DataColumn[] = headers.map((name, c) => {
    const inference = inferences[c];
    const column: DataColumn = { name, type: inference.type };
    if (inference.presentation !== undefined) column.presentation = inference.presentation;
    if (inference.currencySymbol !== undefined) column.currencySymbol = inference.currencySymbol;
    if (inference.dateFormat !== undefined) column.dateFormat = inference.dateFormat;
    return column;
  });
  const rows: CellValue[][] = rawRows.map((row) =>
    row.map((cell, c) =>
      normalizeCell(cell, c < inferences.length ? inferences[c].type : "unknown", ctx),
    ),
  );
  const hints = new Map<string, ColumnInference>();
  headers.forEach((name, c) => hints.set(name, inferences[c]));
  return { columns, rows, hints };
}

/* ------------------------------------------------------------------ *
 * The engine
 * ------------------------------------------------------------------ */

export class JsDataEngine implements DataEngine {
  readonly name = "Local engine";
  readonly id = "js" as const;

  async parse(
    file: File,
    onProgress?: (fraction: number) => void,
    options?: ParseOptions,
  ): Promise<ParsedDataset> {
    const emit = (fraction: number) => {
      if (onProgress) onProgress(Math.min(1, Math.max(0, fraction)));
    };

    const ext = extensionOf(file.name);
    const isCsv = ext === ".csv";
    const isExcel = ext === ".xlsx" || ext === ".xls";
    if (!isCsv && !isExcel) {
      throw new Error("Unsupported file type. Please choose a CSV or Excel file.");
    }

    const diagnostics: ImportDiagnostics = {
      encoding: "",
      encodingNote: "",
      delimiter: null,
      delimiterConfidence: 0,
      hasHeader: true,
      headerConfidence: 0,
      sheetNames: [],
      sheetName: null,
      warnings: [],
      rowErrors: 0,
    };

    emit(0.1); // read start

    // Reading occupies the first half of the progress bar (0.1 → 0.5).
    const readChunk = (f: number) => emit(Math.max(0.1, f * 0.5));
    let sheet: RawSheet;
    let inferContext: InferenceContext | undefined;

    if (isCsv) {
      const buffer = await readFileBuffer(file, readChunk);

      // -- encoding (user override wins; otherwise BOM + strict UTF-8 probe)
      let encoding: string;
      let encodingNote: string;
      if (options?.encoding !== undefined && options.encoding !== "") {
        encoding = options.encoding;
        encodingNote = "Encoding overridden by the user";
      } else {
        const detection = detectEncodingFromBuffer(buffer);
        encoding = detection.encoding;
        encodingNote = detection.note;
      }
      const decoded = decodeBuffer(buffer, encoding);
      if (decoded.note !== "") {
        encoding = decoded.encoding;
        encodingNote = decoded.note;
      }
      const text = decoded.text;

      // -- delimiter (user override wins; quoted-aware consistency scoring)
      const delimiterDetection = detectDelimiter(text);
      const delimiter = options?.delimiter ?? delimiterDetection.delimiter;

      // -- header row (detected on a parsed sample; user override wins)
      const sampleGrid = parseCsv(text.slice(0, HEADER_SAMPLE_CHARS), {
        delimiter,
        hasHeader: false,
      });
      const headerDetection = detectHeader(sampleGrid.rows.slice(0, HEADER_SAMPLE_ROWS));
      const hasHeader = options?.hasHeader ?? headerDetection.hasHeader;

      diagnostics.encoding = encoding;
      diagnostics.encodingNote = encodingNote;
      diagnostics.delimiter = delimiter;
      diagnostics.delimiterConfidence =
        options?.delimiter !== undefined ? 1 : delimiterDetection.confidence;
      diagnostics.hasHeader = headerDetection.hasHeader; // detection, before override
      diagnostics.headerConfidence =
        options?.hasHeader !== undefined ? 1 : headerDetection.confidence;

      // -- full parse with the effective delimiter / header decision
      const grid = parseCsv(text, { delimiter, hasHeader });
      diagnostics.warnings = grid.warnings;
      diagnostics.rowErrors = grid.rowErrors;
      sheet = { headers: grid.headers, rows: grid.rows, sheetName: "" };
      // Semicolon-delimited files use comma decimals ("1.234,56").
      inferContext = { euDecimalComma: delimiter === ";" };
    } else {
      const buffer = await readFileBuffer(file, readChunk);
      const parsed = await parseXlsx(buffer, { sheetName: options?.sheetName });

      // -- header row over the raw grid (stringified; user override wins)
      const stringGrid = parsed.grid
        .slice(0, HEADER_SAMPLE_ROWS)
        .map((row) => row.map(stringifyCell));
      const headerDetection = detectHeader(stringGrid);
      const hasHeader = options?.hasHeader ?? headerDetection.hasHeader;

      diagnostics.encoding = "binary";
      diagnostics.encodingNote = "Excel workbook — decoded structurally";
      diagnostics.delimiter = null;
      diagnostics.delimiterConfidence = 0;
      diagnostics.sheetNames = parsed.sheetNames;
      diagnostics.sheetName = parsed.sheetName;
      diagnostics.hasHeader = headerDetection.hasHeader; // detection, before override
      diagnostics.headerConfidence =
        options?.hasHeader !== undefined ? 1 : headerDetection.confidence;

      // Header-less sheets: row one becomes data, columns get "Column N".
      sheet = hasHeader ? parsed : extractSheet(parsed.grid, parsed.sheetName, false);
    }

    trimEmptyTrailingColumns(sheet);
    if (sheet.rows.length === 0) throw new Error("This file has no data rows.");
    if (sheet.headers.length === 0) throw new Error("This file has no data columns.");

    emit(0.6);
    await tick(); // yield: parse done, typing starts
    const { columns, rows, hints } = normalizeSheet(sheet.headers, sheet.rows, inferContext);
    emit(0.7);

    // Phase 12 — profiling and the intelligence study are the long blocks
    // of a large import; they run on the analysis worker when the browser
    // offers one (the deterministic result is identical either way).
    const profile = await heavyProfile(columns, rows, hints);
    emit(0.95);

    const intelligence = await heavyIntelligence(profile, columns, rows);
    emit(1);

    // Phase 8 — a workbook with several sheets imports as several datasets;
    // a specifically chosen sheet is named with its sheet so the archive
    // can tell the tables apart ("Ledger · Q3").
    const multiSheet =
      diagnostics.sheetNames.length > 1 && options?.sheetName !== undefined && options.sheetName !== "";
    const name = multiSheet
      ? `${stripExtension(file.name)} · ${diagnostics.sheetName ?? ""}`.trim()
      : stripExtension(file.name);

    return {
      kind: isCsv ? "csv" : "xlsx",
      sourceName: file.name,
      name,
      sizeBytes: file.size,
      columns,
      rows,
      profile,
      diagnostics,
      intelligence,
    };
  }

  profile(columns: DataColumn[], rows: CellValue[][]): ReturnType<DataEngine["profile"]> {
    return profileDataset(columns, rows);
  }

  async aggregate(params: AggregateParams): Promise<AggregatePoint[]> {
    const groupIdx = params.columns.findIndex((c) => c.name === params.groupBy);
    if (groupIdx < 0) return [];
    const metricIdx =
      params.metric != null && params.op !== "count"
        ? params.columns.findIndex((c) => c.name === params.metric)
        : -1;
    const countOnly = metricIdx < 0 || params.op === "count";

    interface Group {
      count: number;
      cells: CellValue[];
    }
    const groups = new Map<string, Group>();
    for (const row of params.rows) {
      // Null group values are skipped entirely (never counted as a group).
      const key = row[groupIdx] ?? null;
      if (key === null) continue;
      // Dates are stored as ISO strings; text/booleans stringified — one key form.
      const label = String(key);
      let g = groups.get(label);
      if (!g) {
        g = { count: 0, cells: [] };
        groups.set(label, g);
      }
      g.count++;
      if (!countOnly) g.cells.push(row[metricIdx] ?? null);
    }

    const points: AggregatePoint[] = [];
    for (const [label, g] of groups) {
      let value: number;
      if (params.op === "count") value = g.count;
      else if (countOnly) value = g.count; // no metric column at all
      else {
        const folded = foldCells(g.cells, params.op, params.percentileP ?? 50);
        value = folded ?? 0; // empty groups score 0 (avg included)
      }
      const trimmed = label.length > LABEL_MAX ? label.slice(0, LABEL_MAX) : label;
      points.push({ label: trimmed, value });
    }

    points.sort(
      (a, b) => b.value - a.value || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0),
    );
    const limit = params.limit ?? DEFAULT_LIMIT;
    return points.slice(0, Math.max(0, limit));
  }
}

/** Singleton used by the facade and by the DuckDB engine (parse / profile). */
export const jsEngine = new JsDataEngine();
