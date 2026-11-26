/**
 * ATELIER — DESIGN EDITOR TYPES
 * Layer 3 of the architecture: dashboard layouts, positioning, sizing,
 * styling and canvas document state.
 *
 * PHASE 4 turns the dashboard into a living design document — the Canva
 * heart of the product. The canvas node grows editorial fields (layer
 * name, lock, visibility, grouping, frame style) and may carry a data
 * binding so elements stay live: change the measure and the numbers
 * recompute deterministically. The dashboard document gains pages, so a
 * board can hold several sheets. Everything is plain JSON — persisted in
 * IndexedDB, undoable, exportable.
 */

import type {
  AggregateOp,
  DateGrain,
  NumericPresentation,
} from "@/engines/data/types";
import type { TableCalcConfig } from "@/engines/viz/table-calc";
import type { ThemeSettings } from "@/engines/theme/types";

/* ------------------------------------------------------------------ *
 * The canvas document — the "design file" of a dashboard
 * ------------------------------------------------------------------ */

export interface CanvasDoc {
  /** logical canvas size in px (16:9 → 1600x900, 4:3 → 1440x1080, auto → flexible) */
  width: number;
  height: number;
  /** background tint preset (legacy path; a theme overrides it when carried) */
  background: CanvasBackground;
  /** show the fine dot grid while editing */
  showGrid: boolean;
  /** dashboard-level caption (kept for legacy; the board renders its own titles) */
  title: string | null;
  /** phase 10 — the visual design system the board is dressed in */
  theme?: ThemeSettings | null;
}

export type CanvasBackground = "ivory" | "white" | "ink";
export type CanvasPreset = "16:9" | "4:3" | "auto";

export const CANVAS_PRESETS: Record<CanvasPreset, { width: number; height: number; label: string }> = {
  "16:9": { width: 1600, height: 900, label: "Widescreen · 16:9" },
  "4:3": { width: 1440, height: 1080, label: "Classic · 4:3" },
  auto: { width: 1600, height: 900, label: "Adaptive" },
};

export const DEFAULT_CANVAS: CanvasDoc = {
  width: 1600,
  height: 900,
  background: "ivory",
  showGrid: true,
  title: null,
};

/** The editing grid — positions snap to its multiples, dot render follows. */
export const EDITOR_GRID = 8;
/** Snap tolerance in page pixels for alignment guides. */
export const GUIDE_TOLERANCE = 6;

/* ------------------------------------------------------------------ *
 * Canvas nodes — every element that can live on a page
 * ------------------------------------------------------------------ */

export type NodeKind =
  | "chart" // any ECharts visual (bar, line, area, pie, donut, hbar, scatter, heatmap, treemap)
  | "metric" // KPI card — a headline figure
  | "table" // ranked data table
  | "insight" // editorial card of computed sentences
  | "title" // board headline text
  | "subtitle" // board subheadline text
  | "text" // free text block
  | "image" // picture from a URL or an upload
  | "shape" // rectangle, ellipse, line
  | "divider" // hairline rule
  | "filter"; // interactive filter control

/**
 * A node placed on a page. The spec is an opaque payload owned by the
 * visualization engine; geometry is owned by this layer. Phase 3 gave
 * every generated element its editorial voice (`rationale` and
 * `question`); phase 4 gives it a place in the design — a layer name,
 * a lock, a frame style and (for data elements) a live binding.
 */
export interface CanvasNode {
  id: string;
  kind: NodeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  /** opaque payload owned by the visualization engine */
  spec: unknown;
  /** element title shown on the card (e.g. "Monthly Sales") */
  title?: string;
  /** why the generator included this element — grounded, with numbers */
  rationale?: string;
  /** the question this element answers */
  question?: string;

  /* ---- phase 4 editorial fields (all optional — legacy records keep loading) ---- */
  /** layer name; shown in the layers panel */
  name?: string;
  /** locked elements cannot be moved, resized or deleted */
  locked?: boolean;
  /** hidden elements are kept on the page but not rendered */
  hidden?: boolean;
  /** members of a group share a groupId; groups move, resize and order as one */
  groupId?: string | null;
  /** frame presentation overrides (background, border, shadow, radius, padding) */
  style?: ElementStyle;
  /** live data binding (metric / chart / table / filter elements) */
  binding?: NodeBinding | null;
}

/* ------------------------------------------------------------------ *
 * Bindings — how an element is wired to a dataset
 * ------------------------------------------------------------------ */

/**
 * Chart element bindings. All fields optional — partially-bound charts render their snapshot.
 *
 * PHASE 5 extends the encoding model: several measures at once, a colour
 * dimension to split series by, a size encoding for scatter plots, stacked
 * series and a second value axis. The presentation side of all this lives
 * in `ChartConfig` (on the node spec), never in the binding.
 */
export interface ChartBinding {
  datasetId: string;
  chartKind: "bar" | "line" | "area" | "pie" | "donut" | "hbar" | "scatter" | "heatmap" | "treemap";
  /** category or date column for the axis / slices (null for scatter) */
  dimension?: string | null;
  /** second category column (heatmap columns) */
  dimension2?: string | null;
  /** grain when `dimension` is a date column */
  dateGrain?: DateGrain | null;
  /** numeric column aggregated; null = count rows (primary measure) */
  measure?: string | null;
  /** phase 5 — up to four measures; `measure` mirrors the first for back-compat */
  measures?: string[];
  /** x-axis numeric column (scatter) */
  xMeasure?: string | null;
  agg: AggregateOp;
  /** top-N limit */
  limit?: number | null;
  sort?: "value-desc" | "value-asc" | "label-asc" | "none";
  /** show the legend */
  showLegend?: boolean;
  /** show value labels */
  showLabels?: boolean;
  /** phase 5 — split series colour by this dimension (bar / line / area / hbar) */
  colorBy?: string | null;
  /** phase 5 — scatter point size by this measure */
  sizeBy?: string | null;
  /** phase 5 — stack the series (bar / area / hbar) */
  stack?: boolean;
  /** phase 5 — ride the second measure on a right-hand axis (bar / line / area) */
  dualAxis?: boolean;
  /** phase 6 — a table calculation applied after the aggregation (running total, growth…) */
  tableCalc?: TableCalcConfig | null;
  /** phase 6 — the percentile taken when agg is "percentile" (0–100) */
  percentileP?: number | null;
  /** phase 7 — opt out of the board's filters (a private, chart-local view) */
  ignoreFilters?: boolean;
  /** phase 7 — an extra filter applied to this chart only */
  localFilter?: ChartLocalFilter | null;
}

/** KPI element bindings. */
export interface MetricBinding {
  datasetId: string;
  mode: "measure" | "count" | "derived" | "formula";
  /** measure column (mode "measure") */
  field?: string | null;
  agg?:
    | "sum"
    | "avg"
    | "min"
    | "max"
    | "count-distinct"
    | "median"
    | "stddev"
    | "variance"
    | "percentile";
  /** derived: numerator ÷ denominator, as a percent */
  numerator?: string | null;
  denominator?: string | null;
  /** date column enabling period comparison + sparkline */
  dateField?: string | null;
  dateGrain?: DateGrain | null;
  /** phase 6 — mode "formula": an aggregate formula, e.g. SUM(Profit)/SUM(Sales)*100 */
  formula?: string | null;
  /** phase 6 — the percentile taken when agg is "percentile" (0–100) */
  percentileP?: number | null;
}

/** Table element bindings. */
export interface TableBinding {
  datasetId: string;
  dimension: string;
  /** measure columns displayed beside the dimension (max 4) */
  measures: string[];
  agg: AggregateOp;
  /** rows shown */
  limit: number;
  /** show the share-of-total column */
  showShare?: boolean;
}

/** Filter element bindings — a control over one column's values. */
export interface FilterBinding {
  datasetId: string;
  field: string;
  /** phase 7 — "all-pages" applies on every sheet (synchronised across pages); "page" only while this sheet is on view */
  scope?: "page" | "all-pages";
}

/**
 * Phase 7 — a filter applied to one chart only, ahead of the board's
 * own filters. Authored in the chart's properties panel.
 */
export interface ChartLocalFilter {
  field: string;
  values: string[];
}

export type NodeBinding = ChartBinding | MetricBinding | TableBinding | FilterBinding;

/* ------------------------------------------------------------------ *
 * Frame style + typography (the presentation layer of an element)
 * ------------------------------------------------------------------ */

/** Curated swatches the style controls offer — the house palette. */
export const STYLE_SWATCHES: { id: string; label: string; value: string }[] = [
  { id: "ink", label: "Ink", value: "#20241F" },
  { id: "forest", label: "Forest", value: "#1E3B2C" },
  { id: "gold", label: "Champagne", value: "#A4863C" },
  { id: "oxblood", label: "Oxblood", value: "#8F3A2D" },
  { id: "sage", label: "Sage", value: "#7C9689" },
  { id: "taupe", label: "Taupe", value: "#5C5A4E" },
  { id: "porcelain", label: "Porcelain", value: "#EFEDE4" },
  { id: "paper", label: "Paper", value: "#FFFEFA" },
];

/**
 * Frame presentation shared by every element kind. `background` is
 * "paper" (the page's card surface) | "none" (transparent) or a swatch id
 * from STYLE_SWATCHES (resolved at render against the paper palette).
 */
export interface ElementStyle {
  background?: "paper" | "none" | string;
  /** hex border colour; null = hairline in ink */
  borderColor?: string | null;
  /** 0–3 */
  borderWidth?: number;
  /** 0–20 px */
  radius?: number;
  shadow?: "none" | "subtle" | "lifted";
  /** content padding in px (0–24) */
  padding?: number;
}

/** Text presentation shared by text, title, subtitle, insight elements. */
export interface TextStyle {
  fontFamily?: "display" | "sans" | "mono";
  fontSize?: number;
  fontWeight?: number;
  align?: "left" | "center" | "right";
  /** hex colour; null = the paper's ink */
  color?: string | null;
  italic?: boolean;
  uppercase?: boolean;
  letterSpacing?: number;
}

/** Default frame — a quiet card on the paper. */
export const DEFAULT_STYLE: ElementStyle = {
  background: "paper",
  borderColor: null,
  borderWidth: 1,
  radius: 6,
  shadow: "subtle",
  padding: 16,
};

/* ------------------------------------------------------------------ *
 * KPI presentation config (lives on the metric node's spec)
 * ------------------------------------------------------------------ */

export interface MetricConfig {
  /** show the sparkline trend */
  showTrend?: boolean;
  /** show the comparison-to-previous-period line */
  showComparison?: boolean;
  /** lucide icon name rendered beside the figure */
  icon?: string | null;
  /** number presentation override; "auto" follows the column */
  presentation?: NumericPresentation | "auto";
  /** fixed decimals; null = auto */
  decimals?: number | null;
  prefix?: string;
  suffix?: string;
  /** conditional highlight rules (max 2, first match wins) */
  conditional?: ConditionalRule[];
}

export interface ConditionalRule {
  direction: "above" | "below";
  threshold: number;
  /** swatch id from STYLE_SWATCHES */
  color: string;
}

/* ------------------------------------------------------------------ *
 * Chart presentation config (phase 5 — lives on the chart node's spec)
 * ------------------------------------------------------------------ */

/** A reference line ruled across the value axis. */
export interface ChartRefLine {
  id: string;
  value: number;
  label: string;
  /** which value axis the line rides (dual-axis charts) */
  axis?: "left" | "right";
  /** swatch id or hex; null = the house champagne */
  color?: string | null;
  dashed?: boolean;
}

/** A conditional colour rule — first match wins, values tested per datum. */
export interface ChartConditionalRule {
  direction: "above" | "below";
  threshold: number;
  /** swatch id from STYLE_SWATCHES */
  color: string;
}

/**
 * The presentation wardrobe of a chart — every phase-5 visual control.
 * Data encodings (which fields, how many) live on the binding; everything
 * here is pure presentation, applied by the option builders.
 */
export interface ChartConfig {
  /* ---- series & colour ---- */
  /** per-series colour overrides (swatch id or hex); index-aligned, null = palette */
  seriesColors?: (string | null)[];

  /* ---- bar ---- */
  orientation?: "vertical" | "horizontal";
  /** rounded bar corners in px (0–12) */
  barRadius?: number;
  /** gap between bars of one category, in % of bar width (0–100) */
  barGapPct?: number;
  /** gap between categories, in % of band width (10–100) */
  barCategoryGapPct?: number;
  /** vertical gradient fill on bars */
  barGradient?: boolean;
  /** value label placement */
  labelPosition?: "outside" | "inside" | "none";

  /* ---- line / area ---- */
  /** curved (true) or straight (false) lines */
  curved?: boolean;
  /** stroke weight in px (1–4) */
  lineThickness?: number;
  /** show point markers on the line */
  showMarkers?: boolean;
  /** marker diameter in px (2–10) */
  markerSize?: number;
  /** area fill opacity 0–0.6; null = the kind's default breath */
  areaOpacity?: number | null;
  /** dashed line */
  dashed?: boolean;
  /** mean ± 95% band (only when the aggregation averages) */
  confidenceBand?: boolean;

  /* ---- axes ---- */
  /** hairline gridlines; undefined = the kind's house default */
  showGridlines?: boolean;
  /** category-axis labels; undefined = the kind's house default */
  showXAxisLabels?: boolean;
  /** value-axis labels; undefined = the kind's house default */
  showYAxisLabels?: boolean;
  /** fixed decimals on the value axis; null = auto */
  axisDecimals?: number | null;
  /** compact the value-axis numerals (1.2k, 3.4M) */
  axisCompact?: boolean;
  axisPrefix?: string;
  axisSuffix?: string;

  /* ---- legend & tooltip ---- */
  legendPosition?: "top" | "bottom" | "none";
  /** "crosshair" follows the axis, "follow" the datum; undefined = the kind's default */
  tooltipMode?: "crosshair" | "follow" | "none";

  /* ---- annotations ---- */
  /** ruled reference lines (max 3) */
  referenceLines?: ChartRefLine[];
  /** least-squares trend line */
  showTrendLine?: boolean;

  /* ---- conditional formatting ---- */
  /** per-datum colour rules (max 2, first match wins) */
  conditional?: ChartConditionalRule[];

  /* ---- typography ---- */
  /** chart typeface; "display" is the editorial serif */
  fontFamily?: "sans" | "display";
  /** label / axis annotation size in px (7–14) */
  labelFontSize?: number;
}

/** The quiet default chart — every value either matches the phase-4 house look or is left to the kind's default. */
export const DEFAULT_CHART_CONFIG: ChartConfig = {
  seriesColors: [],
  orientation: "vertical",
  barRadius: 3,
  barGapPct: 30,
  barCategoryGapPct: 20,
  barGradient: false,
  labelPosition: "outside",
  curved: true,
  lineThickness: 1.6,
  showMarkers: false,
  markerSize: 5,
  areaOpacity: null,
  dashed: false,
  confidenceBand: false,
  axisDecimals: null,
  axisCompact: true,
  axisPrefix: "",
  axisSuffix: "",
  legendPosition: "bottom",
  referenceLines: [],
  showTrendLine: false,
  conditional: [],
  fontFamily: "sans",
  labelFontSize: 9.5,
};

/* ------------------------------------------------------------------ *
 * Pages & the dashboard document (phase 4 — v2)
 * ------------------------------------------------------------------ */

/** One sheet of the board. */
export interface DashboardPage {
  id: string;
  name: string;
  nodes: CanvasNode[];
}

/**
 * The dashboard a project carries: named pages of placed elements,
 * generated deterministically from one dataset (AI only names it) and
 * then fully editable — Canva-style — by hand. Persisted on the project
 * record; regenerated as a whole.
 */
export interface DashboardDoc {
  title: string;
  subtitle: string | null;
  /** v2 — the board's pages; always present after migration */
  pages: DashboardPage[];
  /** v1 field — kept optional so legacy records keep parsing */
  nodes?: CanvasNode[];
  /** dataset the dashboard was composed from */
  sourceDatasetId: string;
  sourceDatasetName: string;
  /** epoch ms — when the composition was made */
  generatedAt: number;
  generator: "atelier-auto-v1";
  /** composition decisions (what was included — and skipped — and why) */
  notes: string[];
  /** true when the dashboard was named by the advisory interpreter */
  aiAssisted: boolean;
}

/* ------------------------------------------------------------------ *
 * Migration — legacy phase-3 documents into the phase-4 model
 * ------------------------------------------------------------------ */

const LEGACY_TEXT_KINDS = new Set(["text"]);

/**
 * Migrate a persisted dashboard doc into the phase-4 model: nodes map
 * onto a single first page, legacy insight cards ("text") are re-kinded,
 * and boards that never carried title elements gain them (their masthead
 * was once painted by the stage, not stored as an element).
 */
export function migrateDashboardDoc(doc: DashboardDoc): DashboardDoc {
  if (Array.isArray(doc.pages) && doc.pages.length > 0) {
    return {
      ...doc,
      pages: doc.pages.map((page) => ({
        ...page,
        nodes: page.nodes.map(migrateNode),
      })),
    };
  }

  const legacyNodes = (doc.nodes ?? []).map(migrateNode);
  const width = 1600;
  const nodes: CanvasNode[] = [];

  if (doc.title) {
    nodes.push({
      id: "masthead-title",
      kind: "title",
      x: 32,
      y: 32,
      width: width - 64,
      height: 52,
      spec: { text: doc.title },
      name: "Title",
    });
  }
  if (doc.subtitle) {
    nodes.push({
      id: "masthead-subtitle",
      kind: "subtitle",
      x: 32,
      y: 84,
      width: Math.round((width - 64) * 0.75),
      height: 36,
      spec: { text: doc.subtitle },
      name: "Subtitle",
    });
  }

  return {
    ...doc,
    pages: [
      {
        id: "page-1",
        name: "Page 1",
        nodes: [...nodes, ...legacyNodes],
      },
    ],
    nodes: undefined,
  };
}

/** Bring one node up to the phase-4 model. */
export function migrateNode(node: CanvasNode): CanvasNode {
  if (node.kind === "text" && LEGACY_TEXT_KINDS.has("text") && !isTextSpec(node.spec)) {
    // phase-3 "text" nodes were insight cards; phase-4 text blocks carry { text }
    return { ...node, kind: "insight" };
  }
  return node;
}

function isTextSpec(spec: unknown): spec is { text: string } {
  return (
    typeof spec === "object" &&
    spec !== null &&
    "text" in spec &&
    typeof (spec as { text: unknown }).text === "string"
  );
}

/** Count of visible elements across pages (for the status line). */
export function countNodes(doc: DashboardDoc | null | undefined): number {
  if (!doc) return 0;
  if (Array.isArray(doc.pages)) return doc.pages.reduce((n, p) => n + p.nodes.length, 0);
  return (doc.nodes ?? []).length;
}
