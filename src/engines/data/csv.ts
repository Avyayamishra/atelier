/**
 * ATELIER — CSV READER / WRITER
 * Layer 1 (data engine), pure TypeScript, browser-side only.
 *
 * A dependency-free, RFC-4180-style CSV parser and serializer. It is
 * deliberately small and forgiving: quoted fields with escaped double
 * quotes (""), LF / CRLF line endings (also inside quoted fields),
 * delimiter sniffing and ragged-row normalisation. Dates and numbers
 * stay raw strings here — typing happens in infer.ts.
 *
 * PHASE 2 adds explicit delimiter / header control, "Column N" names for
 * header-less files and ragged-row diagnostics against the modal field
 * count (warnings capped at 20), while keeping the quoted-field core and
 * the no-argument behaviour of phase 1 intact.
 */

import type { CellValue, DataColumn, ImportWarning } from "./types";

/** Delimiter used when sniffing finds nothing more specific. */
const DEFAULT_DELIMITER = ",";
/** Ragged-row warnings surfaced through the import diagnostics. */
const WARNINGS_LIMIT = 20;

/**
 * Detect the field delimiter from the first non-empty raw line.
 * Rule: a line containing ";" or a tab but no "," selects ";" / "\t",
 * otherwise "," is used.
 */
function sniffDelimiter(text: string): string {
  // Cheap scan for the first non-empty raw line (no full split of the buffer).
  let line = "";
  let start = 0;
  while (start <= text.length) {
    const lf = text.indexOf("\n", start);
    const cr = text.indexOf("\r", start);
    let end = lf === -1 ? text.length : lf;
    if (cr !== -1 && (end === text.length || cr < end)) end = cr;
    const candidate = text.slice(start, end);
    if (candidate.trim() !== "") {
      line = candidate;
      break;
    }
    if (lf === -1 && cr === -1) break;
    start = end + 1;
  }
  if (line.includes(",")) return DEFAULT_DELIMITER;
  if (line.includes(";")) return ";";
  if (line.includes("\t")) return "\t";
  return DEFAULT_DELIMITER;
}

/** Explicit parse control; anything undefined keeps the phase-1 defaults. */
export interface CsvParseOptions {
  delimiter?: string;
  hasHeader?: boolean;
}

/** Result of parseCsv, including the ragged-row diagnostics of phase 2. */
export interface CsvParseResult {
  headers: string[];
  rows: string[][];
  warnings: ImportWarning[];
  rowErrors: number;
  delimiter: string;
}

/**
 * Count the fields of one raw line for a candidate delimiter, honouring
 * double-quoted fields ("" escapes a quote) exactly like the parser.
 * Shared with detect.ts for delimiter scoring.
 */
export function countFields(line: string, delimiter: string): number {
  let separators = 0;
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line.charAt(i);
    if (inQuotes) {
      if (ch === '"') {
        if (line.charAt(i + 1) === '"') i++; // escaped quote ("")
        else inQuotes = false;
      }
      continue;
    }
    if (ch === '"') inQuotes = true;
    else if (ch === delimiter) separators++;
  }
  return separators + 1;
}

/**
 * Parse CSV text into a header row and raw string rows.
 *
 * - Strips a UTF-8 BOM.
 * - Honours quoted fields ("" escapes a literal quote) including
 *   embedded commas and newlines, for both LF and CRLF files.
 * - Uses opts.delimiter when given, otherwise the phase-1 sniff; with
 *   hasHeader === false the first record becomes a data row and columns
 *   are named "Column 1..N" (N = width of the widest row).
 * - Pads short rows with "" and truncates rows longer than the header,
 *   reporting data rows whose field count differs from the modal count
 *   (rowErrors; the first 20 as warnings with 1-based data row numbers).
 * - Drops trailing empty lines (a lone empty record).
 */
export function parseCsv(text: string, opts?: CsvParseOptions): CsvParseResult {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // UTF-8 BOM

  const delim = opts?.delimiter ?? sniffDelimiter(text);
  const hasHeader = opts?.hasHeader ?? true;
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (inQuotes) {
      if (ch === '"') {
        if (text.charAt(i + 1) === '"') {
          field += '"'; // escaped quote ("")
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch; // any character, including commas and newlines
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      record.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text.charAt(i + 1) === "\n") i++; // CRLF
      record.push(field);
      field = "";
      records.push(record);
      record = [];
    } else {
      field += ch;
    }
  }
  // Flush the final field/record when the text does not end with a newline.
  if (field !== "" || record.length > 0) {
    record.push(field);
    records.push(record);
  }

  // Skip trailing empty lines (records that are exactly [""]).
  while (records.length > 0) {
    const last = records[records.length - 1];
    if (last.length === 1 && last[0] === "") records.pop();
    else break;
  }

  if (records.length === 0) {
    return { headers: [], rows: [], warnings: [], rowErrors: 0, delimiter: delim };
  }

  // Header row vs generated "Column N" names for header-less files.
  let headers: string[];
  let dataRecords: string[][];
  if (hasHeader) {
    headers = records[0];
    dataRecords = records.slice(1);
  } else {
    let width = 0;
    for (const rec of records) {
      if (rec.length > width) width = rec.length;
    }
    headers = Array.from({ length: width }, (_, i) => `Column ${i + 1}`);
    dataRecords = records;
  }

  // Modal field count across the data rows. Exact ties prefer the header
  // width (the schema the file announced), then the larger field count.
  const counts = new Map<number, number>();
  for (const rec of dataRecords) {
    counts.set(rec.length, (counts.get(rec.length) ?? 0) + 1);
  }
  let modal = 0;
  let modalHits = 0;
  let modalPreferred = false;
  for (const [fields, hits] of counts) {
    const preferred = hasHeader && fields === headers.length;
    if (
      hits > modalHits ||
      (hits === modalHits && preferred && !modalPreferred) ||
      (hits === modalHits && preferred === modalPreferred && fields > modal)
    ) {
      modal = fields;
      modalHits = hits;
      modalPreferred = preferred;
    }
  }

  const warnings: ImportWarning[] = [];
  let rowErrors = 0;
  const rows: string[][] = [];
  for (let r = 0; r < dataRecords.length; r++) {
    const rec = dataRecords[r];
    if (modal > 0 && rec.length !== modal) {
      rowErrors++;
      if (warnings.length < WARNINGS_LIMIT) {
        const action = rec.length < modal ? "padded" : "extra fields dropped";
        warnings.push({
          row: r + 1,
          message: `expected ${modal} fields, found ${rec.length} — ${action}`,
        });
      }
    }
    const normalized: string[] = [];
    for (let c = 0; c < headers.length; c++) normalized.push(c < rec.length ? rec[c] : "");
    rows.push(normalized); // short rows padded, longer rows truncated
  }
  return { headers, rows, warnings, rowErrors, delimiter: delim };
}

/**
 * Serialize a typed dataset back to CSV. Used to register datasets with
 * DuckDB (duck-engine.ts) and for future export features.
 *
 * Fields containing a comma, a double quote or a line break are quoted,
 * quotes are doubled per RFC 4180, dates (already ISO strings) pass
 * through untouched and numbers are written without thousand separators.
 */
export function rowsToCsv(columns: DataColumn[], rows: CellValue[][]): string {
  const cell = (v: CellValue | undefined): string => {
    const value = v === undefined ? null : v;
    if (value === null) return "";
    const s = typeof value === "number" && !Number.isFinite(value) ? "" : String(value);
    return /["\r\n,]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };

  const out: string[] = [columns.map((c) => cell(c.name)).join(",")];
  for (const row of rows) {
    const fields: string[] = [];
    for (let c = 0; c < columns.length; c++) fields.push(cell(row[c]));
    out.push(fields.join(","));
  }
  return out.join("\n");
}
