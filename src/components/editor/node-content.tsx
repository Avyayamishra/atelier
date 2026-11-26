"use client";

import { useMemo } from "react";
import { Info, TrendingDown, TrendingUp } from "lucide-react";

import { EChart, type EChartHandlers } from "@/components/workspace/echart";
import { KPI_ICONS } from "./kpi-icons";
import { FilterCard, type FilterControlView } from "./filter-controls";
import { DrillThroughButton } from "./drill-through";
import { buildChartOption } from "@/engines/viz";
import {
  chartBindingComplete,
  computeChartSpec,
  computeDateBounds,
  computeFilterBounds,
  computeFilterValues,
  computeMetric,
  computeTableSpec,
  grainLabel,
  type RowFilter,
  type MetricView,
} from "@/engines/viz/compute";
import {
  bucketRange,
  finerGrain,
  type DrillCrumb,
} from "@/engines/viz/filters";
import { resolveDataset } from "@/engines/data";
import { useShiftHeld } from "@/hooks/use-shift-held";
import type {
  ChartBinding,
  ConditionalRule,
  ElementStyle,
  MetricBinding,
  TableBinding,
  TextStyle,
  CanvasNode,
} from "@/engines/editor/types";
import { DEFAULT_STYLE } from "@/engines/editor/types";
import { frameCss, resolveColor } from "./frame";
import type {
  ChartNodeSpec,
  ChartSpec,
  DividerNodeSpec,
  ImageNodeSpec,
  InsightNodeSpec,
  MetricNodeSpec,
  ShapeNodeSpec,
  TableNodeSpec,
  TextNodeSpec,
} from "@/engines/viz/types";
import type { DatasetRecord } from "@/lib/projects/types";
import { formatByPresentation } from "@/lib/format";
import { useDesignStore } from "@/stores/use-design-store";
import type { PaperPalette } from "@/components/workspace/paper";
import { fontStackOf } from "@/engines/theme/resolve";
import type { ResolvedTheme } from "@/engines/theme/types";

// The frame dress lives in ./frame now; re-exported so the older
// imports (properties/common) keep working untouched.
export { frameCss, resolveColor };

/* For the type-only consumers of this module. */
export type { FilterBinding } from "@/engines/editor/types";

const CHART_EYEBROW: Record<string, string> = {
  bar: "Comparison",
  line: "Trend",
  area: "Trend",
  pie: "Composition",
  donut: "Composition",
  hbar: "Ranking",
  scatter: "Correlation",
  heatmap: "Density",
  treemap: "Composition",
};

/** The quiet "why" affordance every element carries. */
function WhyMark({ node, paper }: { node: CanvasNode; paper: PaperPalette }) {
  if (!node.rationale) return null;
  return (
    <span className="group/why relative inline-flex" title="Why this element exists">
      <Info
        className="size-3 cursor-help"
        style={{ color: paper.sub, opacity: 0.55 }}
        aria-hidden
      />
      <span
        role="tooltip"
        className="pointer-events-none absolute right-0 top-4 z-30 w-64 rounded-md border p-3 text-left opacity-0 shadow-card transition-opacity duration-200 group-hover/why:opacity-100"
        style={{
          backgroundColor: paper.dark ? "#1b1e1b" : "#fffdf6",
          borderColor: paper.cardBorder,
          color: paper.ink,
        }}
      >
        <span
          className="block text-[9px] font-medium uppercase tracking-[0.18em]"
          style={{ color: paper.goldText }}
        >
          Why this is here
        </span>
        <span className="mt-1 block text-[10.5px] leading-relaxed">{node.rationale}</span>
        {node.question ? (
          <span
            className="mt-1.5 block border-t pt-1.5 text-[10.5px] italic leading-relaxed"
            style={{ borderColor: paper.rowRule, color: paper.sub }}
          >
            Answers: “{node.question}”
          </span>
        ) : null}
      </span>
    </span>
  );
}

function NodeHeader({
  node,
  eyebrow,
  paper,
  theme,
  right,
}: {
  node: CanvasNode;
  eyebrow: string;
  paper: PaperPalette;
  theme?: ResolvedTheme | null;
  right?: React.ReactNode;
}) {
  return (
    <header className="flex shrink-0 items-start justify-between gap-2 px-3.5 pb-1 pt-2.5">
      <div className="min-w-0">
        <p
          className="text-[8.5px] font-semibold uppercase tracking-[0.2em]"
          style={{ color: paper.goldText }}
        >
          {eyebrow}
        </p>
        <h4
          className="mt-1 truncate font-display text-[13.5px] font-semibold leading-tight"
          style={{ color: paper.ink, fontFamily: theme?.displayStack }}
          title={node.title}
        >
          {node.title}
        </h4>
        {node.question ? (
          <p
            className="mt-0.5 truncate text-[10.5px] italic leading-snug"
            style={{ color: paper.sub }}
            title={node.question}
          >
            “{node.question}”
          </p>
        ) : null}
      </div>
      <span className="mt-0.5 shrink-0">
        {right}
        <WhyMark node={node} paper={paper} />
      </span>
    </header>
  );
}

/* ------------------------------------------------------------------ *
 * The live-data hook — bindings → deterministic specs
 * ------------------------------------------------------------------ */

export interface BoundView {
  metric?: MetricView;
  chart?: ChartSpec;
  table?: TableNodeSpec;
  /** distinct values for a filter control (cascaded by the other filters) */
  filterValues?: string[];
  /** numeric span for a range control */
  filterBounds?: { min: number; max: number } | null;
  /** date span for a date-range control */
  dateBounds?: { min: string; max: string } | null;

  /* ---- phase 7 ---- */
  /** cross-filtered values on this chart's own fields — highlighted, not applied */
  highlight?: string[];
  /** the filters this element was actually computed with (drill-through reads them) */
  appliedFilters?: RowFilter[];
  /** the binding the chart computed with (the drill's grain override folded in) */
  effectiveBinding?: ChartBinding;
  /** true when the chart's dimension is a date column (clicks drill) */
  temporal?: boolean;
}

/** True when the column reads as a date — the same test the compute engine applies. */
function temporalDimensionOf(ds: DatasetRecord, dimension: string | null | undefined): boolean {
  if (!dimension) return false;
  const resolved = resolveDataset(ds);
  const index = resolved.columns.findIndex((c) => c.name === dimension);
  if (index < 0) return false;
  if (resolved.columns[index].type === "date") return true;
  const first = resolved.rows[0]?.[index];
  return first !== null && first !== undefined && /^\d{4}/.test(String(first));
}

export function useBoundView(
  node: CanvasNode,
  datasets: DatasetRecord[],
  filters: RowFilter[],
  drillPath: DrillCrumb[],
): BoundView | null {
  return useMemo(() => {
    const b = node.binding;
    if (!b || typeof b !== "object") return null;
    const ds = datasets.find((d) => d.id === (b as { datasetId: string }).datasetId);
    if (!ds) return null;

    if (node.kind === "metric" && "mode" in b) {
      return {
        metric: computeMetric(ds, b as MetricBinding, filters),
        appliedFilters: filters,
      };
    }

    if (node.kind === "chart" && "chartKind" in b && chartBindingComplete(b as ChartBinding)) {
      const binding = b as ChartBinding;

      /*
       * Cross-filter exemption: a cross filter over this chart's own
       * encoding fields (its dimension or colour split) does not filter
       * the chart — the chart keeps every value and highlights the
       * selection instead. Everything else (controls, other fields'
       * cross filters) applies. `ignoreFilters` opts out of the lot.
       */
      const selfFields = new Set(
        [binding.dimension, binding.colorBy].filter((f): f is string => Boolean(f)),
      );
      const applied: RowFilter[] = [];
      const highlight: string[] = [];
      if (!binding.ignoreFilters) {
        for (const f of filters) {
          if (f.origin === "cross" && selfFields.has(f.field)) {
            if (f.values) highlight.push(...f.values);
            continue;
          }
          applied.push(f);
        }
      }

      // The drill window over the chart's own temporal dimension.
      const last = drillPath[drillPath.length - 1];
      if (last && binding.dimension) {
        applied.push({
          field: binding.dimension,
          from: last.from,
          to: last.to,
          origin: "drill",
        });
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

      return {
        chart: computeChartSpec(ds, effectiveBinding, applied),
        highlight: highlight.length > 0 ? highlight : undefined,
        appliedFilters: applied,
        effectiveBinding,
        temporal: temporalDimensionOf(ds, binding.dimension),
      };
    }

    if (node.kind === "table" && "dimension" in b && "measures" in b) {
      return {
        table: computeTableSpec(ds, b as TableBinding, filters),
        appliedFilters: filters,
      };
    }

    if (node.kind === "filter" && "field" in b) {
      const fb = b as import("@/engines/editor/types").FilterBinding;
      const spec = node.spec as import("@/engines/viz/types").FilterNodeSpec;
      const style = spec?.style ?? "pills";
      if (style === "daterange") {
        return { dateBounds: computeDateBounds(ds, fb, filters), appliedFilters: filters };
      }
      if (style === "range") {
        return { filterBounds: computeFilterBounds(ds, fb, filters), appliedFilters: filters };
      }
      return { filterValues: computeFilterValues(ds, fb, filters), appliedFilters: filters };
    }

    return null;
    // `node.binding` is reference-stable across geometry edits; `node.spec`
    // carries the control style; the drill path and the filters change the
    // chart's window, so they belong in the key.
  }, [node.kind, node.binding, node.spec, datasets, filters, drillPath]);
}

/* ------------------------------------------------------------------ *
 * KPI card
 * ------------------------------------------------------------------ */

function conditionalColor(
  value: number | null,
  rules: ConditionalRule[] | undefined,
): string | null {
  if (!rules || value === null || !Number.isFinite(value)) return null;
  for (const rule of rules) {
    if (rule.direction === "above" && value > rule.threshold) return rule.color;
    if (rule.direction === "below" && value < rule.threshold) return rule.color;
  }
  return null;
}

function formatKpiValue(
  value: number,
  presentation?: MetricNodeSpec["presentation"],
  currencySymbol?: string | null,
  config?: MetricNodeSpec["config"],
): string {
  const p =
    config?.presentation && config.presentation !== "auto" ? config.presentation : presentation;
  let body: string;
  if (config?.decimals !== null && config?.decimals !== undefined) {
    body = value.toLocaleString("en", {
      minimumFractionDigits: config.decimals,
      maximumFractionDigits: config.decimals,
    });
    if (p === "percent") body = `${body}%`;
    else if (p === "currency") body = `${currencySymbol ?? "$"}${body}`;
  } else {
    body = formatByPresentation(value, p, currencySymbol);
  }
  return `${config?.prefix ?? ""}${body}${config?.suffix ?? ""}`;
}

function Sparkline({
  points,
  color,
  width,
}: {
  points: { label: string; value: number }[];
  color: string;
  width: number;
}) {
  if (points.length < 2) return null;
  const h = 20;
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const path = points
    .map((p, i) => {
      const x = (i / (points.length - 1)) * width;
      const y = h - ((p.value - min) / span) * (h - 2) - 1;
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg
      width={width}
      height={h}
      aria-hidden
      style={{ display: "block" }}
    >
      <path d={path} fill="none" stroke={color} strokeWidth={1.4} strokeLinecap="round" />
    </svg>
  );
}

function MetricCard({
  node,
  paper,
  theme,
  view,
  editing,
}: {
  node: CanvasNode;
  paper: PaperPalette;
  theme?: ResolvedTheme | null;
  view: BoundView | null;
  editing: boolean;
}) {
  const spec = node.spec as MetricNodeSpec;
  const config = spec.config;
  const live = view?.metric;
  const value = live ? live.value : spec.value;
  const presentation = live?.presentation ?? spec.presentation;
  const currency = live?.currencySymbol ?? spec.currencySymbol;
  const formula = live?.formula ?? spec.formula;
  const caption = live?.caption ?? spec.caption;
  const padding = node.style?.padding ?? 16;
  const Icon = config?.icon ? KPI_ICONS[config.icon] : undefined;

  const fontSize = Math.max(22, Math.min(46, node.width / 9));
  const highlight = conditionalColor(value, config?.conditional);
  const trend = config?.showTrend !== false && live?.trend ? live.trend : null;
  const comparison =
    config?.showComparison !== false && live?.comparison ? live.comparison : null;
  const positive = comparison ? comparison.pct >= 0 : true;

  return (
    <article
      className="flex h-full w-full flex-col justify-center"
      style={{ ...frameCss(node.style, paper), padding }}
    >
      <div className="flex items-center justify-between gap-2">
        <p
          className="max-w-[85%] truncate text-[9.5px] font-medium uppercase tracking-[0.16em]"
          style={{ color: paper.sub }}
          contentEditable={editing}
          suppressContentEditableWarning
          onBlur={(e) => {
            const text = e.currentTarget.innerText.trim();
            if (text && text !== spec.label) {
              useDesignStore.getState().updateNode(node.id, {
                spec: { ...spec, label: text },
              });
            }
          }}
        >
          {spec.label}
        </p>
        {Icon ? (
          <Icon className="size-4 shrink-0" style={{ color: paper.goldRule }} aria-hidden />
        ) : null}
      </div>
      <div className="mt-1.5 flex items-end justify-between gap-3">
        <p
          className="font-display font-semibold leading-none tabular"
          style={{
            color: highlight ? resolveColor(highlight, paper.ink) : paper.ink,
            fontSize,
            fontFamily: theme?.displayStack,
          }}
        >
          {value === null || !Number.isFinite(value)
            ? "—"
            : formatKpiValue(value, presentation, currency, config)}
        </p>
        {trend ? <Sparkline points={trend} color={paper.goldRule} width={Math.min(72, node.width / 4)} /> : null}
      </div>
      {comparison ? (
        <p
          className="mt-1.5 inline-flex items-center gap-1 text-[10px] tabular"
          style={{
            color: positive
              ? (theme?.positive ?? "#2e5b43")
              : (theme?.negative ?? "#8f3a2d"),
          }}
        >
          {positive ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}
          {positive ? "+" : ""}
          {comparison.pct}% vs prior {comparison.grain === "day" ? "day" : comparison.grain === "week" ? "week" : comparison.grain === "quarter" ? "quarter" : comparison.grain === "year" ? "year" : "month"}
        </p>
      ) : formula ? (
        <p
          className="mt-1.5 truncate text-[10px] tabular"
          style={{ color: paper.sub }}
          title={formula}
        >
          {formula}
        </p>
      ) : null}
      {comparison ? null : caption ? (
        <p
          className="mt-1 truncate text-[10px] tabular"
          style={{ color: paper.sub }}
          title={caption}
        >
          {caption}
        </p>
      ) : null}
    </article>
  );
}

/* ------------------------------------------------------------------ *
 * Chart card — now a live instrument: clicks cross-filter or drill,
 * the drill path shows as a breadcrumb, the selection highlights.
 * ------------------------------------------------------------------ */

/** What ECharts hands a click handler, as far as we read it. */
interface ChartClickParams {
  dataIndex?: number;
  name?: string;
  seriesName?: string;
  value?: unknown;
}

/** Map a click onto the value it selects, per chart kind. */
function clickedLabel(params: ChartClickParams, chart: ChartSpec): string | null {
  if (chart.kind === "heatmap") {
    const v = params.value as [number, number, number] | undefined;
    if (!Array.isArray(v)) return null;
    return chart.matrix?.rows[v[1]] ?? null;
  }
  const byIndex = params.dataIndex !== undefined ? chart.points[params.dataIndex]?.label : undefined;
  if (typeof byIndex === "string") return byIndex;
  return typeof params.name === "string" && params.name !== "" ? params.name : null;
}

function ChartCard({
  node,
  paper,
  theme,
  view,
  mode,
  datasets,
  drillPath,
}: {
  node: CanvasNode;
  paper: PaperPalette;
  theme?: ResolvedTheme | null;
  view: BoundView | null;
  mode: "edit" | "preview";
  datasets: DatasetRecord[];
  drillPath: DrillCrumb[];
}) {
  const spec = node.spec as ChartNodeSpec;
  const chart: ChartSpec = view?.chart ?? spec.chart;
  const binding = (view?.effectiveBinding ?? node.binding) as ChartBinding | null;
  const temporal = view?.temporal ?? false;
  const drillTo = useDesignStore((s) => s.drillTo);
  const shift = useShiftHeld();

  const clickHint = useMemo(() => {
    if (!binding || binding.ignoreFilters || !binding.dimension) return undefined;
    if (chart.kind === "scatter") return undefined;
    if (temporal) {
      const grain = binding.dateGrain ?? "month";
      return finerGrain(grain) ? "Click to drill · Shift-click to filter" : "Shift-click to filter";
    }
    return "Click to filter the board";
  }, [binding, temporal, chart.kind]);

  const option = useMemo(
    () =>
      buildChartOption(chart, "light", {
        surface: "paper",
        paperDark: paper.dark,
        config: spec.config,
        theme,
        highlight: view?.highlight,
        clickHint,
      }),
    [chart, paper.dark, spec.config, theme, view?.highlight, clickHint],
  );

  const onEvents: EChartHandlers | undefined = useMemo(() => {
    const dimension = binding?.dimension;
    if (!binding || !dimension || chart.kind === "scatter") return undefined;
    return {
      click: (params: unknown) => {
        const p = (Array.isArray(params) ? params[0] : params) as ChartClickParams;
        const label = clickedLabel(p, chart);
        if (!label) return;
        const store = useDesignStore.getState();
        if (temporal) {
          const range = bucketRange(label, binding.dateGrain ?? "month");
          if (!range) return;
          if (shift) {
            store.applyCrossRangeFilter(binding.datasetId, dimension, range.from, range.to);
            return;
          }
          const finer = finerGrain(binding.dateGrain ?? "month");
          if (finer) {
            store.drillDown(node.id, {
              label: grainLabel(label),
              from: range.from,
              to: range.to,
              grain: finer,
            });
          }
          return;
        }
        // A colour split answers with the series (the clicked mark), a plain
        // categorical chart with the axis value.
        if (binding.colorBy && p.seriesName && chart.series && chart.series.length > 1) {
          store.applyCrossFilter(binding.datasetId, binding.colorBy, p.seriesName);
        } else {
          store.applyCrossFilter(binding.datasetId, dimension, label);
        }
      },
    };
  }, [binding, chart, node.id, temporal, shift]);

  const eyebrow = CHART_EYEBROW[chart.kind] ?? "Chart";
  const padding = node.style?.padding ?? 8;
  const empty =
    chart.points.length === 0 && (chart.xy?.length ?? 0) === 0 && !chart.matrix;
  const ds = datasets.find((d) => d.id === binding?.datasetId) ?? null;

  return (
    <article
      className="flex h-full w-full flex-col overflow-hidden"
      style={frameCss(node.style, paper)}
    >
      <NodeHeader
        node={node}
        eyebrow={eyebrow}
        paper={paper}
        theme={theme}
        right={
          <DrillThroughButton
            ds={ds}
            filters={view?.appliedFilters ?? []}
            title={node.title ?? "chart"}
          />
        }
      />
      {drillPath.length > 0 ? (
        <div
          data-no-drag
          className="flex shrink-0 flex-wrap items-center gap-1 px-3.5 pb-1 text-[10px]"
          aria-label="Drill path"
        >
          <button
            type="button"
            onClick={() => drillTo(node.id, 0)}
            className="rounded px-1 py-[1px] transition-colors hover:bg-accent"
            style={{ color: paper.sub }}
          >
            All
          </button>
          {drillPath.map((crumb, i) => (
            <span key={i} className="flex items-center gap-1">
              <span aria-hidden style={{ color: paper.sub, opacity: 0.7 }}>
                ›
              </span>
              <button
                type="button"
                onClick={() => drillTo(node.id, i + 1)}
                className={i === drillPath.length - 1 ? "rounded px-1 py-[1px] tabular" : "rounded px-1 py-[1px] transition-colors hover:bg-accent"}
                style={
                  i === drillPath.length - 1
                    ? { color: paper.goldText, fontWeight: 600 }
                    : { color: paper.sub }
                }
              >
                {crumb.label}
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <div
        data-no-drag
        className="relative min-h-0 flex-1 px-1.5 pb-1.5"
        style={{ padding: `0 ${padding}px ${Math.max(4, padding - 4)}px` }}
      >
        {empty && mode === "edit" ? (
          <div className="flex h-full items-center justify-center text-center">
            <p className="max-w-[220px] text-[11px] leading-relaxed" style={{ color: paper.sub }}>
              Select data in Properties to bring this chart to life.
            </p>
          </div>
        ) : (
          <EChart option={option} className="h-full w-full" onEvents={onEvents} />
        )}
      </div>
    </article>
  );
}

/* ------------------------------------------------------------------ *
 * Table card
 * ------------------------------------------------------------------ */

function TableCard({
  node,
  paper,
  theme,
  view,
}: {
  node: CanvasNode;
  paper: PaperPalette;
  theme?: ResolvedTheme | null;
  view: BoundView | null;
}) {
  const spec = (view?.table ?? node.spec) as TableNodeSpec;
  return (
    <article
      className="flex h-full w-full flex-col overflow-hidden"
      style={frameCss(node.style, paper)}
    >
      <NodeHeader node={node} eyebrow="Data table" paper={paper} theme={theme} />
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-1.5">
        {spec.rows.length === 0 ? (
          <p className="px-2 py-6 text-center text-[11px]" style={{ color: paper.sub }}>
            Select data in Properties to fill this table.
          </p>
        ) : (
          <table className="w-full border-collapse">
            <thead>
              <tr>
                {spec.columns.map((col) => (
                  <th
                    key={col.name}
                    className="px-2 pb-1.5 pt-1 text-[8.5px] font-semibold uppercase tracking-[0.14em]"
                    style={{
                      color: paper.sub,
                      textAlign: col.align === "right" ? "right" : "left",
                      borderBottom: `1px solid ${paper.rowRule}`,
                    }}
                  >
                    {col.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {spec.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => {
                    const col = spec.columns[c];
                    const isNumber = typeof cell === "number";
                    const text =
                      cell === null || cell === undefined
                        ? "—"
                        : isNumber
                          ? formatByPresentation(cell as number, col?.presentation, col?.currencySymbol)
                          : String(cell);
                    const isShare = col?.name === "Share";
                    return (
                      <td
                        key={c}
                        className="max-w-0 truncate px-2 py-[5px] text-[10.5px] tabular"
                        style={{
                          color: isShare ? paper.goldText : paper.ink,
                          textAlign: col?.align === "right" ? "right" : "left",
                          opacity: isShare ? 1 : 0.92,
                          borderBottom:
                            r < spec.rows.length - 1 ? `1px solid ${paper.rowRule}` : undefined,
                        }}
                        title={text}
                      >
                        {text}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </article>
  );
}

/* ------------------------------------------------------------------ *
 * Insight card
 * ------------------------------------------------------------------ */

function InsightCard({
  node,
  paper,
  editing,
}: {
  node: CanvasNode;
  paper: PaperPalette;
  editing: boolean;
}) {
  const spec = node.spec as InsightNodeSpec;
  const ts: TextStyle = spec.style ?? {};
  const padding = node.style?.padding ?? 16;
  return (
    <article
      className="flex h-full w-full flex-col overflow-hidden"
      style={{
        ...frameCss(node.style, paper),
        borderLeft: `2px solid ${paper.goldRule}`,
        padding,
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <p
          className="text-[9px] font-semibold uppercase tracking-[0.2em]"
          style={{ color: paper.goldText }}
          contentEditable={editing}
          suppressContentEditableWarning
          onBlur={(e) => {
            const text = e.currentTarget.innerText.trim();
            if (text && text !== spec.heading) {
              useDesignStore.getState().updateNode(node.id, {
                spec: { ...spec, heading: text },
              });
            }
          }}
        >
          {spec.heading}
        </p>
        <WhyMark node={node} paper={paper} />
      </div>
      <ul
        className={editing ? "mt-2 min-h-0 flex-1 space-y-2 overflow-y-auto" : "mt-2 min-h-0 flex-1 space-y-2 overflow-y-auto"}
        contentEditable={editing}
        suppressContentEditableWarning
        onBlur={(e) => {
          const lines = e.currentTarget.innerText
            .split("\n")
            .map((l) => l.trim())
            .filter((l) => l.length > 0);
          if (lines.length > 0 && lines.join("\n") !== spec.lines.join("\n")) {
            useDesignStore.getState().updateNode(node.id, {
              spec: { ...spec, lines },
            });
          }
        }}
      >
        {spec.lines.map((line, i) => (
          <li key={i} className="flex items-start gap-2.5">
            <span
              aria-hidden
              className="mt-[5.5px] size-1.5 shrink-0 rotate-45"
              style={{ backgroundColor: paper.goldRule, opacity: 0.85 }}
            />
            <span
              className="leading-relaxed"
              style={{
                color: resolveColor(ts.color ?? null, paper.ink),
                fontSize: ts.fontSize ?? 11.5,
                fontWeight: ts.fontWeight ?? 400,
                fontStyle: ts.italic ? "italic" : undefined,
              }}
            >
              {line}
            </span>
          </li>
        ))}
      </ul>
    </article>
  );
}

/* ------------------------------------------------------------------ *
 * Text · title · subtitle
 * ------------------------------------------------------------------ */

const TEXT_DEFAULTS: Record<string, { size: number; weight: number; muted: boolean; display: boolean }> = {
  title: { size: 30, weight: 600, muted: false, display: true },
  subtitle: { size: 13.5, weight: 400, muted: true, display: false },
  text: { size: 12.5, weight: 400, muted: false, display: false },
};

/** The stack a text element's voice resolves to — the theme's when the board carries one. */
function textStackOf(
  choice: TextStyle["fontFamily"] | undefined,
  defaults: { display: boolean },
  theme: ResolvedTheme | null | undefined,
): string | undefined {
  const family = choice ?? (defaults.display ? "display" : "sans");
  if (!theme) return undefined; // no theme — the chrome classes dress the text
  if (family === "display") return theme.displayStack;
  if (family === "mono") return fontStackOf("mono");
  return theme.bodyStack;
}

function TextCard({
  node,
  paper,
  theme,
  editing,
}: {
  node: CanvasNode;
  paper: PaperPalette;
  theme?: ResolvedTheme | null;
  editing: boolean;
}) {
  const spec = node.spec as TextNodeSpec;
  const defaults = TEXT_DEFAULTS[node.kind] ?? TEXT_DEFAULTS.text;
  const ts: TextStyle = spec.style ?? {};
  const align = ts.align ?? "left";
  const family = ts.fontFamily ?? (defaults.display ? "display" : "sans");
  return (
    <div
      className="flex h-full w-full items-start"
      style={{
        ...frameCss(node.style, paper),
        justifyContent:
          align === "center" ? "center" : align === "right" ? "flex-end" : "flex-start",
      }}
    >
      <p
        className={
          family === "display"
            ? "font-display"
            : family === "mono"
              ? "font-mono"
              : "font-sans"
        }
        style={{
          color: resolveColor(ts.color ?? null, defaults.muted ? paper.sub : paper.ink),
          fontSize: ts.fontSize ?? defaults.size,
          fontWeight: ts.fontWeight ?? defaults.weight,
          fontStyle: ts.italic ? "italic" : undefined,
          textTransform: ts.uppercase ? "uppercase" : undefined,
          letterSpacing: ts.letterSpacing ? `${ts.letterSpacing / 100}em` : undefined,
          textAlign: align,
          lineHeight: 1.35,
          width: "100%",
          fontFamily: textStackOf(ts.fontFamily, defaults, theme),
          outline: editing ? "1px dashed " + paper.goldRule : undefined,
          outlineOffset: 4,
        }}
        contentEditable={editing}
        suppressContentEditableWarning
        onBlur={(e) => {
          const text = e.currentTarget.innerText.replace(/\n+$/, "");
          if (text !== spec.text) {
            useDesignStore.getState().updateNode(node.id, {
              spec: { ...spec, text },
            });
          }
        }}
      >
        {spec.text}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Image · shape · divider
 * ------------------------------------------------------------------ */

function ImageCard({ node, paper }: { node: CanvasNode; paper: PaperPalette }) {
  const spec = node.spec as ImageNodeSpec;
  return (
    <div
      className="h-full w-full overflow-hidden"
      style={{ ...frameCss(node.style, paper), borderRadius: node.style?.radius ?? 6 }}
    >
      {spec.src ? (
        <img
          src={spec.src}
          alt={spec.alt || "Dashboard image"}
          className="h-full w-full"
          style={{
            objectFit: spec.fit === "fill" ? "fill" : spec.fit === "contain" ? "contain" : "cover",
          }}
          draggable={false}
        />
      ) : (
        <div
          className="flex h-full w-full flex-col items-center justify-center gap-2 text-center"
          style={{ color: paper.sub }}
        >
          <span
            aria-hidden
            className="flex size-10 items-center justify-center rounded-full border"
            style={{ borderColor: paper.cardBorder }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <path d="m21 15-5-5L5 21" />
            </svg>
          </span>
          <p className="max-w-[80%] text-[10.5px] leading-relaxed">
            Link or upload an image in Properties.
          </p>
        </div>
      )}
    </div>
  );
}

function ShapeCard({ node, paper }: { node: CanvasNode; paper: PaperPalette }) {
  const spec = node.spec as ShapeNodeSpec;
  if (spec.shape === "line") {
    const thickness = Math.max(1, spec.strokeWidth || 2);
    return (
      <div className="flex h-full w-full items-center justify-center" aria-hidden>
        <div
          style={{
            width: "100%",
            height: thickness,
            backgroundColor: resolveColor(spec.stroke ?? null, paper.goldRule),
            borderRadius: thickness,
          }}
        />
      </div>
    );
  }
  return (
    <div
      aria-hidden
      className="h-full w-full"
      style={{
        backgroundColor:
          spec.fill === null || spec.fill === "none"
            ? "transparent"
            : resolveColor(spec.fill, paper.card),
        border:
          spec.stroke && spec.strokeWidth > 0
            ? `${spec.strokeWidth}px solid ${resolveColor(spec.stroke, paper.ink)}`
            : "none",
        borderRadius: spec.shape === "ellipse" ? "50%" : (node.style?.radius ?? 6),
      }}
    />
  );
}

function DividerCard({ node, paper }: { node: CanvasNode; paper: PaperPalette }) {
  const spec = node.spec as DividerNodeSpec;
  const thickness = Math.max(1, spec.thickness);
  const color = resolveColor(spec.color ?? null, paper.goldRule);
  return (
    <div className="flex h-full w-full items-center" aria-hidden>
      {spec.gradient ? (
        <div
          className="w-full"
          style={{
            height: thickness,
            background: `linear-gradient(90deg, ${color}, transparent)`,
          }}
        />
      ) : (
        <div
          className="w-full"
          style={{ height: thickness, backgroundColor: color, opacity: 0.5 }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * The dispatcher
 * ------------------------------------------------------------------ */

export function NodeContent({
  node,
  paper,
  theme,
  datasets,
  filters,
  mode = "edit",
}: {
  node: CanvasNode;
  paper: PaperPalette;
  /** phase 10 — the board's resolved design system, when one is carried */
  theme?: ResolvedTheme | null;
  datasets: DatasetRecord[];
  filters: RowFilter[];
  mode?: "edit" | "preview";
}) {
  const editingTextId = useDesignStore((s) => s.editingTextId);
  const drillPath = useDesignStore((s) => s.drillState[node.id]) ?? [];
  const view = useBoundView(node, datasets, filters, drillPath);
  const editing = editingTextId === node.id;

  switch (node.kind) {
    case "metric":
      return <MetricCard node={node} paper={paper} theme={theme} view={view} editing={editing} />;
    case "chart":
      return (
        <ChartCard
          node={node}
          paper={paper}
          theme={theme}
          view={view}
          mode={mode}
          datasets={datasets}
          drillPath={drillPath}
        />
      );
    case "table":
      return <TableCard node={node} paper={paper} theme={theme} view={view} />;
    case "insight":
      return <InsightCard node={node} paper={paper} editing={editing} />;
    case "title":
    case "subtitle":
    case "text":
      return <TextCard node={node} paper={paper} theme={theme} editing={editing} />;
    case "image":
      return <ImageCard node={node} paper={paper} />;
    case "shape":
      return <ShapeCard node={node} paper={paper} />;
    case "divider":
      return <DividerCard node={node} paper={paper} />;
    case "filter":
      return (
        <FilterCard
          node={node}
          paper={paper}
          view={
            view
              ? {
                  values: view.filterValues ?? [],
                  bounds: view.filterBounds ?? null,
                  dateBounds: view.dateBounds ?? null,
                }
              : null
          }
        />
      );
    default:
      return null;
  }
}