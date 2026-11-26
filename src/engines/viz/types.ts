/**
 * ATELIER — VISUALIZATION ENGINE TYPES
 * Layer 2 of the architecture: transforms analytical results from the
 * data engine into presentational specs — metrics, charts, tables.
 * The design editor consumes these; it never computes analytics itself.
 *
 * PHASE 3 extends the contract with the dashboard blueprint: the
 * deterministic composer selects elements (KPI cards, trend, bar, top-N
 * rankings, composition, correlation scatter, data table, insight card),
 * each carrying a rationale (why it was generated) and the question it
 * answers. The layout engine of layer 3 turns a blueprint into placed
 * nodes; the naming of a dashboard is advisory (AI) and always has a
 * deterministic fallback.
 */

import type { AggregatePoint, CellValue, NumericPresentation } from "@/engines/data/types";
import type {
  ChartBinding,
  ChartConfig,
  FilterBinding,
  MetricBinding,
  TableBinding,
  TextStyle,
  MetricConfig,
} from "@/engines/editor/types";

export interface MetricSpec {
  label: string;
  value: number;
  /** pre-composed caption, e.g. "avg 42.1k · max 88.4k" */
  sub?: string;
}

export interface ScatterPoint {
  x: number;
  y: number;
  /** phase 5 — normalized symbol size (4–18) when a size encoding is wired */
  size?: number;
}

/** Cell values of a two-dimensional heatmap: rows × columns. */
export interface HeatmapMatrix {
  rows: string[];
  cols: string[];
  /** values[rowIndex][colIndex]; NaN cells are rendered empty */
  values: number[][];
}

export type ChartKind =
  | "bar"
  | "line"
  | "area"
  | "pie"
  | "donut"
  | "hbar"
  | "scatter"
  | "heatmap"
  | "treemap";

export interface ChartSpec {
  kind: ChartKind;
  /** bar / line / area / pie / donut / hbar / treemap series points (scatter uses `xy`, heatmap `matrix`) */
  points: AggregatePoint[];
  xLabel: string;
  yLabel: string;
  /** scatter only — paired numeric samples */
  xy?: ScatterPoint[];
  /** heatmap only — the row × column cell matrix */
  matrix?: HeatmapMatrix;
  /** presentation of the y-axis measure (drives formatting) */
  yPresentation?: NumericPresentation;
  yCurrencySymbol?: string;
  /** presentation of the x-axis (scatter) */
  xPresentation?: NumericPresentation;
  xCurrencySymbol?: string;
  /** legend visibility (chart options honour it) */
  showLegend?: boolean;
  /** value label visibility (bar / hbar honour it) */
  showLabels?: boolean;

  /* ---- phase 5 — the encoding model ---- */
  /** one entry per series (multiple measures, or a colour split) */
  series?: SeriesSpec[];
  /** label of the dimension the colour encodes, when series are split by it */
  colorField?: string;
  /** stack the series (bar / area / hbar) */
  stack?: boolean;
  /** ride the second series on a right-hand value axis (bar / line / area) */
  dualAxis?: boolean;
  /** presentation of the second (right) axis measure */
  y2Presentation?: NumericPresentation;
  y2CurrencySymbol?: string;
  /** label of the measure the scatter point size encodes */
  sizeField?: string;
}

/** One series of a multi-series chart (phase 5). */
export interface SeriesSpec {
  /** series display name — the measure, or the colour-split value */
  name: string;
  /** values aligned to spec.points[].label (null where a category is absent) */
  values: (number | null)[];
  /** 1 = the right-hand axis (dual-axis charts) */
  axis?: 0 | 1;
  presentation?: NumericPresentation;
  currencySymbol?: string;
  /** per-point population stddev (confidence bands; avg aggregation) */
  sigma?: number[];
  /** per-point sample count (confidence bands) */
  count?: number[];
}

export interface Recommendation {
  id: string;
  kind: "metrics" | "chart";
  title: string;
  /** one line explaining why this visual is suggested */
  rationale: string;
  metrics?: MetricSpec[];
  chart?: ChartSpec;
}

/* ------------------------------------------------------------------ *
 * PHASE 3 — the automatic dashboard blueprint
 * ------------------------------------------------------------------ */

/** A KPI card on the dashboard. */
export interface MetricNodeSpec {
  label: string;
  value: number;
  presentation?: NumericPresentation;
  currencySymbol?: string;
  /** display formula, e.g. "SUM(Sales)" or "Profit ÷ Revenue" */
  formula?: string;
  /** quiet caption under the figure */
  caption?: string;
  /** phase 4 — presentation config (icon, trend, conditional colours…) */
  config?: MetricConfig;
}

/** A chart placed on the dashboard. */
export interface ChartNodeSpec {
  chart: ChartSpec;
  /** phase 5 — presentation config (orientation, styling, annotations…) */
  config?: ChartConfig;
}

/** A column of a dashboard data table. */
export interface TableColumnSpec {
  name: string;
  presentation?: NumericPresentation;
  currencySymbol?: string;
  align?: "left" | "right";
}

/** A ranked data table (e.g. best-performing products). */
export interface TableNodeSpec {
  columns: TableColumnSpec[];
  /** raw cell values — presentation formatting happens at render time */
  rows: (number | string | null)[][];
}

/** An insight card — deterministic sentences with real numbers. */
export interface InsightNodeSpec {
  heading: string;
  lines: string[];
  /** phase 4 — typography overrides for the lines */
  style?: TextStyle;
}

/** Text content of titles, subtitles and text blocks. */
export interface TextNodeSpec {
  text: string;
  /** phase 4 — typography overrides */
  style?: TextStyle;
}

/** A picture — uploaded (data URL) or linked. */
export interface ImageNodeSpec {
  src: string | null;
  alt: string;
  fit: "cover" | "contain" | "fill";
}

/** A decorative shape. */
export interface ShapeNodeSpec {
  shape: "rect" | "ellipse" | "line";
  fill: string | null;
  stroke: string | null;
  strokeWidth: number;
}

/** A hairline rule. */
export interface DividerNodeSpec {
  thickness: number;
  color: string | null;
  /** a quiet champagne gradient when true */
  gradient: boolean;
}

/** An interactive filter control — phase 7 widened to six presentations. */
export interface FilterNodeSpec {
  label: string;
  style: "pills" | "select" | "multiselect" | "search" | "daterange" | "range";
}

export type NodeSpec =
  | MetricNodeSpec
  | ChartNodeSpec
  | TableNodeSpec
  | InsightNodeSpec
  | TextNodeSpec
  | ImageNodeSpec
  | ShapeNodeSpec
  | DividerNodeSpec
  | FilterNodeSpec;

/**
 * One element proposed for the dashboard. The span is a *preferred*
 * 12-column width; the layout engine may justify rows. `rationale` and
 * `question` are mandatory — every element must explain itself. Phase 4
 * attaches the live binding so generated elements stay editable data.
 */
export interface BlueprintNode {
  id: string;
  kind: "metric" | "chart" | "table" | "text" | "filter";
  /** element title shown on the card, e.g. "Monthly Sales" */
  title: string;
  /** preferred width in 12ths of the content area */
  span: number;
  spec: NodeSpec;
  /** why the generator included this element — grounded, with numbers */
  rationale: string;
  /** the question this element answers */
  question: string;
  /** phase 4 — live data binding carried onto the placed node */
  binding?: MetricBinding | ChartBinding | TableBinding | FilterBinding | null;
}

/** The dashboard's display name (advisory naming, deterministic fallback). */
export interface DashboardBrief {
  title: string;
  subtitle: string;
  /** true when the language model named it; false for the fallback */
  aiAssisted: boolean;
}

/**
 * What the deterministic composer produced: the elements, the decisions
 * it made (what was included — and skipped — and why), and a fallback
 * name. `empty` is true only when the dataset offers nothing to compose.
 */
export interface DashboardBlueprint {
  brief: DashboardBrief;
  nodes: BlueprintNode[];
  /** composition decisions, human-readable */
  notes: string[];
  empty: boolean;
  emptyReason?: string;
}

/** Re-exported for convenience of node consumers. */
export type { CellValue };
