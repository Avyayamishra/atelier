/**
 * ATELIER — IMPORT DETECTION (ENCODING / DELIMITER / HEADER)
 * Layer 1 (data engine), pure TypeScript, browser-side only.
 *
 * Deterministic import-time detection used before a file is parsed: the
 * text encoding (BOM sniffing plus a strict UTF-8 probe, with a
 * Windows-1252 recovery path), the field delimiter (quoted-aware
 * consistency scoring over the first sampled lines) and the header-row
 * decision (type-family mismatch between row one and the data majority).
 * Everything is a pure function of the input bytes — no randomness, no
 * clock, no network. XLSX workbooks are binary and skip this module; the
 * caller decides what applies.
 */

import { countFields } from "./csv";
import { cellFamily } from "./infer";

/** Bytes inspected when detecting an encoding (BOM + strict UTF-8 probe). */
const ENCODING_PROBE_BYTES = 65536;
/** Lines sampled when scoring delimiter candidates. */
const DELIMITER_SAMPLE_LINES = 50;
/** Characters of text sampled when scoring delimiter candidates. */
const DELIMITER_SAMPLE_CHARS = 65536;
/** Candidate delimiters, in tie-break order. */
const DELIMITER_CANDIDATES = [",", ";", "\t", "|"];
/** Rows sampled by the header heuristic (row one plus the data rows). */
const HEADER_SAMPLE_ROWS = 50;
/** Share of columns that must look like labels to declare a header. */
const HEADER_MISMATCH_THRESHOLD = 0.5;
/** Header cells that look like identifiers (letters, no pure numerics). */
const HEADER_LABEL_RE = /^[A-Za-z][A-Za-z0-9 _\-()/]*$/;

/* ------------------------------------------------------------------ *
 * Encoding
 * ------------------------------------------------------------------ */

export interface EncodingDetection {
  encoding: string;
  note: string;
}

/**
 * Detect the encoding of a file from its first 64KB: BOM sniffing first
 * (UTF-8 / UTF-16 LE / UTF-16 BE), then a strict UTF-8 decode probe; any
 * invalid sequence falls back to Windows-1252, which decodes any byte.
 */
export async function detectEncoding(file: File): Promise<EncodingDetection> {
  const head = await file.slice(0, ENCODING_PROBE_BYTES).arrayBuffer();
  return detectEncodingFromBuffer(head);
}

/**
 * Core of detectEncoding over an already-read buffer, so the JS engine can
 * reuse the bytes it already holds instead of slicing the file again.
 */
export function detectEncodingFromBuffer(head: ArrayBuffer): EncodingDetection {
  const bytes = new Uint8Array(head);
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { encoding: "utf-8", note: "UTF-8 with BOM" };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { encoding: "utf-16le", note: "UTF-16 LE" };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { encoding: "utf-16be", note: "UTF-16 BE" };
  }
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(head);
    return { encoding: "utf-8", note: "UTF-8" };
  } catch {
    return {
      encoding: "windows-1252",
      note: "Windows-1252 — recovered from invalid UTF-8",
    };
  }
}

/* ------------------------------------------------------------------ *
 * Delimiter
 * ------------------------------------------------------------------ */

export interface DelimiterDetection {
  delimiter: string;
  confidence: number;
  runnerUp?: string;
}

/**
 * Detect the field delimiter from up to the first 50 non-empty lines (64KB
 * of text). Every candidate is scored by the share of sampled lines whose
 * quoted-aware field count equals the modal count — a modal count below 2
 * scores zero. The highest score wins; ties prefer the larger modal field
 * count, then the candidate order ",", ";", tab, "|". A file where no
 * candidate ever reaches two fields is treated as single-column.
 */
export function detectDelimiter(text: string): DelimiterDetection {
  let sample = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text; // UTF-8 BOM
  if (sample.length > DELIMITER_SAMPLE_CHARS) sample = sample.slice(0, DELIMITER_SAMPLE_CHARS);

  const lines: string[] = [];
  let start = 0;
  while (lines.length < DELIMITER_SAMPLE_LINES && start <= sample.length) {
    const lf = sample.indexOf("\n", start);
    const cr = sample.indexOf("\r", start);
    let end = lf === -1 ? sample.length : lf;
    if (cr !== -1 && (end === sample.length || cr < end)) end = cr;
    const line = sample.slice(start, end);
    if (line.trim() !== "") lines.push(line);
    if (lf === -1 && cr === -1) break;
    start = end + 1;
  }

  const singleColumn: DelimiterDetection = { delimiter: ",", confidence: 0.2 };
  if (lines.length === 0) return singleColumn;

  const scored = DELIMITER_CANDIDATES.map((candidate) => {
    const counts = new Map<number, number>();
    for (const line of lines) {
      const fields = countFields(line, candidate);
      counts.set(fields, (counts.get(fields) ?? 0) + 1);
    }
    // Modal field count; histogram ties prefer the larger field count.
    let modal = 0;
    let modalHits = 0;
    for (const [fields, hits] of counts) {
      if (hits > modalHits || (hits === modalHits && fields > modal)) {
        modal = fields;
        modalHits = hits;
      }
    }
    return {
      delimiter: candidate,
      score: modal >= 2 ? modalHits / lines.length : 0,
      modal,
    };
  });

  // Highest score, then larger modal field count; Array#sort is stable, so
  // full ties keep the candidate order above.
  const ranked = [...scored].sort((a, b) => b.score - a.score || b.modal - a.modal);
  const best = ranked[0];
  if (best.modal < 2) return singleColumn; // no candidate reached ≥ 2 fields
  return {
    delimiter: best.delimiter,
    confidence: best.score,
    runnerUp: ranked.length > 1 && ranked[1].score > 0 ? ranked[1].delimiter : undefined,
  };
}

/* ------------------------------------------------------------------ *
 * Header row
 * ------------------------------------------------------------------ */

export interface HeaderDetection {
  hasHeader: boolean;
  confidence: number;
  note: string;
}

/**
 * Decide whether the first row of a raw string grid is a header. The
 * decision is driven by two signals: label-over-numeric/date family
 * mismatches between row one and the data majority (≥ 50% of columns →
 * header), and a numeric row one continuing numeric data (→ no header).
 * Uniqueness and identifier-likeness only refine the explanatory note.
 * Samples at most 50 rows; deterministic; never throws.
 */
export function detectHeader(rows: string[][]): HeaderDetection {
  const sample = rows.slice(0, HEADER_SAMPLE_ROWS);
  if (sample.length === 0) {
    return { hasHeader: true, confidence: 0.5, note: "Empty grid — header assumed" };
  }
  const headerRow = sample[0];
  const dataRows = sample.slice(1);
  if (dataRows.length === 0) {
    return { hasHeader: true, confidence: 0.6, note: "Only one row — treated as a header" };
  }

  let width = headerRow.length;
  for (const row of dataRows) {
    if (row.length > width) width = row.length;
  }

  let columnsWithData = 0; // columns whose data rows agree on a family
  let numericMajorityColumns = 0;
  let labelMismatches = 0; // text header above numeric / date data
  let numericMismatches = 0;
  let dateMismatches = 0;
  let rowOneNonEmpty = 0;
  let rowOneNumeric = 0;
  const rowOneValues: string[] = [];

  for (let c = 0; c < width; c++) {
    const headerCell = headerRow[c] ?? "";
    const headerFam = cellFamily(headerCell);
    if (headerFam !== "empty") {
      rowOneNonEmpty++;
      rowOneValues.push(headerCell.trim());
    }
    if (headerFam === "number") rowOneNumeric++;

    // Data majority family — equal counts keep the first family seen
    // (deterministic: rows are scanned top-down).
    const familyCounts = new Map<string, number>();
    for (const row of dataRows) {
      const fam = cellFamily(row[c] ?? "");
      if (fam === "empty") continue;
      familyCounts.set(fam, (familyCounts.get(fam) ?? 0) + 1);
    }
    let majority: string | null = null;
    let majorityHits = 0;
    for (const [fam, hits] of familyCounts) {
      if (hits > majorityHits) {
        majority = fam;
        majorityHits = hits;
      }
    }
    if (majority === null) continue;
    columnsWithData++;
    if (majority === "number") numericMajorityColumns++;
    if ((majority === "number" || majority === "date") && headerFam === "text") {
      labelMismatches++;
      if (majority === "number") numericMismatches++;
      else dateMismatches++;
    }
  }

  const mismatchFraction = columnsWithData > 0 ? labelMismatches / columnsWithData : 0;
  const rowOneNumericMajority = rowOneNonEmpty > 0 && rowOneNumeric / rowOneNonEmpty > 0.5;
  const dataNumericMajority =
    columnsWithData > 0 && numericMajorityColumns / columnsWithData > 0.5;

  // (a) labels above numbers / dates → header.
  if (mismatchFraction >= HEADER_MISMATCH_THRESHOLD) {
    return {
      hasHeader: true,
      confidence: 0.9,
      note: numericMismatches >= dateMismatches ? "Labels above numbers" : "Labels above dates",
    };
  }
  // (c) a numeric row one continuing numeric data → no header.
  if (rowOneNumericMajority && dataNumericMajority) {
    return { hasHeader: false, confidence: 0.85, note: "Values continue past row one" };
  }
  // Default: header, with the supporting signals refining the note.
  const allNonEmptyUnique =
    rowOneNonEmpty === width &&
    width > 0 &&
    new Set(rowOneValues).size === rowOneValues.length;
  const identifierish =
    rowOneValues.length > 0 && rowOneValues.every((value) => HEADER_LABEL_RE.test(value));
  return {
    hasHeader: true,
    confidence: 0.6,
    note:
      allNonEmptyUnique && identifierish
        ? "Row one looks like column names"
        : "No strong signal — row one treated as a header",
  };
}
