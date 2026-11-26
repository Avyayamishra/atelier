/**
 * ATELIER — DATA ENGINE TYPES
 * Layer 1 of the architecture: importing, reading, processing, querying and
 * analysing datasets. This layer never touches UI code.
 *
 * Everything here runs on the user's device. No network, no uploads.
 *
 * PHASE 2 extends the contract with automatic column analysis
 * (semantic roles, statistics, distributions, formats) and the
 * deterministic dataset-intelligence layer. All new profile fields are
 * optional so records persisted by phase 1 keep loading.
 */

export type ColumnType = "number" | "text" | "date" | "boolean" | "unknown";

/** A single cell of a parsed dataset. Dates are stored as ISO strings. */
export type CellValue = number | string | boolean | null;

/**
 * The semantic role a column plays in analysis — decided from content
 * AND naming, deterministically. Drives the intelligence engine.
 */
export type SemanticRole =
  | "measure" // numeric, worth aggregating (Sales, Profit, Quantity)
  | "dimension" // categorical, used to slice (Product, Channel, Segment)
  | "date" // temporal axis
  | "identifier" // row key, not analysable (Order ID, Customer ID)
  | "geography" // place names (Country, State, Region, City)
  | "flag" // boolean
  | "text" // free text, not a clean dimension
  | "unknown";

/** How a numeric column presents itself (drives formatting). */
export type NumericPresentation = "integer" | "decimal" | "currency" | "percent";

export interface DataColumn {
  name: string;
  type: ColumnType;
  /** Phase 2 — presentation detected at import time, mirrored on the profile. */
  presentation?: NumericPresentation;
  /** Phase 2 — currency symbol ("$", "€", "£", "₹", "¥") when detected. */
  currencySymbol?: string;
  /** Phase 2 — source date format that matched ("YYYY-MM-DD", "MM/DD/YYYY", …). */
  dateFormat?: string;
}

/** Per-column statistical profile used by the visualization engine. */
export interface ColumnProfile {
  name: string;
  type: ColumnType;
  /** number of null / empty cells */
  nulls: number;
  /** number of distinct values, or null if the cap was exceeded */
  distinct: number | null;
  /** true when distinct counting was capped (cardinality is high) */
  distinctCapped: boolean;
  /** up to 6 representative non-null sample values */
  sample: CellValue[];

  // -- number columns
  min?: number;
  max?: number;
  mean?: number;
  median?: number;
  stdDev?: number;
  sum?: number;

  // -- text columns
  topValues?: { value: string; count: number }[];
  avgLength?: number;

  // -- date columns
  minDate?: string;
  maxDate?: string;

  // -- boolean columns
  trueCount?: number;
  falseCount?: number;

  // ---- Phase 2 — automatic column analysis --------------------------------
  /** semantic role decided from content + naming */
  role?: SemanticRole;
  /** non-null occurrences minus distinct values (extra copies), when countable */
  duplicates?: number;
  /** 25th / 75th percentile, inter-quartile range (numeric columns) */
  p25?: number;
  p75?: number;
  iqr?: number;
  /** values beyond quartiles ± 1.5 × IQR (numeric columns) */
  outlierCount?: number;
  outlierPercent?: number;
  /** presentation mirrored from the column descriptor */
  presentation?: NumericPresentation;
  currencySymbol?: string;
  /** source date format detected on the column */
  dateFormat?: string;
  /** days between minDate and maxDate (date columns) */
  dateSpanDays?: number;
  /** numeric histogram over [start, end] — counts per bin */
  histogram?: { start: number; end: number; counts: number[] };
  /** share of rows covered by topValues (0..1, text columns) */
  topValuesShare?: number;
}

export interface DatasetProfile {
  rowCount: number;
  columnCount: number;
  columns: ColumnProfile[];
}

/* ------------------------------------------------------------------ *
 * PHASE 2 — import detection & overrides
 * ------------------------------------------------------------------ */

/** Import-time user overrides; anything undefined is auto-detected. */
export interface ParseOptions {
  /** text encoding override (CSV only), e.g. "utf-8", "utf-16le", "windows-1252" */
  encoding?: string;
  /** delimiter override (CSV only), e.g. ",", ";", "\t", "|" */
  delimiter?: string;
  /** header-row override; undefined = auto-detect */
  hasHeader?: boolean;
  /** worksheet to read (XLSX only) */
  sheetName?: string;
}

/** A row-level anomaly worth reporting in the import review. */
export interface ImportWarning {
  /** 1-based data row number (first data row = 1) */
  row: number;
  message: string;
}

/** What Atelier detected and did while reading a file. */
export interface ImportDiagnostics {
  /** encoding actually used to decode the file */
  encoding: string;
  /** human explanation ("UTF-8 with BOM", "Windows-1252 after invalid UTF-8", …) */
  encodingNote: string;
  /** delimiter used (CSV), or null for XLSX */
  delimiter: string | null;
  /** 0..1 — consistency of the delimiter across sampled lines */
  delimiterConfidence: number;
  /** detection result for the header row, BEFORE any override */
  hasHeader: boolean;
  /** 0..1 — confidence of the header decision */
  headerConfidence: number;
  /** every worksheet present (XLSX only, empty for CSV) */
  sheetNames: string[];
  /** worksheet that was read */
  sheetName: string | null;
  /** row-level anomalies (ragged rows, …) — capped at 20 entries */
  warnings: ImportWarning[];
  /** count of anomalous rows (all of them, not just the listed ones) */
  rowErrors: number;
}

/* ------------------------------------------------------------------ *
 * PHASE 2 — dataset intelligence (deterministic)
 * ------------------------------------------------------------------ */

/** Temporal granularity recommended for a date column. */
export type DateGrain = "day" | "week" | "month" | "quarter" | "year";

export type SuggestionKind =
  | "trend"
  | "comparison"
  | "composition"
  | "distribution"
  | "correlation"
  | "derived";

/** A headline figure the engine proposes (deterministically computed). */
export interface KpiCandidate {
  id: string;
  label: string;
  /** source column (agg ≠ "count"/"derived") */
  column: string;
  agg: "sum" | "avg" | "min" | "max" | "count" | "count-distinct" | "derived";
  /** the computed value — already computed, never guessed */
  value: number;
  presentation?: NumericPresentation;
  /** currency glyph/code when presentation is "currency" */
  currencySymbol?: string;
  /** display formula, e.g. "SUM(Revenue)" or "Profit ÷ Revenue" */
  formula?: string;
}

/** An analysis the engine recommends, with its reasoning. */
export interface AnalysisSuggestion {
  id: string;
  kind: SuggestionKind;
  title: string;
  /** one-line rationale including numbers ("Sum across 5 regions", "r = 0.87") */
  description: string;
  measure?: string;
  dimension?: string;
  /** second measure for correlation suggestions */
  secondMeasure?: string;
  /** temporal grain for trend suggestions */
  dateGrain?: DateGrain;
  /** 0..1 ordering hint for the UI */
  strength: number;
}

/** How two columns relate, as understood deterministically. */
export interface ColumnRelationship {
  a: string;
  b: string;
  type: "measure-dimension" | "measure-date" | "measure-geography" | "measure-measure";
  /** Pearson r (measure-measure only) */
  correlation?: number;
  note: string;
}

/** A measure computable from existing columns (e.g. profit margin). */
export interface DerivedMeasure {
  name: string;
  /** display formula, e.g. "Profit ÷ Revenue" */
  formula: string;
  columns: string[];
  /** aggregate-level value (sum-based, deterministic) */
  value: number;
  presentation: NumericPresentation;
  /** currency glyph/code when presentation is "currency" */
  currencySymbol?: string;
  note: string;
}

/** Dataset-level quality assessment. */
export interface DataQualityReport {
  totalRows: number;
  /** rows without any missing cell */
  completeRows: number;
  /** fully duplicated rows; -1 = skipped for very large datasets */
  duplicateRows: number;
  missingCells: number;
  /** 0..100 */
  missingPercent: number;
  /** columns carrying outliers beyond 1.5×IQR */
  outlierColumns: string[];
  /** deterministic, human-readable notes (max ~5) */
  notes: string[];
}

/** The whole deterministic study of a dataset. */
export interface IntelligenceReport {
  measures: string[];
  dimensions: string[];
  dateColumns: string[];
  identifiers: string[];
  geography: string[];
  flags: string[];
  kpis: KpiCandidate[];
  suggestions: AnalysisSuggestion[];
  relationships: ColumnRelationship[];
  derivedMeasures: DerivedMeasure[];
  dateGrain: { column: string; grain: DateGrain; reason: string } | null;
  quality: DataQualityReport;
}

/** The result of a successful import / parse. */
export interface ParsedDataset {
  kind: "csv" | "xlsx";
  /** original file name on disk */
  sourceName: string;
  /** display name (derived from the file name, without extension) */
  name: string;
  /** file size in bytes */
  sizeBytes: number;
  columns: DataColumn[];
  rows: CellValue[][];
  profile: DatasetProfile;
  /** Phase 2 — how the file was read, and what was noticed */
  diagnostics: ImportDiagnostics;
  /** Phase 2 — the deterministic intelligence study */
  intelligence: IntelligenceReport;
}

export type AggregateOp =
  | "sum"
  | "avg"
  | "count"
  | "count-distinct"
  | "min"
  | "max"
  | "median"
  | "stddev"
  | "variance"
  | "percentile";

export interface AggregateParams {
  rows: CellValue[][];
  columns: DataColumn[];
  /** name of the column to group by (text / date / boolean) */
  groupBy: string;
  /** name of the numeric column to aggregate; null/undefined means "count rows" */
  metric?: string | null;
  op: AggregateOp;
  /** maximum number of returned points, largest first when sorted */
  limit?: number;
  /** dataset registration key used by SQL-capable engines (DuckDB) */
  datasetId?: string;
  /** phase 6 — the percentile to take (0–100) for op "percentile" */
  percentileP?: number;
}

export interface AggregatePoint {
  label: string;
  value: number;
}

/**
 * The contract every data engine implementation fulfils.
 * Implementations: JsDataEngine (always available) and DuckDataEngine
 * (DuckDB-Wasm, lazy, optional accelerator).
 */
export interface DataEngine {
  readonly name: string;
  readonly id: "js" | "duckdb";
  parse(
    file: File,
    onProgress?: (fraction: number) => void,
    options?: ParseOptions,
  ): Promise<ParsedDataset>;
  profile(columns: DataColumn[], rows: CellValue[][]): DatasetProfile;
  aggregate(params: AggregateParams): Promise<AggregatePoint[]>;
}

/** Progress stages reported while importing a file. */
export type ImportStage = "reading" | "parsing" | "profiling" | "ready";

/* ------------------------------------------------------------------ *
 * PHASE 6 — calculated fields & data transformations
 * ------------------------------------------------------------------ */

/**
 * A user-authored field: a named formula evaluated on the dataset.
 * Aggregate-context formulas (SUM(Profit) / SUM(Sales) * 100) become
 * selectable measures on charts, KPI cards and tables; row-level
 * formulas become virtual columns available everywhere a base column is.
 */
export interface CalculatedField {
  id: string;
  /** the field's name — it becomes a selectable column name */
  name: string;
  /** the formula source, e.g. "SUM(Profit) / SUM(Sales) * 100" */
  formula: string;
  /** where the formula evaluates */
  context: "aggregate" | "row";
  /** declared result type (row-level fields only; aggregates are numbers) */
  type: ColumnType;
  /** optional presentation hint for numbers */
  presentation?: NumericPresentation;
  /** epoch ms — when the field was authored */
  createdAt: number;
}

/** Operators the row-filter transformation supports. */
export type FilterOperator =
  | "equals"
  | "not-equals"
  | "contains"
  | "starts-with"
  | "ends-with"
  | "greater"
  | "greater-or-equal"
  | "less"
  | "less-or-equal"
  | "is-empty"
  | "not-empty";

/** How missing values are handled for one column. */
export type MissingStrategy =
  | "fill-zero" // numbers → 0, text → ""
  | "fill-mean" // numbers → the column mean
  | "fill-median" // numbers → the column median
  | "fill-mode" // the most frequent value (any type)
  | "fill-value" // a literal provided by the user
  | "drop-rows"; // remove rows where this column is empty

/** A date part extracted as its own column. */
export type DatePart = "year" | "quarter" | "month" | "month-name" | "weekday" | "week" | "day" | "iso-date";

/**
 * One step of a dataset's transformation pipeline. Steps run in the
 * order they are stored; each consumes the previous step's output.
 * The raw imported rows are never destroyed — the pipeline is editable
 * and recomputed deterministically on this device.
 */
export type TransformStep =
  | { id: string; op: "rename"; column: string; to: string }
  | { id: string; op: "retype"; column: string; to: ColumnType }
  | { id: string; op: "filter"; column: string; operator: FilterOperator; value: string }
  | { id: string; op: "dedupe"; columns: string[] } // [] = whole row
  | { id: string; op: "fill-missing"; column: string; strategy: MissingStrategy; fillValue: string }
  | { id: string; op: "calc-column"; name: string; formula: string }
  | { id: string; op: "split"; column: string; delimiter: string; parts: number }
  | { id: string; op: "merge"; columns: [string, string]; name: string; separator: string }
  | { id: string; op: "group-categories"; column: string; mappings: Record<string, string>; name?: string }
  | { id: string; op: "pivot"; rowDimension: string; columnDimension: string; measure: string; agg: AggregateOp }
  | { id: string; op: "unpivot"; columns: string[]; nameColumn: string; valueColumn: string }
  | { id: string; op: "date-extract"; column: string; part: DatePart };

/** What a transformation produced — surfaced by the transform studio. */
export interface TransformReport {
  /** human sentence about what this step changed */
  note: string;
  /** rows after the step */
  rowCount: number;
  /** columns after the step */
  columnCount: number;
}

/* ------------------------------------------------------------------ *
 * PHASE 8 — data relationships & multi-table analytics
 * ------------------------------------------------------------------ */

/** The SQL-style join a blend performs. */
export type JoinType = "inner" | "left" | "right" | "outer";

/** How the key fields of two datasets relate, as detected in the data. */
export type RelationshipCardinality =
  | "one-to-one"
  | "one-to-many"
  | "many-to-one"
  | "many-to-many";

/**
 * A relationship edge in the project's data model: the field of one dataset
 * that identifies rows of another. `left`/`right` are stored as authored;
 * for *detected* edges the left side is the foreign key (the "many" side)
 * and the right side the primary key (the "one" side).
 */
export interface Relationship {
  id: string;
  leftDatasetId: string;
  leftField: string;
  rightDatasetId: string;
  rightField: string;
  cardinality: RelationshipCardinality;
  /** true when the detector proposed the edge; false when authored by hand */
  detected: boolean;
  /** 0..1 — share of left values found in right at detection time */
  matchRate?: number;
  createdAt: number;
}

/** One hop of a join chain: a dataset folded onto the accumulating blend. */
export interface JoinHop {
  /** the dataset joined in at this hop */
  datasetId: string;
  /** key field on the ACCUMULATED blend (from the base or an earlier hop) */
  leftField: string;
  /** key field on this hop's dataset */
  rightField: string;
  joinType: JoinType;
  /** skip the right key column from the result (it duplicates the left) */
  dropRightKey?: boolean;
}

/**
 * How a derived (blended) dataset was made. Never edited in place — the
 * recipe plus the parents' current data deterministically produce the
 * dataset's grid, so blends stay in step with upstream preparation.
 */
export type DerivationRecipe =
  | {
      kind: "join";
      /** the chain's starting dataset (the fact table) */
      baseDatasetId: string;
      /** dimensions folded on in order */
      hops: JoinHop[];
    }
  | {
      kind: "union";
      /** datasets stacked, in the user's chosen order */
      datasetIds: string[];
    };

/** What a join computed — surfaced by the join preview. */
export interface JoinHopStats {
  /** rows of the accumulated blend entering this hop */
  leftRows: number;
  /** rows of the dataset joined in this hop */
  rightRows: number;
  /** left rows that found at least one match */
  matchedLeftRows: number;
  /** left rows with no match (kept by left/outer joins, dropped by inner) */
  unmatchedLeftRows: number;
  /** right rows that matched at least one left row */
  matchedRightRows: number;
  /** right rows with no match (kept by right/outer joins) */
  unmatchedRightRows: number;
  /** left rows matching more than one right row (fan-out) */
  fanOutLeftRows: number;
  /** right rows matching more than one left row */
  fanOutRightRows: number;
  /** rows after this hop */
  resultRows: number;
  /** matchedLeftRows ÷ leftRows (0 when there is no left row) */
  matchRate: number;
}

/** A candidate relationship found by the key detector, with its evidence. */
export interface RelationshipCandidate {
  /** the foreign-key side (the "many" side) */
  leftDatasetId: string;
  leftField: string;
  /** the primary-key side (the "one" side) */
  rightDatasetId: string;
  rightField: string;
  cardinality: RelationshipCardinality;
  /** 0..1 — share of left values present in right */
  matchRate: number;
  leftDistinct: number;
  rightDistinct: number;
  /** 0..1 — ordering hint for the UI (name agreement + containment) */
  confidence: number;
}
