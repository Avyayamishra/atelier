/**
 * ATELIER — TYPE INFERENCE, CELL NORMALISATION & PROFILING
 * Layer 1 (data engine), pure TypeScript, browser-side only.
 *
 * Raw parsed cells (strings from CSV, numbers / strings / Dates / booleans
 * from XLSX) are classified per column, converted to the canonical
 * CellValue representation and statistically profiled in a single pass.
 *
 * PHASE 2 extends the numeric family with currency, percent and
 * parenthesised-negative forms (plus EU decimal-comma values when the
 * caller enables them for semicolon-delimited files), detects
 * presentations and source date formats (inferColumnFull), decides each
 * column's semantic role, and adds quartiles, outliers, histograms,
 * duplicates and date spans to the profile. Everything is deterministic.
 */

import type {
  CellValue,
  ColumnProfile,
  ColumnType,
  DataColumn,
  DatasetProfile,
  NumericPresentation,
  SemanticRole,
} from "./types";

/* ------------------------------------------------------------------ *
 * Regular expressions / limits
 * ------------------------------------------------------------------ */

/**
 * Strict numeric literal: optional sign, integer part with optional
 * thousand separators ("1,234,567"), optional fractional part, optional
 * exponent. Anything else ("$1,234", "42%", "12 kg") is text.
 */
const NUMBER_RE =
  /^[+-]?((\d{1,3}(,\d{3})+|\d+)(\.\d+)?|\.\d+)([eE][+-]?\d+)?$/;

/** ISO-like: 2024-06-14 / 2024/6/4, optionally followed by a time part. */
const ISO_DATE_RE = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ].*)?$/;
/** US format: MM/DD/YYYY (slash-separated only). */
const US_DATE_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
/** European format: DD-MM-YYYY (dash-separated only, day must be > 12). */
const EU_DATE_RE = /^(\d{1,2})-(\d{1,2})-(\d{4})$/;

/** Numeric body shared by the currency / percent families below. */
const NUMERIC_BODY = "((?:\\d{1,3}(?:,\\d{3})*|\\d+)(?:\\.\\d+)?)";
/** Leading currency symbol: "$1,234.56", "€ 1.234,56" (EU handled apart). */
const CURRENCY_LEAD_RE = new RegExp(`^[$€£¥₹]\\s?[-+]?${NUMERIC_BODY}$`);
/** Trailing currency symbol: "1,234.56$", "1234 €". */
const CURRENCY_TRAIL_RE = new RegExp(`^[-+]?${NUMERIC_BODY}\\s?[$€£¥₹]$`);
/** Leading 3-letter currency code: "USD 1,234.56". */
const CURRENCY_CODE_LEAD_RE = new RegExp(
  `^(USD|EUR|GBP|JPY|CNY|INR|AUD|CAD|CHF)\\s?[-+]?${NUMERIC_BODY}$`,
  "i",
);
/** Trailing 3-letter currency code: "1,234.56 USD". */
const CURRENCY_CODE_TRAIL_RE = new RegExp(
  `^[-+]?${NUMERIC_BODY}\\s?(USD|EUR|GBP|JPY|CNY|INR|AUD|CAD|CHF)$`,
  "i",
);
/** Percent: numeric body plus an optional space and "%". */
const PERCENT_RE = new RegExp(`^[-+]?${NUMERIC_BODY}\\s?%$`);
/** EU decimal comma: "1.234,56" (dot thousands, comma decimals). */
const EU_DECIMAL_RE = /^[+-]?\d{1,3}(\.\d{3})*,\d+$/;
/**
 * EU numeric body: dot thousands, comma decimals — "1.234,56". Used for
 * the EU percent / currency variants, checked BEFORE the US readings so
 * "1.234,56 EUR" and "25,9%" parse inside semicolon-delimited files.
 */
const EU_NUMERIC_BODY = "((?:\\d{1,3}(?:\\.\\d{3})*|\\d+),\\d+)";
/** EU percent: "25,9%" (comma decimal, dot thousands). */
const EU_PERCENT_RE = new RegExp(`^[-+]?${EU_NUMERIC_BODY}\\s?%$`);
/** EU currency, glyph on either side: "€ 1.234,56", "1.234,56 €". */
const EU_CURRENCY_LEAD_RE = new RegExp(`^[$€£¥₹]\\s?[-+]?${EU_NUMERIC_BODY}$`);
const EU_CURRENCY_TRAIL_RE = new RegExp(`^[-+]?${EU_NUMERIC_BODY}\\s?[$€£¥₹]$`);
/** EU currency, 3-letter code on either side: "EUR 1.234,56", "1.234,56 EUR". */
const EU_CURRENCY_CODE_LEAD_RE = new RegExp(
  `^(USD|EUR|GBP|JPY|CNY|INR|AUD|CAD|CHF)\\s?[-+]?${EU_NUMERIC_BODY}$`,
  "i",
);
const EU_CURRENCY_CODE_TRAIL_RE = new RegExp(
  `^[-+]?${EU_NUMERIC_BODY}\\s?(USD|EUR|GBP|JPY|CNY|INR|AUD|CAD|CHF)$`,
  "i",
);
/** Parenthesised negative: "(1,234)". */
const PARENTHESIZED_RE = /^\((.+)\)$/;

/** Canonical UUID shape (8-4-4-4-12 hex digits). */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Id-ish suffix tokens: the FINAL word of an identifier name ("Order ID",
 * "Invoice No", "Product Code", "Customer Number", "SKU", "Reference").
 * Bare entity nouns ("Product", "Customer", "Region", "Order") are
 * deliberately excluded — they slice data, they do not key rows.
 */
const ID_SUFFIX_TOKENS = new Set([
  "id",
  "ids",
  "uuid",
  "guid",
  "sku",
  "key",
  "code",
  "ref",
  "reference",
  "no",
  "num",
  "number",
  "index",
  "seq",
  "sequence",
]);

/**
 * True when a column NAME declares an identifier. "OrderID" / "ORDER_ID" /
 * "Order id" / "Invoice No." all normalise to the same token tail, so each
 * matches; "Notes" (a "no" substring) and bare "Product" do not.
 */
function identifierByName(name: string): boolean {
  // Split camelCase joins ("OrderID" → "Order ID") before tokenising.
  const spaced = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
  const tokens = spaced.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (tokens.length === 0) return false;
  return ID_SUFFIX_TOKENS.has(tokens[tokens.length - 1]);
}

/** Maximum non-null values sampled while inferring a column type. */
const INFERENCE_SAMPLE = 2000;
/** A column is classified only when at least 95% of the sampled values agree. */
const CONFIDENCE = 0.95;
/** Distinct counting stops (and reports "capped") beyond this cardinality. */
const DISTINCT_CAP = 10000;
/** Median / stdDev are only computed up to this many rows. */
const HEAVY_STATS_ROW_LIMIT = 500000;
/** Number of representative sample values kept per column. */
const SAMPLE_SIZE = 6;
/** Number of top values kept for text columns. */
const TOP_VALUES = 8;
/** Values probed per column for UUID shape (semantic roles). */
const UUID_PROBE_SIZE = 20;
/** Distinct text values probed for geography detection. */
const GEOGRAPHY_PROBE_SIZE = 20;
/** A presentation needs ≥ 80% family agreement among sampled values. */
const PRESENTATION_THRESHOLD = 0.8;
/** Geography needs ≥ 70% of the top distinct values in the dictionary. */
const GEOGRAPHY_THRESHOLD = 0.7;
/** Text columns stay dimensions up to this cardinality. */
const DIMENSION_MAX_DISTINCT = 50;
/** A numeric column counts as a key when its values are exactly unique. */
const NEAR_UNIQUE_RATIO = 0.95;
/** Histogram bins used for numeric columns. */
const HISTOGRAM_BINS = 16;
/** One day in milliseconds (UTC day arithmetic). */
const DAY_MS = 86400000;

/**
 * Curated geography dictionary — continents, the ~60 most common world
 * countries (with aliases), the US states and generic region labels.
 * Values are matched case-insensitively after trimming.
 */
const GEO_DICTIONARY = new Set<string>([
  // continents
  "africa", "antarctica", "asia", "europe", "north america", "south america", "oceania",
  // generic regions
  "north", "south", "east", "west", "central", "northern", "southern", "eastern",
  "western", "emea", "apac", "latam", "global", "national", "regional",
  // world countries (with common aliases)
  "united states", "united states of america", "usa", "us", "u.s.", "america",
  "canada", "mexico", "brazil", "argentina", "chile", "colombia", "peru",
  "venezuela", "uruguay", "ecuador", "bolivia", "paraguay",
  "united kingdom", "uk", "u.k.", "great britain", "britain", "england", "scotland",
  "wales", "northern ireland", "ireland",
  "france", "germany", "italy", "spain", "portugal", "netherlands", "the netherlands",
  "belgium", "switzerland", "austria", "sweden", "norway", "denmark", "finland",
  "iceland", "luxembourg", "monaco", "greece", "turkey", "russia", "ukraine",
  "poland", "czech republic", "czechia", "hungary", "romania", "bulgaria", "croatia",
  "slovakia", "slovenia", "estonia", "latvia", "lithuania", "serbia", "belarus",
  "china", "japan", "india", "south korea", "korea", "north korea", "taiwan",
  "hong kong", "singapore", "indonesia", "malaysia", "thailand", "vietnam",
  "philippines", "pakistan", "bangladesh", "sri lanka", "nepal",
  "saudi arabia", "united arab emirates", "uae", "qatar", "kuwait", "bahrain",
  "oman", "israel", "jordan", "lebanon",
  "australia", "new zealand",
  "egypt", "nigeria", "kenya", "south africa", "morocco", "ghana", "ethiopia",
  "tanzania", "uganda", "zimbabwe", "senegal", "ivory coast",
  // US states (+ DC)
  "alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut",
  "delaware", "florida", "georgia", "hawaii", "idaho", "illinois", "indiana", "iowa",
  "kansas", "kentucky", "louisiana", "maine", "maryland", "massachusetts", "michigan",
  "minnesota", "mississippi", "missouri", "montana", "nebraska", "nevada",
  "new hampshire", "new jersey", "new mexico", "new york", "north carolina",
  "north dakota", "ohio", "oklahoma", "oregon", "pennsylvania", "rhode island",
  "south carolina", "south dakota", "tennessee", "texas", "utah", "vermont",
  "virginia", "washington", "west virginia", "wisconsin", "wyoming",
  "district of columbia",
]);

/* ------------------------------------------------------------------ *
 * Date parsing (shared by inference and normalisation)
 * ------------------------------------------------------------------ */

/** Sanity-check a calendar date via a round-trip through Date.UTC. */
function isValidDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
  );
}

/** Format y / m / d as a zero-padded ISO string (YYYY-MM-DD). */
function isoOf(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * Parse a raw string into an ISO date (YYYY-MM-DD) or null.
 *
 * Accepted: Date objects (elsewhere), YYYY-MM-DD, YYYY/MM/DD,
 * MM/DD/YYYY and DD-MM-YYYY when the first component is > 12
 * (otherwise the day/month reading is ambiguous and yields null).
 */
function parseDateValue(raw: string): string | null {
  const s = raw.trim();
  let m = ISO_DATE_RE.exec(s);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    return isValidDate(y, mo, d) ? isoOf(y, mo, d) : null;
  }
  m = US_DATE_RE.exec(s);
  if (m) {
    const mo = Number(m[1]);
    const d = Number(m[2]);
    const y = Number(m[3]);
    return isValidDate(y, mo, d) ? isoOf(y, mo, d) : null;
  }
  m = EU_DATE_RE.exec(s);
  if (m) {
    const d = Number(m[1]);
    if (d <= 12) return null; // ambiguous with MM-DD-YYYY
    const mo = Number(m[2]);
    const y = Number(m[3]);
    return isValidDate(y, mo, d) ? isoOf(y, mo, d) : null;
  }
  return null;
}

/** Source date shapes recognised for the dateFormat hint. */
const ISO_DASH_DATE_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/;
const ISO_SLASH_DATE_RE = /^(\d{4})\/(\d{1,2})\/(\d{1,2})(?:[T ].*)?$/;

/** Map a raw date string to the source shape label it matched, if any. */
function dateFormatLabel(raw: string): string | null {
  const s = raw.trim();
  if (ISO_DASH_DATE_RE.test(s)) return "YYYY-MM-DD";
  if (ISO_SLASH_DATE_RE.test(s)) return "YYYY/MM/DD";
  if (US_DATE_RE.test(s)) return "MM/DD/YYYY";
  if (EU_DATE_RE.test(s)) return "DD-MM-YYYY";
  return null;
}

/** True for values considered "null" while sampling / normalising. */
function isNullish(raw: unknown): boolean {
  return (
    raw === null ||
    raw === undefined ||
    (typeof raw === "string" && raw.trim() === "")
  );
}

/* ------------------------------------------------------------------ *
 * Extended numeric families (currency / percent / negatives)
 * ------------------------------------------------------------------ */

/** Per-parse context: EU decimal-comma mode for semicolon-delimited files. */
export interface InferenceContext {
  euDecimalComma?: boolean;
}

/** Presentation families recognised beyond the plain numeric literal. */
type NumericFamily = "plain" | "currency" | "percent";

/** One parsed numeric form: value, family and currency symbol if any. */
interface NumericForm {
  value: number;
  family: NumericFamily;
  symbol?: string;
}

/**
 * Parse a string into a numeric form. Beyond the strict literal this
 * accepts currency (leading / trailing symbol or 3-letter code), percent
 * ("42%" → 42) and parenthesised negatives ("(1,234)" → -1234). EU
 * decimal-comma values ("1.234,56") are only accepted when the caller
 * enabled them — they win over the US thousands reading of the same text,
 * which is the correct reading inside a semicolon-delimited file.
 */
function parseNumericForm(raw: string, ctx?: InferenceContext): NumericForm | null {
  const s = raw.trim();
  if (s === "") return null;

  if (ctx?.euDecimalComma && EU_DECIMAL_RE.test(s)) {
    const value = Number(s.replace(/\./g, "").replace(",", "."));
    return Number.isFinite(value) ? { value, family: "plain" } : null;
  }

  // EU-decorated forms ("25,9%", "1.234,56 €", "1.234,56 EUR") only exist
  // inside semicolon-delimited files — try them before the US readings.
  if (ctx?.euDecimalComma) {
    const euNumber = (body: string): number | null => {
      const value = Number(body.replace(/\./g, "").replace(",", "."));
      return Number.isFinite(value) ? value : null;
    };
    const mEu = EU_PERCENT_RE.exec(s);
    if (mEu) {
      const value = euNumber(mEu[1]);
      if (value !== null) return { value, family: "percent" };
      return null;
    }
    const lead = EU_CURRENCY_LEAD_RE.exec(s);
    if (lead) {
      const value = euNumber(lead[1]);
      if (value !== null) return { value, family: "currency", symbol: s.charAt(0) };
    }
    const trail = EU_CURRENCY_TRAIL_RE.exec(s);
    if (trail) {
      const value = euNumber(trail[1]);
      if (value !== null) return { value, family: "currency", symbol: s.charAt(s.length - 1) };
    }
    const codeLead = EU_CURRENCY_CODE_LEAD_RE.exec(s);
    if (codeLead) {
      const value = euNumber(codeLead[2]);
      if (value !== null) return { value, family: "currency", symbol: codeLead[1] };
    }
    const codeTrail = EU_CURRENCY_CODE_TRAIL_RE.exec(s);
    if (codeTrail) {
      const value = euNumber(codeTrail[1]);
      if (value !== null) return { value, family: "currency", symbol: codeTrail[2] };
    }
  }

  if (NUMBER_RE.test(s)) {
    const value = Number(s.replace(/,/g, ""));
    return Number.isFinite(value) ? { value, family: "plain" } : null;
  }
  {
    const m = PERCENT_RE.exec(s);
    if (m) {
      const value = Number(m[1].replace(/,/g, ""));
      if (Number.isFinite(value)) return { value, family: "percent" };
      return null;
    }
  }
  {
    const m = CURRENCY_LEAD_RE.exec(s);
    if (m) {
      const value = Number(m[1].replace(/,/g, ""));
      if (Number.isFinite(value)) return { value, family: "currency", symbol: s.charAt(0) };
    }
  }
  {
    const m = CURRENCY_TRAIL_RE.exec(s);
    if (m) {
      const value = Number(m[1].replace(/,/g, ""));
      if (Number.isFinite(value)) return { value, family: "currency", symbol: s.charAt(s.length - 1) };
    }
  }
  {
    const m = CURRENCY_CODE_LEAD_RE.exec(s);
    if (m) {
      const value = Number(m[2].replace(/,/g, ""));
      if (Number.isFinite(value)) return { value, family: "currency", symbol: m[1] };
    }
  }
  {
    const m = CURRENCY_CODE_TRAIL_RE.exec(s);
    if (m) {
      const value = Number(m[1].replace(/,/g, ""));
      if (Number.isFinite(value)) return { value, family: "currency", symbol: m[2] };
    }
  }
  {
    const m = PARENTHESIZED_RE.exec(s);
    if (m) {
      const inner = parseNumericForm(m[1], ctx);
      if (inner !== null) return { ...inner, value: -inner.value };
    }
  }
  return null;
}

/* ------------------------------------------------------------------ *
 * Normalisation
 * ------------------------------------------------------------------ */

/**
 * Convert one raw cell into the canonical CellValue for its column type.
 * Values that do not fit the inferred type (or NaN/Infinity) become null.
 * Number columns accept the extended families (currency, percent,
 * parenthesised negatives, EU decimals when the context enables them).
 */
export function normalizeCell(raw: unknown, type: ColumnType, ctx?: InferenceContext): CellValue {
  if (isNullish(raw)) return null;

  switch (type) {
    case "number": {
      if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
      if (typeof raw === "string") {
        const form = parseNumericForm(raw, ctx);
        return form !== null && Number.isFinite(form.value) ? form.value : null;
      }
      return null;
    }
    case "date": {
      if (raw instanceof Date) {
        return Number.isNaN(raw.getTime()) ? null : raw.toISOString().slice(0, 10);
      }
      if (typeof raw === "string") return parseDateValue(raw);
      return null;
    }
    case "boolean": {
      if (typeof raw === "boolean") return raw;
      if (typeof raw === "string") {
        const s = raw.trim().toLowerCase();
        if (s === "true") return true;
        if (s === "false") return false;
      }
      return null;
    }
    default: {
      // "text" and "unknown" fall back to trimmed strings
      const s = typeof raw === "string" ? raw : String(raw);
      const t = s.trim();
      return t === "" ? null : t;
    }
  }
}

/* ------------------------------------------------------------------ *
 * Type inference
 * ------------------------------------------------------------------ */

/** Classify one raw value; at most one family can match. */
function classifyValue(raw: unknown): "number" | "date" | "boolean" | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? "number" : null;
  if (typeof raw === "boolean") return "boolean";
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : "date";
  if (typeof raw === "string") {
    const s = raw.trim();
    if (s === "") return null;
    if (NUMBER_RE.test(s)) return "number";
    const lower = s.toLowerCase();
    if (lower === "true" || lower === "false") return "boolean";
    if (parseDateValue(s) !== null) return "date";
  }
  return null;
}

/**
 * Infer the ColumnType of a column from its raw values: the first 2000
 * non-null values are sampled and the winning family needs >= 95%
 * agreement. Zero non-null values → "unknown"; anything mixed → "text".
 * (Phase-1 behaviour, unchanged: currency / percent stay text here.)
 */
export function inferColumnType(values: unknown[]): ColumnType {
  let numberHits = 0;
  let dateHits = 0;
  let booleanHits = 0;
  let total = 0;

  for (const raw of values) {
    if (total >= INFERENCE_SAMPLE) break;
    if (isNullish(raw)) continue;
    total++;
    const kind = classifyValue(raw);
    if (kind === "number") numberHits++;
    else if (kind === "date") dateHits++;
    else if (kind === "boolean") booleanHits++;
  }

  if (total === 0) return "unknown";
  if (numberHits / total >= CONFIDENCE) return "number";
  if (dateHits / total >= CONFIDENCE) return "date";
  if (booleanHits / total >= CONFIDENCE) return "boolean";
  return "text";
}

/**
 * Extended classifier used by the phase-2 family vote and by header
 * detection: the plain families plus currency / percent / EU decimals.
 */
function classifyExtended(raw: unknown, ctx?: InferenceContext): "number" | "date" | "boolean" | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? "number" : null;
  if (typeof raw === "boolean") return "boolean";
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : "date";
  if (typeof raw === "string") {
    const s = raw.trim();
    if (s === "") return null;
    if (parseNumericForm(s, ctx) !== null) return "number";
    const lower = s.toLowerCase();
    if (lower === "true" || lower === "false") return "boolean";
    if (parseDateValue(s) !== null) return "date";
  }
  return null;
}

/** Value families used by import-time header detection. */
export type CellFamily = "number" | "date" | "boolean" | "text" | "empty";

/** Classify one raw cell into a display family (null-ish cells are "empty"). */
export function cellFamily(raw: unknown, ctx?: InferenceContext): CellFamily {
  if (isNullish(raw)) return "empty";
  if (typeof raw === "number") return Number.isFinite(raw) ? "number" : "empty";
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? "empty" : "date";
  const kind = classifyExtended(raw, ctx);
  if (kind === "number") return "number";
  if (kind === "date") return "date";
  if (kind === "boolean") return "boolean";
  return "text";
}

/** Inference result with the presentation / format hints of phase 2. */
export interface ColumnInference {
  type: ColumnType;
  presentation?: NumericPresentation;
  currencySymbol?: string;
  dateFormat?: string;
}

/** Most frequent key of a counter map (ties keep insertion order). */
function modalOf(map: Map<string, number>): string | undefined {
  let best: string | undefined;
  let hits = 0;
  for (const [key, count] of map) {
    if (best === undefined || count > hits) {
      best = key;
      hits = count;
    }
  }
  return best;
}

/**
 * Full column inference: the phase-1 family vote (same sampling and 95%
 * agreement, but currency / percent / EU values count as numbers) plus
 * presentation detection ("currency" / "percent" at ≥ 80% family share,
 * otherwise integer vs decimal) and the winning source date format.
 */
export function inferColumnFull(values: unknown[], ctx?: InferenceContext): ColumnInference {
  let total = 0;
  let numberHits = 0;
  let dateHits = 0;
  let booleanHits = 0;

  // presentation accumulators over the same sampled values
  let currencyHits = 0;
  let percentHits = 0;
  let fractionalHits = 0;
  const symbols = new Map<string, number>();
  const dateFormats = new Map<string, number>();

  for (const raw of values) {
    if (total >= INFERENCE_SAMPLE) break;
    if (isNullish(raw)) continue;
    total++;
    const kind = classifyExtended(raw, ctx);
    if (kind === "number") {
      numberHits++;
      if (typeof raw === "number") {
        if (raw % 1 !== 0) fractionalHits++;
      } else if (typeof raw === "string") {
        const form = parseNumericForm(raw, ctx);
        if (form !== null) {
          if (form.value % 1 !== 0) fractionalHits++;
          if (form.family === "currency") {
            currencyHits++;
            if (form.symbol !== undefined) {
              symbols.set(form.symbol, (symbols.get(form.symbol) ?? 0) + 1);
            }
          } else if (form.family === "percent") {
            percentHits++;
          }
        }
      }
    } else if (kind === "date") {
      dateHits++;
      if (typeof raw === "string") {
        const label = dateFormatLabel(raw);
        if (label !== null) {
          dateFormats.set(label, (dateFormats.get(label) ?? 0) + 1);
        }
      }
    } else if (kind === "boolean") {
      booleanHits++;
    }
  }

  if (total === 0) return { type: "unknown" };

  let type: ColumnType = "text";
  if (numberHits / total >= CONFIDENCE) type = "number";
  else if (dateHits / total >= CONFIDENCE) type = "date";
  else if (booleanHits / total >= CONFIDENCE) type = "boolean";

  const result: ColumnInference = { type };

  if (type === "number") {
    if (currencyHits / total >= PRESENTATION_THRESHOLD) {
      result.presentation = "currency";
      result.currencySymbol = modalOf(symbols);
    } else if (percentHits / total >= PRESENTATION_THRESHOLD) {
      result.presentation = "percent";
    } else {
      result.presentation = fractionalHits === 0 ? "integer" : "decimal";
    }
  }

  if (type === "date") {
    result.dateFormat = modalOf(dateFormats);
  }

  return result;
}

/* ------------------------------------------------------------------ *
 * Semantic roles
 * ------------------------------------------------------------------ */

/** Facts the deterministic semantic-role decision needs. */
export interface RoleFacts {
  name: string;
  type: ColumnType;
  rowCount: number;
  /** distinct count, or null when capped / unavailable */
  distinct: number | null;
  /** top distinct text values by frequency (geography probe, ≤ 20) */
  topValues: string[];
  /** first non-null values probed for UUID shape */
  uuidProbe: string[];
}

/**
 * Decide a column's semantic role from its name, type and value shape —
 * pure and deterministic. Priority: date, flag, identifier (naming, UUID
 * shape, or values exactly unique per row), geography, then the numeric /
 * text cardinality rules.
 */
export function decideSemanticRole(facts: RoleFacts): SemanticRole {
  if (facts.type === "date") return "date";
  if (facts.type === "boolean") return "flag";

  if (identifierByName(facts.name)) return "identifier";
  if (facts.uuidProbe.length > 0) {
    let uuidHits = 0;
    for (const value of facts.uuidProbe) {
      if (UUID_RE.test(value)) uuidHits++;
    }
    if (uuidHits / facts.uuidProbe.length >= 0.5) return "identifier";
  }
  if (
    facts.type !== "unknown" &&
    facts.rowCount > 20 &&
    facts.distinct !== null &&
    facts.distinct === facts.rowCount
  ) {
    return "identifier";
  }

  if (facts.type === "text") {
    if (facts.topValues.length > 0) {
      let geoHits = 0;
      for (const value of facts.topValues) {
        if (GEO_DICTIONARY.has(value.trim().toLowerCase())) geoHits++;
      }
      if (geoHits / facts.topValues.length >= GEOGRAPHY_THRESHOLD) return "geography";
    }
    if (
      facts.distinct !== null &&
      facts.distinct >= 2 &&
      facts.distinct <= DIMENSION_MAX_DISTINCT
    ) {
      return "dimension";
    }
    return "text";
  }

  if (facts.type === "number") {
    // Near-unique numeric columns behave like row keys — but only a column
    // whose values are exactly unique per row is treated as a key; nearly
    // unique measures (prices, revenues) stay analysable.
    if (
      facts.rowCount > 20 &&
      facts.distinct !== null &&
      facts.distinct / facts.rowCount >= NEAR_UNIQUE_RATIO &&
      facts.distinct === facts.rowCount
    ) {
      return "identifier";
    }
    return "measure";
  }

  return facts.type === "unknown" ? "unknown" : "text";
}

/* ------------------------------------------------------------------ *
 * Profiling
 * ------------------------------------------------------------------ */

/**
 * Quantile of a SORTED numeric array via linear interpolation between the
 * closest ranks — the same interpolation the median uses, so p50 equals
 * the reported median.
 */
function quantileOf(sorted: number[], q: number): number {
  const n = sorted.length;
  if (n === 0) return 0;
  if (n === 1) return sorted[0];
  const pos = (n - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** Count values into HISTOGRAM_BINS linear bins across [min, min + span]. */
function binValues(values: number[], min: number, span: number): number[] {
  const counts = new Array<number>(HISTOGRAM_BINS).fill(0);
  for (const v of values) {
    let index = Math.floor(((v - min) / span) * HISTOGRAM_BINS);
    if (index >= HISTOGRAM_BINS) index = HISTOGRAM_BINS - 1;
    if (index < 0) index = 0;
    counts[index]++;
  }
  return counts;
}

/** Top distinct text values by frequency (the geography probe input). */
function topGeographyProbe(freq: Map<string, number>): string[] {
  if (freq.size === 0) return [];
  const entries = [...freq.entries()];
  entries.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return entries.slice(0, GEOGRAPHY_PROBE_SIZE).map(([value]) => value);
}

const ISO_DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Days between two ISO dates via Date.UTC (timezone-safe). */
function spanInDays(a: string, b: string): number | undefined {
  const ma = ISO_DAY_RE.exec(a);
  const mb = ISO_DAY_RE.exec(b);
  if (ma === null || mb === null) return undefined;
  const ta = Date.UTC(Number(ma[1]), Number(ma[2]) - 1, Number(ma[3]));
  const tb = Date.UTC(Number(mb[1]), Number(mb[2]) - 1, Number(mb[3]));
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return undefined;
  return Math.round((tb - ta) / DAY_MS);
}

/**
 * Compute the DatasetProfile for a typed dataset in one pass over the
 * rows: null counts, capped distinct counts, samples and per-type
 * statistics. Numbers are returned raw — nothing is rounded; NaN and
 * Infinity are treated as null.
 *
 * PHASE 2 adds, per column: the semantic role, duplicates (non-null
 * occurrences beyond the distinct count, when countable), quartiles,
 * IQR and outliers (± 1.5 × IQR), a 16-bin histogram, the date span in
 * days, the top-values share, and the presentation / format hints
 * mirrored from the caller's inference results (hints).
 */
export function profileDataset(
  columns: DataColumn[],
  rows: CellValue[][],
  hints?: Map<string, ColumnInference>,
): DatasetProfile {
  const rowCount = rows.length;
  const heavyStats = rowCount <= HEAVY_STATS_ROW_LIMIT;
  const profiles: ColumnProfile[] = [];

  for (let c = 0; c < columns.length; c++) {
    const col = columns[c];
    let nulls = 0;
    const sample: CellValue[] = [];
    const uuidProbe: string[] = [];

    // distinct counting (capped)
    let distinctSet: Set<CellValue> | null = new Set();
    let distinctCapped = false;

    // number accumulators
    let min = Infinity;
    let max = -Infinity;
    let sum = 0;
    let sumSq = 0;
    let numericCount = 0;
    const numericValues: number[] = []; // sorted copy for the median & quartiles

    // text accumulators
    const freq = new Map<string, number>();
    let totalLength = 0;
    let textCount = 0;

    // date accumulators
    let minDate: string | null = null;
    let maxDate: string | null = null;

    // boolean accumulators
    let trueCount = 0;
    let falseCount = 0;

    for (let r = 0; r < rowCount; r++) {
      const v = (rows[r] !== undefined ? rows[r][c] : null) ?? null;
      if (v === null || (typeof v === "number" && !Number.isFinite(v))) {
        nulls++;
        continue;
      }

      if (distinctSet !== null) {
        distinctSet.add(v);
        if (distinctSet.size > DISTINCT_CAP) {
          distinctCapped = true;
          distinctSet = null; // stop adding beyond the cap
        }
      }
      if (sample.length < SAMPLE_SIZE) sample.push(v);
      if (uuidProbe.length < UUID_PROBE_SIZE && typeof v === "string") uuidProbe.push(v);

      switch (col.type) {
        case "number": {
          if (typeof v === "number") {
            if (v < min) min = v;
            if (v > max) max = v;
            sum += v;
            sumSq += v * v;
            numericCount++;
            if (heavyStats) numericValues.push(v);
          }
          break;
        }
        case "text": {
          const s = typeof v === "string" ? v : String(v);
          freq.set(s, (freq.get(s) ?? 0) + 1);
          totalLength += s.length;
          textCount++;
          break;
        }
        case "date": {
          const s = typeof v === "string" ? v : String(v);
          if (minDate === null || s < minDate) minDate = s; // ISO compares lexicographically
          if (maxDate === null || s > maxDate) maxDate = s;
          break;
        }
        case "boolean": {
          if (v === true) trueCount++;
          else if (v === false) falseCount++;
          break;
        }
        default:
          break; // "unknown": only generic stats
      }
    }

    const profile: ColumnProfile = {
      name: col.name,
      type: col.type,
      nulls,
      distinct: distinctSet ? distinctSet.size : null,
      distinctCapped,
      sample,
    };

    if (col.type === "number" && numericCount > 0) {
      profile.min = min;
      profile.max = max;
      profile.mean = sum / numericCount;
      profile.sum = sum;
      if (heavyStats) {
        numericValues.sort((a, b) => a - b);
        const mid = numericValues.length >> 1;
        profile.median =
          numericValues.length % 2 === 1
            ? numericValues[mid]
            : (numericValues[mid - 1] + numericValues[mid]) / 2;
        // population standard deviation
        const variance = Math.max(0, sumSq / numericCount - (sum / numericCount) ** 2);
        profile.stdDev = Math.sqrt(variance);

        // ---- Phase 2: quartiles, outliers, histogram --------------------
        const p25 = quantileOf(numericValues, 0.25);
        const p75 = quantileOf(numericValues, 0.75);
        profile.p25 = p25;
        profile.p75 = p75;
        profile.iqr = p75 - p25;
        if (profile.iqr > 0) {
          const low = p25 - 1.5 * profile.iqr;
          const high = p75 + 1.5 * profile.iqr;
          let outlierCount = 0;
          for (const v of numericValues) {
            if (v < low || v > high) outlierCount++;
          }
          profile.outlierCount = outlierCount;
          profile.outlierPercent = (outlierCount / numericValues.length) * 100;
        } // IQR = 0: constant columns are never flagged as outliers
        const span = max - min;
        profile.histogram =
          span > 0
            ? { start: min, end: max, counts: binValues(numericValues, min, span) }
            : { start: min, end: max, counts: [numericValues.length] };
      }
    }

    if (col.type === "text") {
      const entries = [...freq.entries()];
      entries.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      profile.topValues = entries.slice(0, TOP_VALUES).map(([value, count]) => ({
        value,
        count,
      }));
      profile.avgLength = textCount > 0 ? totalLength / textCount : 0;
      if (textCount > 0) {
        let topSum = 0;
        for (const { count } of profile.topValues) topSum += count;
        profile.topValuesShare = topSum / textCount;
      }
    }

    if (col.type === "date") {
      profile.minDate = minDate ?? undefined;
      profile.maxDate = maxDate ?? undefined;
      if (minDate !== null && maxDate !== null) {
        profile.dateSpanDays = spanInDays(minDate, maxDate);
      }
    }

    if (col.type === "boolean") {
      profile.trueCount = trueCount;
      profile.falseCount = falseCount;
    }

    // ---- Phase 2: presentation mirror, duplicates, role ----------------
    const hint = hints?.get(col.name);
    if (hint !== undefined) {
      if (hint.presentation !== undefined) profile.presentation = hint.presentation;
      if (hint.currencySymbol !== undefined) profile.currencySymbol = hint.currencySymbol;
      if (hint.dateFormat !== undefined) profile.dateFormat = hint.dateFormat;
    }
    if (distinctSet !== null) {
      profile.duplicates = rowCount - nulls - distinctSet.size;
    }
    profile.role = decideSemanticRole({
      name: col.name,
      type: col.type,
      rowCount,
      distinct: profile.distinct,
      topValues: topGeographyProbe(freq),
      uuidProbe,
    });

    profiles.push(profile);
  }

  return { rowCount, columnCount: columns.length, columns: profiles };
}
