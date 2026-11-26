/**
 * ATELIER — AI INTERPRETATION TYPES (shared contract)
 *
 * The advisory layer: the deterministic engine computes every statistic;
 * the interpreter (a language model behind /api/interpret) only reads
 * column NAMES, types and up to three sample values to suggest what the
 * data is ABOUT. It never receives the full dataset. This file is the
 * shape both the API route and the client agree on.
 */

export interface InterpretColumnInput {
  name: string;
  /** engine type: "number" | "text" | "date" | "boolean" | "unknown" */
  type: string;
  /** semantic role: "measure" | "dimension" | "date" | … */
  role?: string;
  /** presentation: "currency" | "percent" | "integer" | "decimal" */
  presentation?: string;
  /** distinct values, when counted (null = high cardinality) */
  distinct?: number | null;
  /** missing-cell count */
  nulls?: number;
  /** up to three representative values (never more leaves the device) */
  sample: (number | string | boolean | null)[];
}

export interface InterpretRequest {
  datasetName: string;
  rowCount: number;
  columns: InterpretColumnInput[];
}

export interface AiColumnMeaning {
  column: string;
  meaning: string;
}

export interface AiInterpretation {
  /** what the data appears to be — "Retail sales ledger", "HR attrition" */
  domain: string;
  /** one or two sentences on what this dataset holds */
  summary: string;
  /** what each notable column means in the domain (max ~12) */
  columnMeanings: AiColumnMeaning[];
  /** observations connecting the interpreter's domain knowledge (3-5) */
  insights: string[];
  /** questions this dataset could answer (3) */
  questions: string[];
}

/** Wire shape of POST /api/interpret. */
export interface InterpretResponse {
  interpretation?: AiInterpretation;
  error?: string;
}

/* ------------------------------------------------------------------ *
 * PHASE 3 — dashboard naming (advisory)
 * ------------------------------------------------------------------ */

/** An element the deterministic composer selected (metadata only). */
export interface BriefElementInput {
  kind: "trend" | "comparison" | "composition" | "ranking" | "correlation" | "table" | "kpi";
  /** element title, e.g. "Monthly Sales" */
  title: string;
}

/** POST /api/dashboard-brief payload — column NAMES and element titles only. */
export interface BriefRequest {
  datasetName: string;
  rowCount: number;
  columnCount: number;
  measures: string[];
  dimensions: string[];
  geography: string[];
  dateColumns: string[];
  elements: BriefElementInput[];
}

/** What the namer returns. */
export interface DashboardBriefDto {
  /** display title, e.g. "E-commerce Performance Overview" */
  title: string;
  /** one line naming the angles, e.g. "Sales performance, profitability…" */
  subtitle: string;
}

/** Wire shape of POST /api/dashboard-brief. */
export interface BriefResponse {
  brief?: DashboardBriefDto;
  error?: string;
}

/* ------------------------------------------------------------------ *
 * PHASE 9 — THE ANALYST (grounded AI analytics assistant)
 *
 * The contract of the conversational analytics layer. The language
 * model NEVER sees raw rows and NEVER computes numbers. It receives:
 *   - the dataset SCHEMA (names, types, roles) to translate a question
 *     into a structured plan of analytical operations, and
 *   - FACTS already computed on-device by the deterministic engine,
 *     to phrase an explanation grounded in those numbers.
 * Every numeric claim in the UI comes from AssistantFact values that
 * the local engine executed. This file is the wire + runtime shape.
 * ------------------------------------------------------------------ */

/** The analytical operations the analyst can schedule. */
export type AssistantOpKind =
  | "metric" // one headline number over the (filtered) dataset
  | "aggregate" // group a measure by a dimension → ranked points
  | "trend" // a measure over a date column (grain) with change stats
  | "compare" // latest period vs the previous period
  | "contribution" // which dimension values moved a measure between two periods
  | "topn" // top/bottom N by a measure
  | "correlation" // Pearson r between two numeric columns
  | "anomaly" // z-score outliers in a series (or IQR outliers in a column)
  | "distribution"; // descriptive statistics of a measure

/** One scheduled operation — field names must exist in the schema sent. */
export interface AssistantPlanOp {
  op: AssistantOpKind;
  /** which dataset to query (validated client-side; default = active) */
  datasetId?: string;
  /** grouping / ranking dimension column */
  dimension?: string;
  /** numeric column or aggregate calculated field */
  measure?: string;
  /** aggregate op: sum | avg | count | count-distinct | min | max | median | stddev | variance | percentile */
  agg?: string;
  /** date column for temporal ops */
  dateField?: string;
  /** day | week | month | quarter | year */
  grain?: string;
  /** top-N size (1–20) */
  n?: number;
  /** ranking direction */
  direction?: "top" | "bottom";
  /** correlation operand columns */
  fieldA?: string;
  fieldB?: string;
}

/** A chart the analyst was asked (or chose) to create from natural language. */
export interface AssistantChartSpec {
  kind: string;
  title?: string;
  dimension?: string;
  measure?: string;
  /** scatter X measure */
  xMeasure?: string;
  agg?: string;
  dateGrain?: string;
  colorBy?: string;
  sort?: string;
  limit?: number;
}

/** What the planner returns (and what the deterministic fallback emits). */
export interface AssistantPlanDto {
  intent: "answer" | "chart" | "board";
  /** one line naming what is about to be computed — shown while computing */
  headline: string;
  /** at most 3 operations */
  ops: AssistantPlanOp[];
  chart: AssistantChartSpec | null;
  addToCanvas: boolean;
  /** up to 3 next questions */
  followUps: string[];
}

/* ---- the plan request (schema only — never rows) ---- */

export interface PlanDatasetColumn {
  name: string;
  type: string;
  role?: string;
  presentation?: string;
  distinct?: number | null;
}

export interface PlanDatasetContext {
  id: string;
  name: string;
  rowCount: number;
  isPrimary: boolean;
  columns: PlanDatasetColumn[];
}

export interface AssistantPlanRequest {
  question: string;
  datasets: PlanDatasetContext[];
  /** human-readable descriptions of the dashboard's active filters */
  activeFilters?: string[];
}

/** Wire shape of POST /api/assistant/plan. */
export interface AssistantPlanResponse {
  plan?: AssistantPlanDto;
  error?: string;
}

/* ---- computed facts (the only numbers anywhere in the pipeline) ---- */

export interface FactPoint {
  label: string;
  value: number;
}

export type AssistantFactDto =
  | {
      kind: "metric";
      label: string;
      value: number;
      presentation?: string;
      currencySymbol?: string;
      sub?: string;
    }
  | {
      kind: "points";
      label: string;
      dimension: string;
      measure: string;
      agg: string;
      presentation?: string;
      currencySymbol?: string;
      points: FactPoint[];
      /** top-1 share of the total (0–1), when meaningful */
      topShare?: number;
      note?: string;
    }
  | {
      kind: "trend";
      label: string;
      measure: string;
      grain: string;
      presentation?: string;
      currencySymbol?: string;
      points: FactPoint[];
      first: FactPoint;
      last: FactPoint;
      changePct?: number;
      peak: FactPoint;
      trough: FactPoint;
      note?: string;
    }
  | {
      kind: "comparison";
      label: string;
      fromLabel: string;
      fromValue: number;
      toLabel: string;
      toValue: number;
      changePct?: number;
      presentation?: string;
      currencySymbol?: string;
      note?: string;
    }
  | {
      kind: "contribution";
      label: string;
      dimension: string;
      measure: string;
      presentation?: string;
      currencySymbol?: string;
      fromLabel: string;
      toLabel: string;
      movers: { name: string; from: number; to: number; delta: number; deltaPct?: number }[];
      note?: string;
    }
  | {
      kind: "correlation";
      label: string;
      a: string;
      b: string;
      r: number;
      n: number;
      note?: string;
    }
  | {
      kind: "anomalies";
      label: string;
      measure: string;
      method: string;
      baseline: number;
      presentation?: string;
      currencySymbol?: string;
      anomalies: { label: string; value: number; z: number }[];
      note?: string;
    }
  | {
      kind: "distribution";
      label: string;
      field: string;
      presentation?: string;
      currencySymbol?: string;
      stats: {
        n: number;
        mean: number;
        median: number;
        stdDev: number;
        min: number;
        max: number;
        p25: number;
        p75: number;
        outliers: number;
      };
      note?: string;
    };

/* ---- the explanation request (facts → prose) ---- */

export interface AssistantExplainRequest {
  mode: "answer" | "insights" | "summary";
  question: string;
  intent: string;
  dataset: { name: string; rowCount: number };
  facts: AssistantFactDto[];
}

/** The phrased explanation — grounded strictly in the provided facts. */
export interface AssistantExplainDto {
  headline: string;
  paragraphs: string[];
  bullets: string[];
}

/** Wire shape of POST /api/assistant/explain. */
export interface AssistantExplainResponse {
  explanation?: AssistantExplainDto;
  error?: string;
}

/* ---- the dashboard critique (improvement suggestions) ---- */

export type SuggestionAction =
  | { type: "add-chart"; chart: AssistantChartSpec }
  | { type: "add-kpi"; measure: string; agg?: string }
  | { type: "add-filter"; field: string; style?: string }
  | { type: "retitle"; title: string; subtitle?: string }
  | { type: "regenerate" };

export interface CritiqueSuggestionDto {
  /** unique id (client also guards with a fallback id) */
  id: string;
  title: string;
  reason: string;
  action: SuggestionAction;
}

export interface CritiqueDatasetContext {
  name: string;
  rowCount: number;
  columns: PlanDatasetColumn[];
  intelligence: { measures: string[]; dimensions: string[]; dateColumns: string[] };
}

export interface CritiqueDashboardContext {
  exists: boolean;
  title: string;
  subtitle?: string | null;
  pageCount: number;
  nodes: { kind: string; title: string; chartKind?: string; dimension?: string; measure?: string }[];
  hasFilters: boolean;
}

export interface CritiqueRequest {
  dataset: CritiqueDatasetContext;
  dashboard: CritiqueDashboardContext;
}

export interface CritiqueDto {
  summary: string;
  suggestions: CritiqueSuggestionDto[];
}

/** Wire shape of POST /api/assistant/critique. */
export interface CritiqueResponse {
  critique?: CritiqueDto;
  error?: string;
}
