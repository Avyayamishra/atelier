/**
 * ATELIER — EXPORT ENGINE · PURE PAYLOADS
 *
 * The bridge between the live board and every export format: one pure
 * pass that recomputes each page exactly as the reader currently sees it
 * (board filters, page filters, cross-filter exemptions, chart-local
 * filters and drill windows all folded in) and hands back, per node, the
 * computed metric / chart spec / table plus — for charts — the very
 * ECharts option the stage itself would render.
 *
 * Exports are frozen moments: they carry the numbers as computed, and
 * never recompute anything outside the user's device.
 */

import type { EChartsOption } from "echarts";

import type {
  CanvasDoc,
  CanvasNode,
  ChartBinding,
  ChartConfig,
  ElementStyle,
  MetricBinding,
  TableBinding,
  TextStyle,
  DashboardDoc,
} from "@/engines/editor/types";
import {
  chartBindingComplete,
  computeChartSpec,
  computeMetric,
  computeTableSpec,
  type MetricView,
} from "@/engines/viz/compute";
import { effectiveFilters, type DrillCrumb, type FilterState, type RowFilter } from "@/engines/viz/filters";
import { buildChartOption } from "@/engines/viz";
import type { PaperPalette } from "@/components/workspace/paper";
import { paperForCanvas, type ThemedPaper } from "@/engines/theme/resolve";
import type { ChartNodeSpec, ChartSpec, TableNodeSpec, TextNodeSpec } from "@/engines/viz/types";
import type { DatasetRecord } from "@/lib/projects/types";
import { formatByPresentation } from "@/lib/format";

/* ------------------------------------------------------------------ *
 * The per-node payload every export format reads
 * ------------------------------------------------------------------ */

export interface NodePayload {
  node: CanvasNode;
  /** metric elements — the live figure */
  metric?: MetricView;
  /** chart elements — the live aggregation */
  chart?: ChartSpec;
  /** chart elements — the exact ECharts option the stage renders */
  chartOption?: EChartsOption;
  /** chart elements — the presentation config from the node spec */
  chartConfig?: ChartConfig;
  /** table elements — columns + raw rows */
  table?: TableNodeSpec;
}

export interface PagePayload {
  index: number;
  name: string;
  nodes: NodePayload[];
}

export interface BoardPayload {
  doc: DashboardDoc;
  canvas: CanvasDoc;
  paper: ThemedPaper;
  pages: PagePayload[];
}

/** The filters one page reads, exactly as the studio computes them. */
export function pageFilters(
  doc: DashboardDoc,
  filterState: FilterState,
  pageIndex: number,
): RowFilter[] {
  return effectiveFilters(doc, filterState, pageIndex);
}

/**
 * Compute the payload of every visible node of one page. Mirrors the
 * stage's `useBoundView` logic — cross-filter exemptions (a chart keeps
 * every value when the filter rides its own fields), `ignoreFilters`,
 * chart-local filters and drill windows included — without any React.
 */
export function computePagePayload(
  doc: DashboardDoc,
  pageIndex: number,
  datasets: DatasetRecord[],
  filterState: FilterState,
  drillState: Record<string, DrillCrumb[]>,
  paper: ThemedPaper,
): PagePayload {
  const page = doc.pages[Math.min(pageIndex, doc.pages.length - 1)];
  const filters = effectiveFilters(doc, filterState, pageIndex);
  const nodes: NodePayload[] = [];

  for (const node of page.nodes) {
    if (node.hidden) continue;
    const b = node.binding;
    if (!b || typeof b !== "object") {
      nodes.push({ node });
      continue;
    }
    const ds = datasets.find((d) => d.id === (b as { datasetId: string }).datasetId);
    if (!ds) {
      nodes.push({ node });
      continue;
    }

    if (node.kind === "metric" && "mode" in b) {
      nodes.push({ node, metric: computeMetric(ds, b as MetricBinding, filters) });
      continue;
    }

    if (node.kind === "chart" && "chartKind" in b && chartBindingComplete(b as ChartBinding)) {
      const binding = b as ChartBinding;
      const spec = node.spec as ChartNodeSpec;

      // Cross-filter exemption — identical to the stage's rule.
      const selfFields = new Set(
        [binding.dimension, binding.colorBy].filter((f): f is string => Boolean(f)),
      );
      const applied: RowFilter[] = [];
      if (!binding.ignoreFilters) {
        for (const f of filters) {
          if (f.origin === "cross" && selfFields.has(f.field)) continue;
          applied.push(f);
        }
      }
      // The drill window over the chart's own temporal dimension.
      const drillPath = drillState[node.id] ?? [];
      const last = drillPath[drillPath.length - 1];
      if (last && binding.dimension) {
        applied.push({ field: binding.dimension, from: last.from, to: last.to, origin: "drill" });
      }
      // The chart-local filter, authored in Properties.
      if (binding.localFilter && binding.localFilter.values.length > 0 && binding.localFilter.field) {
        applied.push({
          field: binding.localFilter.field,
          values: binding.localFilter.values,
          origin: "control",
        });
      }
      const effectiveBinding: ChartBinding =
        last && binding.dimension ? { ...binding, dateGrain: last.grain } : binding;

      const chart = computeChartSpec(ds, effectiveBinding, applied);
      const chartOption = buildChartOption(chart, "light", {
        surface: "paper",
        paperDark: paper.dark,
        config: spec.config,
        theme: paper.theme ?? null,
      });
      nodes.push({ node, chart, chartOption, chartConfig: spec.config });
      continue;
    }

    if (node.kind === "table" && "dimension" in b && "measures" in b) {
      nodes.push({ node, table: computeTableSpec(ds, b as TableBinding, filters) });
      continue;
    }

    nodes.push({ node });
  }

  return { index: pageIndex, name: page?.name ?? "Page", nodes };
}

/**
 * The whole board as one payload — the paper (theme aware) and every
 * page's nodes, computed. This is the single entry every export format
 * consumes.
 */
export function computeBoardPayload(
  doc: DashboardDoc,
  canvas: CanvasDoc,
  datasets: DatasetRecord[],
  filterState: FilterState,
  drillState: Record<string, DrillCrumb[]>,
  room: "light" | "dark",
): BoardPayload {
  const paper = paperForCanvas(canvas, room);
  return {
    doc,
    canvas,
    paper,
    pages: doc.pages.map((_, i) => computePagePayload(doc, i, datasets, filterState, drillState, paper)),
  };
}

/* ------------------------------------------------------------------ *
 * Display helpers shared by the HTML / PDF builders
 * ------------------------------------------------------------------ */

/** The presentation config of a metric node's spec, as far as export needs it. */
export interface MetricDisplayConfig {
  decimals?: number | null;
  prefix?: string;
  suffix?: string;
}

/** A KPI figure formatted exactly as the card would print it. */
export function metricDisplay(
  metric: MetricView | undefined,
  fallbackValue: number,
  config?: MetricDisplayConfig,
): string {
  const value = metric ? metric.value : fallbackValue;
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const presentation = metric?.presentation;
  const currency = metric?.currencySymbol;
  let body: string;
  if (config?.decimals !== null && config?.decimals !== undefined) {
    body = value.toLocaleString("en", {
      minimumFractionDigits: config.decimals,
      maximumFractionDigits: config.decimals,
    });
    if (presentation === "percent") body = `${body}%`;
    else if (presentation === "currency") body = `${currency ?? "$"}${body}`;
  } else {
    body = formatByPresentation(value, presentation, currency);
  }
  return `${config?.prefix ?? ""}${body}${config?.suffix ?? ""}`;
}

/** The quiet line under a KPI figure — comparison first, then caption, then formula. */
export function metricSubline(metric: MetricView | undefined): string | null {
  if (metric?.comparison) {
    const pct = metric.comparison.pct;
    const grainNoun =
      metric.comparison.grain === "day"
        ? "day"
        : metric.comparison.grain === "week"
          ? "week"
          : metric.comparison.grain === "quarter"
            ? "quarter"
            : metric.comparison.grain === "year"
              ? "year"
              : "month";
    return `${pct >= 0 ? "+" : ""}${pct}% vs prior ${grainNoun}`;
  }
  if (metric?.caption) return metric.caption;
  if (metric?.formula) return metric.formula;
  return null;
}

/** The body text of a text-ish node, as it reads on the board. */
export function textOf(node: CanvasNode): string {
  const spec = node.spec as TextNodeSpec | { text?: string } | null;
  return spec?.text ?? "";
}

/** Typography of a text-ish node resolved to plain values. */
export function textStyleOf(node: CanvasNode): TextStyle {
  const spec = node.spec as { style?: TextStyle } | null;
  return spec?.style ?? {};
}

/** Frame presentation of any node, normalised. */
export function frameOf(node: CanvasNode): ElementStyle {
  return node.style ?? {};
}
