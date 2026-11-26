/**
 * ATELIER — DESIGN EDITOR · ELEMENT FACTORY
 *
 * Creates canvas nodes with the house's default presentation — the sizes,
 * frames and starting content every element adopts when it is dragged
 * from the library or added by the generator. Data-bound kinds arrive
 * pre-wired to the dataset's most meaningful column (via the deterministic
 * intelligence study), so a dropped chart is never empty.
 */

import type {
  ChartBinding,
  CanvasNode,
  MetricBinding,
  NodeKind,
  TableBinding,
  FilterBinding,
} from "./types";
import { DEFAULT_STYLE, EDITOR_GRID } from "./types";
import type {
  ChartNodeSpec,
  DividerNodeSpec,
  FilterNodeSpec,
  ImageNodeSpec,
  InsightNodeSpec,
  ShapeNodeSpec,
  TextNodeSpec,
} from "@/engines/viz/types";
import type { DatasetRecord } from "@/lib/projects/types";
import { buildIntelligence } from "@/engines/data";
import type { IntelligenceReport } from "@/engines/data/types";

/* ------------------------------------------------------------------ *
 * Ids
 * ------------------------------------------------------------------ */

let counter = 0;
export function newElementId(): string {
  counter += 1;
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `el-${rand}-${counter}`;
}

/* ------------------------------------------------------------------ *
 * Default geometry per kind
 * ------------------------------------------------------------------ */

const DEFAULT_SIZE: Record<NodeKind, { width: number; height: number }> = {
  chart: { width: 480, height: 300 },
  metric: { width: 300, height: 148 },
  table: { width: 560, height: 320 },
  insight: { width: 360, height: 240 },
  title: { width: 720, height: 64 },
  subtitle: { width: 600, height: 44 },
  text: { width: 320, height: 120 },
  image: { width: 360, height: 240 },
  shape: { width: 240, height: 160 },
  divider: { width: 320, height: 16 },
  filter: { width: 300, height: 64 },
};

/** Round geometry onto the editing grid so new elements land crisply. */
function gr(v: number): number {
  return Math.round(v / EDITOR_GRID) * EDITOR_GRID;
}

/* ------------------------------------------------------------------ *
 * Data-aware defaults (from the deterministic study)
 * ------------------------------------------------------------------ */

/** The most meaningful column names for wiring a new element. */
export function studyOf(ds: DatasetRecord): IntelligenceReport {
  return ds.intelligence ?? buildIntelligence(ds.profile, ds.columns, ds.rows);
}

function firstMeasure(ds: DatasetRecord): string | null {
  return studyOf(ds).measures[0] ?? null;
}

/** A dimension with 2–12 values (ideal for bars and donuts), else any. */
function firstCategory(ds: DatasetRecord): string | null {
  const report = studyOf(ds);
  const dims = [...report.dimensions, ...report.geography];
  const profile = new Map(ds.profile.columns.map((c) => [c.name, c]));
  const narrow = dims.find((d) => (profile.get(d)?.distinct ?? 0) >= 2 && (profile.get(d)?.distinct ?? 0) <= 12);
  return narrow ?? dims[0] ?? null;
}

function firstDate(ds: DatasetRecord): string | null {
  return studyOf(ds).dateColumns[0] ?? null;
}

function columnIsDate(ds: DatasetRecord, name: string | null): boolean {
  if (!name) return false;
  return ds.columns.some((c) => c.name === name && c.type === "date");
}

function defaultChartBinding(
  chartKind: ChartBinding["chartKind"],
  ds: DatasetRecord,
): ChartBinding {
  const measure = firstMeasure(ds);
  const date = firstDate(ds);
  const category = firstCategory(ds);
  const temporal = chartKind === "line" || chartKind === "area";
  const dimension = temporal ? (date ?? category) : category;
  const useDate = columnIsDate(ds, dimension) && dimension === date;
  const grain = useDate ? (studyOf(ds).dateGrain?.grain ?? "month") : null;
  return {
    datasetId: ds.id,
    chartKind,
    dimension,
    dimension2: chartKind === "heatmap" ? (category !== dimension ? category : null) : null,
    dateGrain: grain,
    measure,
    agg: "sum",
    limit: chartKind === "treemap" ? 12 : chartKind === "hbar" ? 10 : null,
    sort: temporal || useDate ? "label-asc" : "value-desc",
  };
}

/* ------------------------------------------------------------------ *
 * The factory
 * ------------------------------------------------------------------ */

export interface FactoryContext {
  /** dataset used to wire new data elements; null leaves them unbound */
  dataset: DatasetRecord | null;
  /** position on the page; defaults to a tidy spot near the centre */
  at?: { x: number; y: number };
  /** page size, used to clamp placement */
  pageSize?: { width: number; height: number };
}

function place(
  at: { x: number; y: number } | undefined,
  size: { width: number; height: number },
  pageSize: { width: number; height: number } | undefined,
): { x: number; y: number } {
  if (at) {
    const maxX = (pageSize?.width ?? 1600) - size.width;
    const maxY = (pageSize?.height ?? 900) - size.height;
    return {
      x: gr(Math.max(0, Math.min(at.x, maxX))),
      y: gr(Math.max(0, Math.min(at.y, maxY))),
    };
  }
  const w = pageSize?.width ?? 1600;
  const h = pageSize?.height ?? 900;
  return { x: gr(w / 2 - size.width / 2), y: gr(h / 2 - size.height / 2) };
}

/** Create any element. `kind` beyond chart specifics (e.g. "shape:ellipse") via `variant`. */
export function createElement(
  kind: NodeKind,
  ctx: FactoryContext,
  variant?: string,
): CanvasNode {
  const ds = ctx.dataset;
  const size = DEFAULT_SIZE[kind];
  const pos = place(ctx.at, size, ctx.pageSize);
  const base = {
    id: newElementId(),
    x: pos.x,
    y: pos.y,
    width: size.width,
    height: size.height,
    style: { ...DEFAULT_STYLE },
  };

  switch (kind) {
    case "metric": {
      const measure = ds ? firstMeasure(ds) : null;
      const binding: MetricBinding | null = ds
        ? {
            datasetId: ds.id,
            mode: measure ? "measure" : "count",
            field: measure,
            agg: "sum",
            dateField: firstDate(ds),
            dateGrain: firstDate(ds) ? (studyOf(ds).dateGrain?.grain ?? "month") : null,
          }
        : null;
      return {
        ...base,
        kind: "metric",
        name: "KPI card",
        title: measure ? `Total ${measure}` : "Record count",
        spec: { label: measure ? `Total ${measure}` : "Records", value: 0 },
        binding,
      };
    }
    case "chart": {
      const chartKind = (variant as ChartBinding["chartKind"]) ?? "bar";
      const binding = ds ? defaultChartBinding(chartKind, ds) : null;
      const spec: ChartNodeSpec = {
        chart: {
          kind: chartKind,
          points: [],
          xLabel: ds ? (binding?.dimension ?? "") : "",
          yLabel: ds ? (binding?.measure ?? "Rows") : "Rows",
        },
      };
      return {
        ...base,
        kind: "chart",
        name: CHART_LABEL[chartKind],
        title: "New chart",
        spec,
        binding,
        style: { ...DEFAULT_STYLE, padding: 8 },
      };
    }
    case "table": {
      const dimension = ds ? firstCategory(ds) : null;
      const measure = ds ? firstMeasure(ds) : null;
      const binding: TableBinding | null =
        ds && dimension
          ? {
              datasetId: ds.id,
              dimension,
              measures: measure ? [measure] : [],
              agg: "sum",
              limit: 8,
              showShare: true,
            }
          : null;
      return {
        ...base,
        kind: "table",
        name: "Data table",
        title: dimension ? `${dimension} performance` : "Data table",
        spec: { columns: [], rows: [] },
        binding,
      };
    }
    case "insight": {
      const spec: InsightNodeSpec = {
        heading: "What stands out",
        lines: ["Double-click to edit this card's observations."],
      };
      return { ...base, kind: "insight", name: "Insight card", title: "What stands out", spec };
    }
    case "title": {
      const spec: TextNodeSpec = { text: "A considered headline" };
      return {
        ...base,
        kind: "title",
        name: "Title",
        spec,
        style: { ...DEFAULT_STYLE, background: "none", borderWidth: 0, shadow: "none", padding: 0 },
      };
    }
    case "subtitle": {
      const spec: TextNodeSpec = { text: "A quiet subheadline, set in sentence case." };
      return {
        ...base,
        kind: "subtitle",
        name: "Subtitle",
        spec,
        style: { ...DEFAULT_STYLE, background: "none", borderWidth: 0, shadow: "none", padding: 0 },
      };
    }
    case "text": {
      const spec: TextNodeSpec = { text: "Text block — double-click to edit." };
      return {
        ...base,
        kind: "text",
        name: "Text",
        spec,
        style: { ...DEFAULT_STYLE, background: "none", borderWidth: 0, shadow: "none", padding: 0 },
      };
    }
    case "image": {
      const spec: ImageNodeSpec = { src: null, alt: "Uploaded image", fit: "cover" };
      return {
        ...base,
        kind: "image",
        name: "Image",
        spec,
        style: { ...DEFAULT_STYLE, background: "porcelain", borderWidth: 0, shadow: "subtle", padding: 0 },
      };
    }
    case "shape": {
      const shape = (variant as ShapeNodeSpec["shape"]) ?? "rect";
      const spec: ShapeNodeSpec = { shape, fill: "#EFEDE4", stroke: null, strokeWidth: 0 };
      return {
        ...base,
        width: shape === "line" ? 240 : size.width,
        height: shape === "line" ? 8 : size.height,
        kind: "shape",
        name: shape === "rect" ? "Rectangle" : shape === "ellipse" ? "Ellipse" : "Line",
        spec,
        style: { ...DEFAULT_STYLE, background: "none", borderWidth: 0, shadow: "none", padding: 0 },
      };
    }
    case "divider": {
      const spec: DividerNodeSpec = { thickness: 1, color: null, gradient: true };
      return {
        ...base,
        kind: "divider",
        name: "Divider",
        spec,
        style: { ...DEFAULT_STYLE, background: "none", borderWidth: 0, shadow: "none", padding: 0 },
      };
    }
    case "filter": {
      const control = (variant as FilterNodeSpec["style"]) ?? "pills";
      // The control's natural field follows its presentation: a date
      // window wants a date column, a slider a measure, the rest a category.
      const field = ds
        ? control === "daterange"
          ? firstDate(ds)
          : control === "range"
            ? firstMeasure(ds)
            : firstCategory(ds)
        : null;
      const binding: FilterBinding | null =
        ds && field ? { datasetId: ds.id, field, scope: "all-pages" } : null;
      const spec: FilterNodeSpec = { label: field ?? "Filter", style: control };
      return {
        ...base,
        kind: "filter",
        name: FILTER_LABEL[control] ?? "Filter",
        title: field ?? "Filter",
        spec,
        binding,
      };
    }
  }
}

/** Layer-panel label for a node, honouring renames. */
export function nodeLabel(node: CanvasNode, kindLabelFallback: string): string {
  return node.name ?? node.title ?? kindLabelFallback;
}

/** Human labels for the chart kinds — used by the library, layers and properties. */
export const CHART_LABEL: Record<ChartBinding["chartKind"], string> = {
  bar: "Bar chart",
  line: "Line chart",
  area: "Area chart",
  pie: "Pie chart",
  donut: "Donut chart",
  hbar: "Ranking bars",
  scatter: "Scatter plot",
  heatmap: "Heatmap",
  treemap: "Treemap",
};

/** Chart kinds the properties panel lets a chart element switch between. */
export const CHART_KINDS_SWITCHABLE: ChartBinding["chartKind"][] = [
  "bar",
  "line",
  "area",
  "pie",
  "donut",
  "hbar",
  "scatter",
  "heatmap",
  "treemap",
];

/** Human labels for the filter control presentations. */
export const FILTER_LABEL: Record<FilterNodeSpec["style"], string> = {
  pills: "Filter pills",
  select: "Dropdown filter",
  multiselect: "Multi-select filter",
  search: "Searchable filter",
  daterange: "Date-range filter",
  range: "Range filter",
};
