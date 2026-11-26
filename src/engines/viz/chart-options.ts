/**
 * ATELIER — VISUALIZATION ENGINE · CHART COMPOSITION
 *
 * Converts chart specs into ECharts options dressed in the Atelier
 * identity: hairline axes, tabular numerals, forest-green and champagne
 * series, quiet tooltips. Colors resolve from the live CSS theme tokens
 * when charts hang in the app chrome; when they are printed on a canvas
 * paper (the dashboard artboard), a paper-calibrated palette takes over
 * so charts follow the paper, not the room.
 *
 * PHASE 5 dresses every builder with the chart's presentation wardrobe —
 * orientation, styling, annotations, typography — carried on ChartThemeOpts
 * (`opts.config`). Every field is optional and sparse: unset fields keep
 * the phase-4 house look, untouched.
 */

import type {
  BarSeriesOption,
  EChartsOption,
  LineSeriesOption,
  ScatterSeriesOption,
  XAxisComponentOption,
  YAxisComponentOption,
} from "echarts";
import type { NumericPresentation } from "@/engines/data/types";
import type {
  ChartConditionalRule,
  ChartConfig,
  ChartRefLine,
} from "@/engines/editor/types";
import { STYLE_SWATCHES } from "@/engines/editor/types";
import type { ResolvedTheme } from "@/engines/theme/types";
import {
  formatByPresentation,
  formatCompactByPresentation,
  formatIsoDate,
} from "@/lib/format";
import type { ChartSpec } from "./types";

/* ------------------------------------------------------------------ *
 * PHASE 5 — shared helpers (colour resolution, axis formatting,
 * annotations, typography)
 * ------------------------------------------------------------------ */

/** The per-kind axis dressing the house style kept before phase 5. */
export function chartAxisDefaults(kind: string): {
  gridlines: boolean;
  xLabels: boolean;
  yLabels: boolean;
} {
  switch (kind) {
    case "line":
    case "area":
    case "scatter":
      return { gridlines: true, xLabels: true, yLabels: true };
    case "hbar":
      return { gridlines: false, xLabels: false, yLabels: true };
    case "bar":
      return { gridlines: false, xLabels: true, yLabels: false };
    default:
      return { gridlines: false, xLabels: true, yLabels: true };
  }
}

/** Resolve a swatch id (or raw hex, or null) to a concrete colour. */
export function resolveSeriesColor(color: string | null | undefined, fallback: string): string {
  if (!color) return fallback;
  if (color.startsWith("#")) return color;
  const swatch = STYLE_SWATCHES.find((s) => s.id === color);
  return swatch?.value ?? fallback;
}

function cssVar(name: string, fallback: string): string {
  if (typeof document === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function toRgba(hexOrColor: string, alpha: number): string {
  const hex = hexOrColor.replace("#", "");
  if (hex.length === 6) {
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return hexOrColor;
}

/** "2025-03-03" → "Mar 3" · "2025-03" → "Mar 26"-style month labels */
function pointLabel(label: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(label)) return formatIsoDate(label);
  if (/^\d{4}-\d{2}$/.test(label)) {
    const d = new Date(`${label}-01T00:00:00`);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString("en", { month: "short", year: "2-digit" });
    }
  }
  if (/^\d{4}-Q\d$/.test(label)) return label;
  if (/^\d{4}$/.test(label)) return label;
  return label;
}

function shorten(label: string, max = 10): string {
  return label.length > max ? `${label.slice(0, max - 1)}…` : label;
}

interface TokenSet {
  border: string;
  muted: string;
  foreground: string;
  popover: string;
  green: string;
  gold: string;
  palette: string[];
  font: string;
  /** the editorial stack, when the caller carries one (themes) */
  displayFont?: string;
  gridline: string;
}

type Theme = "light" | "dark";

/**
 * Where the chart hangs: "chrome" resolves the app-theme tokens from CSS
 * variables; "paper" uses the fixed palettes calibrated for the canvas
 * papers (so a chart on the ink paper stays dark even in a light room).
 * `config` carries the chart's phase-5 presentation wardrobe. Phase 7
 * adds the cross-filter dress: `highlight` holds the values the reader
 * has cross-filtered on this chart's own field — the rest dim to a
 * whisper — and `clickHint` appends one line of instruction to every
 * tooltip, so the interaction explains itself where it happens.
 */
export interface ChartThemeOpts {
  surface?: "chrome" | "paper";
  /** paper surfaces: true when the paper reads dark */
  paperDark?: boolean;
  /** phase 5 — presentation config from the chart node's spec */
  config?: ChartConfig;
  /** phase 7 — cross-filtered values on the chart's own field */
  highlight?: string[];
  /** phase 7 — the tooltip's click affordance, e.g. "Click to filter the board" */
  clickHint?: string;
  /** phase 10 — the dashboard's resolved design system, when one is carried */
  theme?: ResolvedTheme | null;
}

function tokens(theme: Theme): TokenSet {
  const dark = theme === "dark";
  return {
    border: cssVar("--border", dark ? "#262b26" : "#e3dfd2"),
    muted: cssVar("--muted-foreground", dark ? "#9fa092" : "#6c6a5f"),
    foreground: cssVar("--foreground", dark ? "#e9e6db" : "#20241f"),
    popover: cssVar("--popover", dark ? "#151815" : "#fbfaf5"),
    green: cssVar("--chart-1", dark ? "#3d704f" : "#2e5b43"),
    gold: cssVar("--chart-2", dark ? "#c7a567" : "#a4863c"),
    palette: [
      cssVar("--chart-1", dark ? "#3d704f" : "#2e5b43"),
      cssVar("--chart-2", dark ? "#c7a567" : "#a4863c"),
      cssVar("--chart-3", dark ? "#8faa9b" : "#7c9689"),
      cssVar("--chart-4", dark ? "#c15a4b" : "#8f3a2d"),
      cssVar("--chart-5", dark ? "#8a8676" : "#5c5a4e"),
    ],
    font: `${cssVar("--font-sans-stack", "system-ui")}, ui-sans-serif, system-ui, sans-serif`,
    // Whisper-faint guides, calibrated per theme
    gridline: dark ? "rgba(233,230,219,0.10)" : "rgba(32,36,31,0.12)",
  };
}

/** Paper palettes — mirrors of the theme tokens, fixed per paper mode. */
function paperTokens(dark: boolean): TokenSet {
  return {
    border: dark ? "#2b2f2a" : "#e3dfd2",
    muted: dark ? "#9fa092" : "#6c6a5f",
    foreground: dark ? "#e9e6db" : "#20241f",
    popover: dark ? "#1c1f1b" : "#fffdf7",
    green: dark ? "#3d704f" : "#2e5b43",
    gold: dark ? "#c7a567" : "#a4863c",
    palette: [
      dark ? "#3d704f" : "#2e5b43",
      dark ? "#c7a567" : "#a4863c",
      dark ? "#8faa9b" : "#7c9689",
      dark ? "#c15a4b" : "#8f3a2d",
      dark ? "#8a8676" : "#5c5a4e",
    ],
    font: `${cssVar("--font-sans-stack", "system-ui")}, ui-sans-serif, system-ui, sans-serif`,
    gridline: dark ? "rgba(233,230,219,0.10)" : "rgba(32,36,31,0.12)",
  };
}

/** Phase 10 — a theme carries its own calibrated token set: the paper it prints on, the palette its series speak in, the type its axes are set in. */
function themeTokenSet(theme: ResolvedTheme): TokenSet {
  return {
    border: theme.cardBorder,
    muted: theme.sub,
    foreground: theme.ink,
    popover: theme.card,
    green: theme.palette[0] ?? "#2e5b43",
    gold: theme.palette[1] ?? "#a4863c",
    palette: theme.palette,
    font: theme.chartStack,
    displayFont: theme.displayStack,
    gridline: theme.gridline,
  };
}

function resolveTokens(theme: Theme, opts?: ChartThemeOpts): TokenSet {
  if (opts?.theme) return themeTokenSet(opts.theme);
  if (opts?.surface === "paper") return paperTokens(opts.paperDark === true);
  return tokens(theme);
}

const compact = (v: number) => (Math.abs(v) >= 10_000 ? formatCompact(v) : formatNumber(v));

function formatCompact(v: number): string {
  return v.toLocaleString("en", { notation: "compact", maximumFractionDigits: 1 });
}

function formatNumber(v: number): string {
  return v.toLocaleString("en", { maximumFractionDigits: 2 });
}

/** Presentation-aware compact formatter for axes and callouts. */
function byPresentation(
  v: number,
  presentation?: NumericPresentation,
  currencySymbol?: string,
): string {
  return formatCompactByPresentation(v, presentation, currencySymbol);
}

/* ------------------------------------------------------------------ *
 * PHASE 5 — the presentation wardrobe (typography, colour, axes,
 * annotations, legends, tooltips). Sparse by design: every helper reads
 * only the fields the user set and leaves the rest to the house.
 * ------------------------------------------------------------------ */

/** The chart's voice — the editorial serif when asked for, the house sans otherwise. A theme's own stacks take precedence. */
function fontOf(t: TokenSet, cfg: ChartConfig): string {
  if (cfg.fontFamily === "display") {
    if (t.displayFont) return t.displayFont;
    return `${cssVar("--font-display-stack", '"Iowan Old Style", Palatino, Georgia, serif')}, serif`;
  }
  return t.font;
}

/** Annotation size — quiet by default, tuned from the style panel. */
function labelSizeOf(cfg: ChartConfig): number {
  return cfg.labelFontSize ?? 9.5;
}

/** The currency glyph, borrowed from the public formatter (its unit numeral subtracted). */
function currencyGlyph(symbol?: string): string {
  return formatCompactByPresentation(1, "currency", symbol).replace(/1$/, "");
}

/**
 * The value-axis number formatter: fixed decimals, ledger compaction,
 * prefix and suffix — each applied only when asked for. With every
 * control unset it is the house `byPresentation` axis dressing.
 */
function axisNumberFormatter(
  cfg: ChartConfig,
  presentation?: NumericPresentation,
  currencySymbol?: string,
): (v: number) => string {
  const fixed = typeof cfg.axisDecimals === "number" ? cfg.axisDecimals : null;
  const compact = cfg.axisCompact !== false;
  const prefix = cfg.axisPrefix ?? "";
  const suffix = cfg.axisSuffix ?? "";
  if (fixed === null && cfg.axisCompact === undefined && prefix === "" && suffix === "") {
    return (v) => byPresentation(Number(v), presentation, currencySymbol);
  }
  return (v) => {
    const n = Number(v);
    let body: string;
    if (fixed !== null) {
      body = n.toLocaleString("en", {
        minimumFractionDigits: fixed,
        maximumFractionDigits: fixed,
      });
      if (presentation === "percent") body = `${body}%`;
      else if (presentation === "currency") body = `${currencyGlyph(currencySymbol)}${body}`;
    } else if (compact) {
      body = byPresentation(n, presentation, currencySymbol);
    } else {
      body = formatByPresentation(n, presentation, currencySymbol);
    }
    return `${prefix}${body}${suffix}`;
  };
}

/**
 * Colour of series i: an explicit swatch wins, a lone series keeps the
 * house colour of its kind (champagne for rankings), a split reads the
 * calibrated palette round-robin.
 */
function seriesColorOf(
  t: TokenSet,
  cfg: ChartConfig,
  i: number,
  single: boolean,
  house = t.green,
): string {
  return resolveSeriesColor(
    cfg.seriesColors?.[i] ?? null,
    single ? house : t.palette[i % t.palette.length],
  );
}

/** First conditional rule the value trips, resolved to a colour; null = none. */
function conditionalOf(value: number, rules?: ChartConditionalRule[]): string | null {
  if (!rules || rules.length === 0) return null;
  const rule = rules.find((r) =>
    r.direction === "above" ? value > r.threshold : value < r.threshold,
  );
  return rule ? resolveSeriesColor(rule.color, "") : null;
}

/**
 * Per-datum conditional colouring (single-series charts): values that
 * trip a rule carry their own colour, the rest stay bare so the series
 * keeps its house dressing.
 */
function conditionalData(
  values: (number | null)[],
  rules?: ChartConditionalRule[],
): (number | null | { value: number | null; itemStyle: { color: string } })[] {
  if (!rules || rules.length === 0) return values;
  return values.map((v) => {
    const color = typeof v === "number" ? conditionalOf(v, rules) : null;
    return color ? { value: v, itemStyle: { color } } : v;
  });
}

/** One dressed series — a spec entry, or the primary points in phase-4 silhouette. */
interface ChartFrame {
  name: string;
  values: (number | null)[];
  presentation?: NumericPresentation;
  currencySymbol?: string;
  axis: 0 | 1;
  sigma?: number[];
  count?: number[];
}

/**
 * The multi-series chassis: the spec's series list when present, else the
 * primary points dressed as one series — the phase-4 look.
 */
function framesOf(spec: ChartSpec): ChartFrame[] {
  const series = spec.series ?? [];
  if (series.length > 0) {
    return series.map(
      (s): ChartFrame => ({
        name: s.name,
        values: s.values,
        presentation: s.presentation,
        currencySymbol: s.currencySymbol,
        axis: s.axis === 1 ? 1 : 0,
        sigma: s.sigma,
        count: s.count,
      }),
    );
  }
  return [
    {
      name: spec.yLabel,
      values: spec.points.map((p) => p.value),
      presentation: spec.yPresentation,
      currencySymbol: spec.yCurrencySymbol,
      axis: 0,
    },
  ];
}

/** A quiet ruled annotation on one value axis. */
interface RefLineEntry {
  yAxis?: number;
  xAxis?: number;
  symbol: "none";
  lineStyle: { color: string; width: number; type: "solid" | "dashed"; opacity: number };
  label: {
    show: true;
    position: "insideEndTop";
    formatter: () => string;
    color: string;
    fontSize: number;
    fontFamily: string;
  };
}

/** One end of a regression segment. */
interface TrendPoint {
  coord: [number, number];
  symbol: "none";
  lineStyle?: { color: string; width: number; type: [number, number]; opacity: number };
  label?: { show: false };
}

/** A dashed regression segment ruled across the plot. */
type TrendPair = [TrendPoint, TrendPoint];

/** Anything a series may rule onto the plate. */
type MarkEntry = RefLineEntry | TrendPair;

/** A markLine payload — hairlines, never arrowheads. */
interface MarkLinePayload {
  symbol: "none";
  data: MarkEntry[];
}

/**
 * Reference lines for one value axis (left by index 0, right by 1; hbar
 * rules across its value axis with xAxis entries). Each is a hairline
 * with its label set in the annotation voice.
 */
function refLinesFor(
  cfg: ChartConfig,
  axisIndex: number,
  t: TokenSet,
  formatter: (v: number) => string,
  dim: "yAxis" | "xAxis" = "yAxis",
): MarkLinePayload {
  const lines: ChartRefLine[] = (cfg.referenceLines ?? []).filter(
    (line) => (line.axis === "right" ? 1 : 0) === axisIndex,
  );
  const data = lines.map((line): RefLineEntry => {
    const entry: RefLineEntry = {
      symbol: "none",
      lineStyle: {
        color: resolveSeriesColor(line.color, t.gold),
        width: 1,
        type: line.dashed === false ? "solid" : "dashed",
        opacity: 0.75,
      },
      label: {
        show: true,
        position: "insideEndTop",
        formatter: () =>
          line.label ? `${line.label} · ${formatter(line.value)}` : formatter(line.value),
        color: t.muted,
        fontSize: 8.5,
        fontFamily: t.font,
      },
    };
    if (dim === "xAxis") entry.xAxis = line.value;
    else entry.yAxis = line.value;
    return entry;
  });
  return { symbol: "none", data };
}

/** Least-squares fit over (x, y) pairs; null when it would degenerate. */
function leastSquares(pts: [number, number][]): { slope: number; intercept: number } | null {
  const n = pts.length;
  if (n < 3) return null;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (const [x, y] of pts) {
    sx += x;
    sy += y;
    sxx += x * x;
    sxy += x * y;
  }
  const denom = n * sxx - sx * sx;
  if (!Number.isFinite(denom) || denom === 0) return null;
  const slope = (n * sxy - sx * sy) / denom;
  const intercept = (sy - slope * sx) / n;
  if (!Number.isFinite(slope) || !Number.isFinite(intercept)) return null;
  return { slope, intercept };
}

/**
 * A dashed least-squares regression over the series values (index as x),
 * quiet at 0.7 opacity. Null below three points or when the fit
 * degenerates.
 */
function trendFor(values: (number | null)[], t: TokenSet, color: string): TrendPair | null {
  const pts: [number, number][] = [];
  values.forEach((v, i) => {
    if (typeof v === "number" && Number.isFinite(v)) pts.push([i, v]);
  });
  const fit = leastSquares(pts);
  if (!fit) return null;
  const last = values.length - 1;
  const at = (i: number) => fit.intercept + fit.slope * i;
  return [
    {
      coord: [0, at(0)],
      symbol: "none",
      lineStyle: { color, width: 1.4, type: [5, 5], opacity: 0.7 },
      label: { show: false },
    },
    { coord: [last, at(last)], symbol: "none" },
  ];
}

/** The markLine a series carries: reference hairlines and a regression, no arrowheads. */
function markLineOf(
  data: MarkEntry[],
  silent = false,
): { symbol: "none"; data: MarkEntry[]; silent?: boolean } | undefined {
  if (data.length === 0) return undefined;
  return { symbol: "none", data, ...(silent ? { silent: true } : {}) };
}

/**
 * The house legend: small circles, muted captions, centred above or
 * below the plate. `extra.data` pins the entries so silent dressing
 * (confidence bands) stays out of the caption row.
 */
function legendOf(
  t: TokenSet,
  cfg: ChartConfig,
  show: boolean,
  extra?: { data?: string[] },
): {
  show: boolean;
  icon: string;
  itemWidth: number;
  itemHeight: number;
  itemGap: number;
  textStyle: { color: string; fontSize: number; fontFamily: string };
  top?: number;
  bottom?: number;
  left: string;
  data?: string[];
} {
  const position = cfg.legendPosition ?? "bottom";
  return {
    show,
    icon: "circle",
    itemWidth: 6,
    itemHeight: 6,
    itemGap: 12,
    textStyle: { color: t.muted, fontSize: 9.5, fontFamily: fontOf(t, cfg) },
    ...(position === "top" ? { top: 0 } : { bottom: 0 }),
    left: "center",
    ...(extra?.data ? { data: extra.data } : {}),
  };
}

/** The tooltip's trigger per mode — the house unless the panel says otherwise. */
function tooltipModeOf(
  cfg: ChartConfig,
  house: "axis" | "item",
): { show: boolean; trigger: "axis" | "item" } {
  if (cfg.tooltipMode === "none") return { show: false, trigger: house };
  if (cfg.tooltipMode === "follow") return { show: true, trigger: "item" };
  if (cfg.tooltipMode === "crosshair") return { show: true, trigger: "axis" };
  return { show: true, trigger: house };
}

/** The tooltip rows the house formatter reads (ECharts' own params are broader). */
interface TooltipRowParams {
  name: string;
  seriesIndex?: number;
  seriesName?: string;
  value: number | string | (number | string | null)[];
  marker?: string;
}

/**
 * The multi-series tooltip: the category set as a caption, then one row
 * per series — its marker, its name, a middot, its figure in its own
 * presentation. Silent series (confidence dressing) stay off the card.
 */
function seriesTooltipFormatter(
  valueAt: (seriesIndex: number) => (v: number) => string,
  silent?: Set<number>,
  suffix = "",
): (params: unknown) => string {
  const hidden = silent ?? new Set<number>();
  return (params) => {
    const list = (Array.isArray(params) ? params : [params]) as TooltipRowParams[];
    const head = list.length > 0 && list[0].name ? `${list[0].name}<br/>` : "";
    const rows = list
      .filter((p) => !hidden.has(p.seriesIndex ?? -1))
      .map(
        (p) =>
          `${p.marker ?? ""} ${p.seriesName ?? ""} · ${valueAt(p.seriesIndex ?? 0)(Number(p.value))}`,
      )
      .join("<br/>");
    return `${head}${rows}${suffix}`;
  };
}

/* ------------------------------------------------------------------ *
 * PHASE 7 — cross-filter dress: the highlight set + the tooltip's hint
 * ------------------------------------------------------------------ */

/** The values cross-filtered on this chart's own field; null when quiet. */
function highlightSetOf(opts?: ChartThemeOpts): Set<string> | null {
  return opts?.highlight && opts.highlight.length > 0 ? new Set(opts.highlight) : null;
}

/** The tooltip's one-line click affordance, as ready-to-append HTML. */
function hintHtml(opts: ChartThemeOpts | undefined, t: TokenSet): string {
  if (!opts?.clickHint) return "";
  return `<br/><span style="color:${t.muted};opacity:0.9;font-size:9.5px">${opts.clickHint}</span>`;
}

/**
 * A single-series tooltip carrying the click hint — the shape the
 * valueFormatter could never take, so the hint can ride along.
 */
function itemTooltipFormatter(
  fmt: (v: unknown) => string,
  hint: string,
): (params: unknown) => string {
  return (params) => {
    const p = (Array.isArray(params) ? params[0] : params) as TooltipRowParams;
    const head = p.name ? `${p.name}<br/>` : "";
    return `${head}${p.marker ?? ""} ${p.seriesName ?? ""} · ${fmt(p.value)}${hint}`;
  };
}

/** A bar-like series' data with conditional colouring and the cross-filter dress: non-matching points dim to a whisper. */
function dressedBarData(
  spec: ChartSpec,
  values: (number | null)[],
  conditional: ChartConditionalRule[] | undefined,
  hl: Set<string> | null,
): (number | null | { value: number | null; itemStyle: { color?: string; opacity?: number } })[] {
  const base = conditionalData(values, conditional);
  if (!hl) return base;
  return base.map((entry, i) => {
    const label = spec.points[i]?.label;
    if (label === undefined || hl.has(label)) return entry;
    if (typeof entry === "object" && entry !== null) {
      return { value: entry.value, itemStyle: { ...entry.itemStyle, opacity: 0.22 } };
    }
    return { value: entry as number | null, itemStyle: { opacity: 0.22 } };
  });
}

/** A linear gradient the option system understands (no graphic imports). */
interface LinearGradientLike {
  type: "linear";
  x: number;
  y: number;
  x2: number;
  y2: number;
  colorStops: { offset: number; color: string }[];
}

/** The bar's breath of colour: the base fading to 55% at the far end. */
function barGradientOf(base: string, horizontal: boolean): LinearGradientLike {
  return {
    type: "linear",
    x: 0,
    y: 0,
    x2: horizontal ? 1 : 0,
    y2: horizontal ? 0 : 1,
    colorStops: [
      { offset: 0, color: base },
      { offset: 1, color: toRgba(base, 0.55) },
    ],
  };
}

/* ------------------------------------------------------------------ *
 * Shared tooltip chassis
 * ------------------------------------------------------------------ */

function tooltipChassis(t: TokenSet) {
  return {
    backgroundColor: t.popover,
    borderColor: t.border,
    borderWidth: 1,
    padding: [7, 10] as [number, number],
    textStyle: { color: t.foreground, fontSize: 11, fontFamily: t.font },
    // Phase 7: tooltips must never stand between the reader's click and
    // the chart beneath it — cross-filtering depends on the click landing.
    extraCssText: "border-radius: 8px; box-shadow: 0 8px 24px rgba(0,0,0,0.08); pointer-events: none;",
  };
}

export function buildBarOption(
  spec: ChartSpec,
  theme: Theme = "light",
  opts?: ChartThemeOpts,
): EChartsOption {
  const t = resolveTokens(theme, opts);
  const cfg = opts?.config ?? {};
  const hl = highlightSetOf(opts);
  const hint = hintHtml(opts, t);
  const frames = framesOf(spec);
  const multi = frames.length > 1;
  const single = !spec.colorField && frames.length <= 1;
  const horizontal = cfg.orientation === "horizontal";
  const kindDefaults = chartAxisDefaults("bar");
  const r = cfg.barRadius ?? 3;
  const labelPos = cfg.labelPosition ?? "outside";

  const labels = horizontal
    ? spec.points.map((p) => shorten(p.label, 20))
    : spec.points.map((p) => p.label);
  const longest = spec.points.reduce((a, p) => Math.max(a, p.label.length), 0);
  const rotate = !horizontal && (labels.length > 7 || longest > 11) ? 24 : 0;

  const primaryIdx = Math.max(0, frames.findIndex((f) => f.axis === 0));
  const primary = frames[primaryIdx];
  const valueFmt = axisNumberFormatter(cfg, primary.presentation, primary.currencySymbol);
  const y2Fmt = axisNumberFormatter(cfg, spec.y2Presentation, spec.y2CurrencySymbol);

  const yLabels = cfg.showYAxisLabels ?? kindDefaults.yLabels;
  const xLabels = cfg.showXAxisLabels ?? kindDefaults.xLabels;
  const gridlines = cfg.showGridlines ?? kindDefaults.gridlines;
  const dual = spec.dualAxis === true && !horizontal;

  const labelShow = spec.showLabels !== false && labels.length <= 6 && labelPos !== "none";
  const labelPositionValue =
    labelPos === "inside" ? (horizontal ? "insideRight" : "inside") : horizontal ? "right" : "top";
  const trend = cfg.showTrendLine
    ? trendFor(primary.values, t, single ? t.gold : seriesColorOf(t, cfg, primaryIdx, single))
    : null;
  const leftRefs = refLinesFor(cfg, 0, t, valueFmt);
  const rightRefs = refLinesFor(cfg, 1, t, y2Fmt);
  const rightIdx = dual ? frames.findIndex((f) => f.axis === 1) : -1;

  const valueAxis = {
    type: "value" as const,
    axisLabel: yLabels
      ? {
          show: true,
          color: t.muted,
          fontSize: 9.5,
          fontFamily: fontOf(t, cfg),
          formatter: valueFmt,
        }
      : { show: false },
    splitLine: gridlines
      ? { show: true, lineStyle: { color: t.gridline } }
      : { show: false },
  };
  const secondaryAxis = {
    type: "value" as const,
    position: "right" as const,
    axisLabel: yLabels
      ? {
          show: true,
          color: t.muted,
          fontSize: 9.5,
          fontFamily: fontOf(t, cfg),
          formatter: y2Fmt,
        }
      : { show: false },
    splitLine: { show: false },
  };
  const categoryAxis = {
    type: "category" as const,
    data: labels,
    axisLine: { lineStyle: { color: t.border } },
    axisTick: { show: false },
    axisLabel: {
      show: xLabels,
      color: t.muted,
      fontSize: 10,
      fontFamily: fontOf(t, cfg),
      interval: 0,
      rotate,
      hideOverlap: true,
      formatter: (v: string) => shorten(v, rotate > 0 ? 16 : 13),
    },
  };
  const categoryAxisH = {
    type: "category" as const,
    data: labels,
    axisLine: { lineStyle: { color: t.border } },
    axisTick: { show: false },
    axisLabel: {
      show: xLabels,
      color: t.muted,
      fontSize: 10,
      fontFamily: fontOf(t, cfg),
      interval: 0,
    },
  };

  const series: BarSeriesOption[] = frames.map((f, i): BarSeriesOption => {
    const color = seriesColorOf(t, cfg, i, single);
    const markData: MarkEntry[] = [];
    if (i === primaryIdx) markData.push(...leftRefs.data, ...(trend ? [trend] : []));
    if (i === rightIdx) markData.push(...rightRefs.data);
    const mark = markLineOf(markData);
    return {
      type: "bar",
      name: f.name,
      data: dressedBarData(spec, f.values, multi ? undefined : cfg.conditional, hl),
      itemStyle: {
        ...(cfg.barGradient ? { color: barGradientOf(color, horizontal) } : { color }),
        borderRadius: horizontal ? [0, r, r, 0] : [r, r, 0, 0],
      },
      emphasis: { itemStyle: { color: t.gold } },
      barMaxWidth: horizontal ? 14 : 26,
      ...(cfg.barGapPct !== undefined ? { barGap: `${cfg.barGapPct}%` } : {}),
      ...(cfg.barCategoryGapPct !== undefined
        ? { barCategoryGap: `${cfg.barCategoryGapPct}%` }
        : {}),
      ...(spec.stack && frames.length >= 2 ? { stack: "total" } : {}),
      ...(dual && f.axis === 1 ? { yAxisIndex: 1 } : {}),
      label: {
        show: labelShow,
        position: labelPositionValue,
        color: labelPos === "inside" ? "rgba(255,254,250,0.92)" : t.muted,
        fontSize: labelSizeOf(cfg),
        fontFamily: fontOf(t, cfg),
        formatter: ({ value }) =>
          byPresentation(Number(value), f.presentation, f.currencySymbol),
      },
      ...(mark ? { markLine: mark } : {}),
    };
  });

  const mode = tooltipModeOf(cfg, "axis");
  const tooltipFormatter = multi
    ? seriesTooltipFormatter(
        (idx) => (v: number) =>
          byPresentation(v, frames[idx]?.presentation, frames[idx]?.currencySymbol),
        undefined,
        hint,
      )
    : hint
      ? itemTooltipFormatter(
          (v: unknown) => byPresentation(Number(v), primary.presentation, primary.currencySymbol),
          hint,
        )
      : undefined;
  const tooltipValueFormatter = (v: unknown): string =>
    byPresentation(Number(v), primary.presentation, primary.currencySymbol);

  const legendPosition = cfg.legendPosition ?? "bottom";
  const legendVisible = multi && legendPosition !== "none";
  const gridTop = horizontal ? 6 : 24;
  const gridBottom = horizontal ? 6 : 8;

  return {
    grid: {
      left: 8,
      right: horizontal && labelShow && labelPos === "outside" ? 52 : 8,
      top: legendVisible && legendPosition === "top" ? Math.max(gridTop, 30) : gridTop,
      bottom: legendVisible && legendPosition === "bottom" ? Math.max(gridBottom, 30) : gridBottom,
      containLabel: true,
    },
    ...(legendVisible ? { legend: legendOf(t, cfg, true) } : {}),
    tooltip: {
      trigger: mode.trigger,
      axisPointer:
        mode.trigger === "axis"
          ? {
              type: "shadow",
              shadowStyle: { color: toRgba(t.foreground, 0.05) },
            }
          : undefined,
      ...tooltipChassis(t),
      ...(mode.show ? {} : { show: false }),
      formatter: tooltipFormatter,
      valueFormatter: tooltipFormatter ? undefined : tooltipValueFormatter,
    },
    xAxis: horizontal ? valueAxis : categoryAxis,
    yAxis: horizontal ? categoryAxisH : dual ? [valueAxis, secondaryAxis] : valueAxis,
    series,
    animationDuration: 550,
  };
}

export function buildLineOption(
  spec: ChartSpec,
  theme: Theme = "light",
  opts?: ChartThemeOpts,
): EChartsOption {
  return lineAreaOption("line", spec, theme, opts);
}

/** Filled trend: the line chart's skeleton beneath a breath of forest fill. */
export function buildAreaOption(
  spec: ChartSpec,
  theme: Theme = "light",
  opts?: ChartThemeOpts,
): EChartsOption {
  return lineAreaOption("area", spec, theme, opts);
}

/** A line series plus the dressing its tooltip needs. */
interface LineEntry {
  option: LineSeriesOption | ScatterSeriesOption;
  name: string;
  fmt: (v: number) => string;
  silent: boolean;
}

/** The shared skeleton of the trend charts — a line, or a line beneath a breath of fill. */
function lineAreaOption(
  kind: "line" | "area",
  spec: ChartSpec,
  theme: Theme,
  opts?: ChartThemeOpts,
): EChartsOption {
  const t = resolveTokens(theme, opts);
  const cfg = opts?.config ?? {};
  const hl = highlightSetOf(opts);
  const hint = hintHtml(opts, t);
  const frames = framesOf(spec);
  const multi = frames.length > 1;
  const single = !spec.colorField && frames.length <= 1;
  const kindDefaults = chartAxisDefaults("line");

  const labels = spec.points.map((p) => pointLabel(p.label));
  const primaryIdx = Math.max(0, frames.findIndex((f) => f.axis === 0));
  const primary = frames[primaryIdx];
  const valueFmt = axisNumberFormatter(cfg, primary.presentation, primary.currencySymbol);
  const y2Fmt = axisNumberFormatter(cfg, spec.y2Presentation, spec.y2CurrencySymbol);

  const yLabels = cfg.showYAxisLabels ?? kindDefaults.yLabels;
  const xLabels = cfg.showXAxisLabels ?? kindDefaults.xLabels;
  const gridlines = cfg.showGridlines ?? kindDefaults.gridlines;
  const dual = spec.dualAxis === true;

  const fill = cfg.areaOpacity ?? (kind === "area" ? 0.14 : 0.06);
  const labelShow = spec.showLabels === true && spec.points.length <= 20;
  const leftRefs = refLinesFor(cfg, 0, t, valueFmt);
  const rightRefs = refLinesFor(cfg, 1, t, y2Fmt);
  const rightIdx = dual ? frames.findIndex((f) => f.axis === 1) : -1;

  const entries: LineEntry[] = [];
  frames.forEach((f, i) => {
    const color = seriesColorOf(t, cfg, i, single);
    // Cross-filter dress: a split series the reader has not chosen dims to a whisper.
    const dimmed = hl !== null && spec.colorField !== undefined && !hl.has(f.name);
    const markData: MarkEntry[] = [];
    if (i === primaryIdx) markData.push(...leftRefs.data);
    if (i === rightIdx) markData.push(...rightRefs.data);
    if (cfg.showTrendLine) {
      const trend = trendFor(f.values, t, single ? t.gold : color);
      if (trend) markData.push(trend);
    }
    const mark = markLineOf(markData);
    entries.push({
      name: f.name,
      fmt: (v: number) => byPresentation(v, f.presentation, f.currencySymbol),
      silent: false,
      option: {
        type: "line",
        name: f.name,
        data: f.values,
        showSymbol: cfg.showMarkers === true,
        ...(cfg.showMarkers === true ? { symbolSize: cfg.markerSize ?? 5 } : {}),
        smooth: cfg.curved === false ? 0 : 0.2,
        lineStyle: {
          width: cfg.lineThickness ?? 1.6,
          color,
          ...(cfg.dashed ? { type: [5, 5] } : {}),
          ...(dimmed ? { opacity: 0.2 } : {}),
        },
        itemStyle: { color, ...(dimmed ? { opacity: 0.25 } : {}) },
        emphasis: { lineStyle: { color: t.gold, width: 2 } },
        ...(fill > 0 ? { areaStyle: { color: toRgba(color, dimmed ? fill * 0.25 : fill) } } : {}),
        ...(spec.stack && frames.length >= 2 ? { stack: "total" } : {}),
        ...(dual && f.axis === 1 ? { yAxisIndex: 1 } : {}),
        label: labelShow
          ? {
              show: true,
              position: "top",
              color: t.muted,
              fontSize: labelSizeOf(cfg),
              fontFamily: fontOf(t, cfg),
              formatter: ({ value }) =>
                byPresentation(Number(value), f.presentation, f.currencySymbol),
            }
          : undefined,
        ...(mark ? { markLine: mark } : {}),
      },
    });
  });

  // The ±95% champagne band around an averaging series — two silent
  // stacked lines: a transparent floor and the band riding on it.
  const sigma = primary.sigma;
  const count = primary.count;
  if (cfg.confidenceBand && sigma && count) {
    const lower: (number | null)[] = [];
    const band: (number | null)[] = [];
    primary.values.forEach((v, i) => {
      const sd = sigma[i];
      const n = count[i];
      let half: number | null = null;
      if (
        typeof v === "number" &&
        typeof sd === "number" &&
        Number.isFinite(sd) &&
        typeof n === "number" &&
        n > 0
      ) {
        half = (1.96 * sd) / Math.sqrt(n);
      }
      const mean = typeof v === "number" ? v : null;
      lower.push(mean !== null && half !== null ? mean - half : null);
      band.push(half === null ? null : 2 * half);
    });
    const bandColor = seriesColorOf(t, cfg, primaryIdx, single);
    const floor: LineSeriesOption = {
      type: "line",
      name: "",
      data: lower,
      stack: "__confidence",
      showSymbol: false,
      smooth: 0,
      silent: true,
      tooltip: { show: false },
      emphasis: { disabled: true },
      lineStyle: { color: toRgba(bandColor, 0), opacity: 0 },
      itemStyle: { color: toRgba(bandColor, 0) },
      areaStyle: { color: "rgba(0,0,0,0)" },
    };
    const breadth: LineSeriesOption = {
      type: "line",
      name: "",
      data: band,
      stack: "__confidence",
      showSymbol: false,
      smooth: 0,
      silent: true,
      tooltip: { show: false },
      emphasis: { disabled: true },
      lineStyle: { color: toRgba(bandColor, 0), opacity: 0 },
      itemStyle: { color: toRgba(bandColor, 0) },
      areaStyle: { color: toRgba(t.gold, 0.1) },
    };
    entries.splice(primaryIdx + 1, 0, {
      name: "",
      fmt: () => "",
      silent: true,
      option: floor,
    });
    entries.splice(primaryIdx + 2, 0, {
      name: "",
      fmt: () => "",
      silent: true,
      option: breadth,
    });
  }

  const valueAxis: YAxisComponentOption = {
    type: "value",
    axisLabel: {
      show: yLabels,
      color: t.muted,
      fontSize: 9.5,
      fontFamily: fontOf(t, cfg),
      formatter: valueFmt,
    },
    splitLine: gridlines
      ? { show: true, lineStyle: { color: t.gridline } }
      : { show: false },
  };
  const secondaryAxis: YAxisComponentOption = {
    type: "value",
    position: "right",
    axisLabel: {
      show: yLabels,
      color: t.muted,
      fontSize: 9.5,
      fontFamily: fontOf(t, cfg),
      formatter: y2Fmt,
    },
    splitLine: { show: false },
  };
  const xAxis: XAxisComponentOption = {
    type: "category",
    boundaryGap: false,
    data: labels,
    axisLine: { lineStyle: { color: t.border } },
    axisTick: { show: false },
    axisLabel: {
      show: xLabels,
      color: t.muted,
      fontSize: 10,
      fontFamily: fontOf(t, cfg),
      interval: labels.length > 20 ? "auto" : 0,
      hideOverlap: true,
      rotate: labels.length > 24 ? 30 : 0,
      formatter: (v: string) => shorten(v, 7),
    },
  };

  const mode = tooltipModeOf(cfg, "axis");

  /*
   * The click-catchers: a hairline stroke is all but impossible to hit at
   * reading zoom, so an interactive line rides invisible markers on its
   * own points — clicks land within a hand's width of a period, and the
   * drill answers. They stay off the tooltip card and the legend, and
   * never dress themselves.
   */
  if (hint && kind === "line") {
    const catcherSize = spec.points.length > 60 ? 8 : 13;
    frames.forEach((f) => {
      entries.push({
        name: "",
        fmt: () => "",
        silent: true,
        option: {
          type: "scatter",
          name: f.name,
          data: f.values.map((v, i) => [i, v]),
          symbol: "circle",
          symbolSize: catcherSize,
          itemStyle: { opacity: 0 },
          emphasis: { disabled: true },
          tooltip: { show: false },
          z: 3,
        },
      });
    });
  }

  const silentIdx = new Set(
    entries.map((e, i) => (e.silent ? i : -1)).filter((i) => i >= 0),
  );
  const tooltipFormatter =
    entries.length > 1
      ? seriesTooltipFormatter((idx) => entries[idx]?.fmt ?? valueFmt, silentIdx, hint)
      : hint
        ? itemTooltipFormatter((v: unknown) => byPresentation(Number(v), primary.presentation, primary.currencySymbol), hint)
        : undefined;
  const tooltipValueFormatter = (v: unknown): string =>
    byPresentation(Number(v), primary.presentation, primary.currencySymbol);

  const legendPosition = cfg.legendPosition ?? "bottom";
  const legendVisible = multi && legendPosition !== "none";
  const legendData = entries.some((e) => e.silent)
    ? entries.filter((e) => !e.silent).map((e) => e.name)
    : undefined;

  return {
    grid: {
      left: 8,
      right: 16,
      top: legendVisible && legendPosition === "top" ? 30 : 22,
      bottom: legendVisible && legendPosition === "bottom" ? 30 : 8,
      containLabel: true,
    },
    ...(legendVisible
      ? { legend: legendOf(t, cfg, true, legendData ? { data: legendData } : undefined) }
      : {}),
    tooltip: {
      trigger: mode.trigger,
      axisPointer:
        mode.trigger === "axis"
          ? { type: "line", lineStyle: { color: t.gold, width: 1, opacity: 0.6 } }
          : undefined,
      ...tooltipChassis(t),
      ...(mode.show ? {} : { show: false }),
      formatter: tooltipFormatter,
      valueFormatter: tooltipFormatter ? undefined : tooltipValueFormatter,
    },
    xAxis,
    yAxis: dual ? [valueAxis, secondaryAxis] : valueAxis,
    series: entries.map((e) => e.option),
    animationDuration: 700,
  };
}

export function buildDonutOption(
  spec: ChartSpec,
  theme: Theme = "light",
  opts?: ChartThemeOpts,
): EChartsOption {
  const t = resolveTokens(theme, opts);
  const cfg = opts?.config ?? {};
  const hl = highlightSetOf(opts);
  const hint = hintHtml(opts, t);
  const legendShow = (cfg.legendPosition ?? "bottom") !== "none" && spec.showLegend !== false;
  const labelPos = cfg.labelPosition;
  return {
    tooltip: {
      trigger: "item",
      ...tooltipChassis(t),
      formatter: (p) => {
        const { name, value, percent } = p as { name: string; value: number; percent: number };
        const body = byPresentation(Number(value), spec.yPresentation, spec.yCurrencySymbol);
        return `${name}: ${body} · ${Math.round(percent * 10) / 10}%${hint}`;
      },
    },
    legend: legendOf(t, cfg, legendShow),
    series: [
      {
        type: "pie",
        radius: ["62%", "86%"],
        center: ["50%", "44%"],
        data: spec.points.map((p, i) => ({
          name: p.label,
          value: p.value,
          itemStyle: {
            color: conditionalOf(p.value, cfg.conditional) ?? t.palette[i % t.palette.length],
            ...(hl !== null && !hl.has(p.label) ? { opacity: 0.22 } : {}),
          },
        })),
        label:
          labelPos === "outside"
            ? {
                show: true,
                position: "outside",
                formatter: (p) => {
                  const { name, percent } = p as { name: string; percent: number };
                  return `${name} ${Math.round(percent * 10) / 10}%`;
                },
                color: t.muted,
                fontSize: labelSizeOf(cfg),
                fontFamily: fontOf(t, cfg),
                overflow: "truncate",
              }
            : labelPos === "inside"
              ? {
                  show: true,
                  position: "inside",
                  formatter: (p) => {
                    const { percent } = p as { percent: number };
                    return `${Math.round(percent * 10) / 10}%`;
                  },
                  color: "#FFFEFA",
                  fontSize: labelSizeOf(cfg),
                  fontFamily: fontOf(t, cfg),
                }
              : { show: false },
        ...(labelPos === "outside"
          ? { labelLine: { show: true, length: 6, length2: 8, lineStyle: { color: t.border } } }
          : labelPos === "inside"
            ? { labelLine: { show: false } }
            : {}),
        emphasis: { scale: true, scaleSize: 3 },
      },
    ],
    animationDuration: 550,
  };
}

/** Full pie — the donut's proportions without the hole, legend by request. */
export function buildPieOption(
  spec: ChartSpec,
  theme: Theme = "light",
  opts?: ChartThemeOpts,
): EChartsOption {
  const t = resolveTokens(theme, opts);
  const cfg = opts?.config ?? {};
  const hl = highlightSetOf(opts);
  const hint = hintHtml(opts, t);
  const legendShow = (cfg.legendPosition ?? "bottom") !== "none" && spec.showLegend !== false;
  const labelPos = cfg.labelPosition;
  return {
    tooltip: {
      trigger: "item",
      ...tooltipChassis(t),
      formatter: (p) => {
        const { name, value, percent } = p as { name: string; value: number; percent: number };
        const body = byPresentation(Number(value), spec.yPresentation, spec.yCurrencySymbol);
        return `${name}: ${body} · ${Math.round(percent * 10) / 10}%${hint}`;
      },
    },
    legend: legendOf(t, cfg, legendShow),
    series: [
      {
        type: "pie",
        radius: "72%",
        center: ["50%", "44%"],
        data: spec.points.map((p, i) => ({
          name: p.label,
          value: p.value,
          itemStyle: {
            color: conditionalOf(p.value, cfg.conditional) ?? t.palette[i % t.palette.length],
            ...(hl !== null && !hl.has(p.label) ? { opacity: 0.22 } : {}),
          },
        })),
        label:
          labelPos === "outside"
            ? {
                show: true,
                position: "outside",
                formatter: (p) => {
                  const { name, percent } = p as { name: string; percent: number };
                  return `${name} ${Math.round(percent * 10) / 10}%`;
                },
                color: t.muted,
                fontSize: labelSizeOf(cfg),
                fontFamily: fontOf(t, cfg),
                overflow: "truncate",
              }
            : labelPos === "inside"
              ? {
                  show: true,
                  position: "inside",
                  formatter: (p) => {
                    const { percent } = p as { percent: number };
                    return `${Math.round(percent * 10) / 10}%`;
                  },
                  color: "#FFFEFA",
                  fontSize: labelSizeOf(cfg),
                  fontFamily: fontOf(t, cfg),
                }
              : { show: false },
        ...(labelPos === "outside"
          ? { labelLine: { show: true, length: 6, length2: 8, lineStyle: { color: t.border } } }
          : labelPos === "inside"
            ? { labelLine: { show: false } }
            : {}),
        emphasis: { scale: true, scaleSize: 3 },
      },
    ],
    animationDuration: 550,
  };
}

/**
 * Top-N ranking: horizontal champagne bars, the leader at the top,
 * values set in tabular numerals at the right of each bar.
 */
export function buildHBarOption(
  spec: ChartSpec,
  theme: Theme = "light",
  opts?: ChartThemeOpts,
): EChartsOption {
  const t = resolveTokens(theme, opts);
  const cfg = opts?.config ?? {};
  const hl = highlightSetOf(opts);
  const hint = hintHtml(opts, t);
  const frames = framesOf(spec);
  const multi = frames.length > 1;
  const single = !spec.colorField && frames.length <= 1;
  const kindDefaults = chartAxisDefaults("hbar");
  const r = cfg.barRadius ?? 3;
  const labelPos = cfg.labelPosition ?? "outside";

  const ranked = [...spec.points].reverse(); // largest ends up on top
  const labels = ranked.map((p) => shorten(p.label, 20));
  const rankedSpec = { ...spec, points: ranked };
  const rankedFrames = frames.map((f): ChartFrame => ({ ...f, values: [...f.values].reverse() }));
  const primary = rankedFrames[0];
  const valueFmt = axisNumberFormatter(cfg, primary.presentation, primary.currencySymbol);

  // The value axis rides x; its label flag is the panel's "value axis" switch.
  const valueLabels = cfg.showYAxisLabels ?? kindDefaults.xLabels;
  const categoryLabels = cfg.showXAxisLabels ?? kindDefaults.yLabels;
  const gridlines = cfg.showGridlines ?? kindDefaults.gridlines;

  const labelShow = spec.showLabels !== false && labelPos !== "none";
  const refs = refLinesFor(cfg, 0, t, valueFmt, "xAxis");

  const series: BarSeriesOption[] = rankedFrames.map((f, i): BarSeriesOption => {
    const color = seriesColorOf(t, cfg, i, single, t.gold);
    const mark = i === 0 ? markLineOf([...refs.data]) : undefined;
    return {
      type: "bar",
      name: f.name,
      data: dressedBarData(rankedSpec, f.values, multi ? undefined : cfg.conditional, hl),
      itemStyle: {
        ...(cfg.barGradient ? { color: barGradientOf(color, true) } : { color }),
        borderRadius: [0, r, r, 0],
      },
      emphasis: { itemStyle: { color: t.green } },
      barMaxWidth: 14,
      ...(cfg.barGapPct !== undefined ? { barGap: `${cfg.barGapPct}%` } : {}),
      ...(cfg.barCategoryGapPct !== undefined
        ? { barCategoryGap: `${cfg.barCategoryGapPct}%` }
        : {}),
      ...(multi && spec.stack ? { stack: "total" } : {}),
      label: {
        show: labelShow,
        position: labelPos === "inside" ? "insideRight" : "right",
        color: labelPos === "inside" ? "rgba(255,254,250,0.92)" : t.muted,
        fontSize: cfg.labelFontSize ?? 9,
        fontFamily: fontOf(t, cfg),
        formatter: ({ value }) =>
          byPresentation(Number(value), f.presentation, f.currencySymbol),
      },
      ...(mark ? { markLine: mark } : {}),
    };
  });

  const mode = tooltipModeOf(cfg, "item");
  const tooltipFormatter = multi
    ? seriesTooltipFormatter(
        (idx) => (v: number) =>
          byPresentation(v, rankedFrames[idx]?.presentation, rankedFrames[idx]?.currencySymbol),
        undefined,
        hint,
      )
    : hint
      ? itemTooltipFormatter((v: unknown) => byPresentation(Number(v), primary.presentation, primary.currencySymbol), hint)
      : undefined;
  const tooltipValueFormatter = (v: unknown): string =>
    byPresentation(Number(v), primary.presentation, primary.currencySymbol);

  const legendPosition = cfg.legendPosition ?? "bottom";
  const legendVisible = multi && legendPosition !== "none";

  return {
    grid: {
      left: 8,
      right: 52,
      top: legendVisible && legendPosition === "top" ? 30 : 6,
      bottom: legendVisible && legendPosition === "bottom" ? 30 : 6,
      containLabel: true,
    },
    ...(legendVisible ? { legend: legendOf(t, cfg, true) } : {}),
    tooltip: {
      trigger: mode.trigger,
      axisPointer:
        mode.trigger === "axis"
          ? {
              type: "shadow",
              shadowStyle: { color: toRgba(t.foreground, 0.05) },
            }
          : undefined,
      ...tooltipChassis(t),
      ...(mode.show ? {} : { show: false }),
      formatter: tooltipFormatter,
      valueFormatter: tooltipFormatter ? undefined : tooltipValueFormatter,
    },
    xAxis: {
      type: "value",
      axisLabel: valueLabels
        ? {
            show: true,
            color: t.muted,
            fontSize: 9.5,
            fontFamily: fontOf(t, cfg),
            formatter: valueFmt,
          }
        : { show: false },
      splitLine: gridlines
        ? { show: true, lineStyle: { color: t.gridline } }
        : { show: false },
      axisLine: { show: false },
      axisTick: { show: false },
    },
    yAxis: {
      type: "category",
      data: labels,
      axisLine: { lineStyle: { color: t.border } },
      axisTick: { show: false },
      axisLabel: {
        show: categoryLabels,
        color: t.muted,
        fontSize: 10,
        fontFamily: fontOf(t, cfg),
        interval: 0,
      },
    },
    series,
    animationDuration: 550,
  };
}

/** Correlation scatter: two value axes, translucent forest points. */
export function buildScatterOption(
  spec: ChartSpec,
  theme: Theme = "light",
  opts?: ChartThemeOpts,
): EChartsOption {
  const t = resolveTokens(theme, opts);
  const cfg = opts?.config ?? {};
  const xy = spec.xy ?? [];
  const sized = xy.some((p) => typeof p.size === "number" && Number.isFinite(p.size));
  const kindDefaults = chartAxisDefaults("scatter");
  const xLabels = cfg.showXAxisLabels ?? kindDefaults.xLabels;
  const yLabels = cfg.showYAxisLabels ?? kindDefaults.yLabels;
  const gridlines = cfg.showGridlines ?? kindDefaults.gridlines;
  const xFmt = axisNumberFormatter(cfg, spec.xPresentation, spec.xCurrencySymbol);
  const yFmt = axisNumberFormatter(cfg, spec.yPresentation, spec.yCurrencySymbol);
  const mode = tooltipModeOf(cfg, "item");

  // Annotations ruled onto the plate: y-axis reference hairlines and a
  // dashed champagne regression across the cloud.
  const markData: MarkEntry[] = [...refLinesFor(cfg, 0, t, yFmt).data];
  if (cfg.showTrendLine) {
    const pts = xy
      .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
      .map((p): [number, number] => [p.x, p.y]);
    const fit = leastSquares(pts);
    if (fit) {
      const xs = pts.map((p) => p[0]);
      const lo = Math.min(...xs);
      const hi = Math.max(...xs);
      const at = (x: number) => fit.intercept + fit.slope * x;
      markData.push([
        {
          coord: [lo, at(lo)],
          symbol: "none",
          lineStyle: { color: t.gold, width: 1.4, type: [5, 5], opacity: 0.7 },
          label: { show: false },
        },
        { coord: [hi, at(hi)], symbol: "none" },
      ]);
    }
  }
  const mark = markLineOf(markData, true);

  const series: ScatterSeriesOption[] = [
    {
      type: "scatter",
      name: `${spec.xLabel} · ${spec.yLabel}`,
      data: xy.map((p) =>
        sized ? [p.x, p.y, typeof p.size === "number" ? p.size : 4] : [p.x, p.y],
      ),
      symbolSize: sized
        ? (val: number[]) => {
            const s = Number(val[2]);
            return Math.min(18, Math.max(4, Number.isFinite(s) ? s : 4));
          }
        : 5,
      itemStyle: { color: toRgba(t.green, 0.5) },
      emphasis: { itemStyle: { color: t.gold } },
      ...(mark ? { markLine: mark } : {}),
    },
  ];

  return {
    grid: { left: 8, right: 14, top: 14, bottom: 8, containLabel: true },
    tooltip: {
      trigger: mode.trigger,
      axisPointer:
        mode.trigger === "axis"
          ? {
              type: "cross",
              label: { backgroundColor: t.popover, color: t.foreground, fontSize: 9.5 },
            }
          : undefined,
      ...tooltipChassis(t),
      ...(mode.show ? {} : { show: false }),
      formatter: (p) => {
        const { value } = (Array.isArray(p) ? p[0] : p) as { value: [number, number] };
        const x = byPresentation(Number(value[0]), spec.xPresentation, spec.xCurrencySymbol);
        const y = byPresentation(Number(value[1]), spec.yPresentation, spec.yCurrencySymbol);
        return `${spec.xLabel}: ${x}<br/>${spec.yLabel}: ${y}`;
      },
    },
    xAxis: {
      type: "value",
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        show: xLabels,
        color: t.muted,
        fontSize: 9.5,
        fontFamily: fontOf(t, cfg),
        formatter: xFmt,
      },
      splitLine: gridlines
        ? { show: true, lineStyle: { color: t.gridline } }
        : { show: false },
    },
    yAxis: {
      type: "value",
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        show: yLabels,
        color: t.muted,
        fontSize: 9.5,
        fontFamily: fontOf(t, cfg),
        formatter: yFmt,
      },
      splitLine: gridlines
        ? { show: true, lineStyle: { color: t.gridline } }
        : { show: false },
    },
    series,
    animationDuration: 480,
  };
}

/** Cartesian heatmap: a paper-to-forest ramp across the row × column matrix. */
export function buildHeatmapOption(
  spec: ChartSpec,
  theme: Theme = "light",
  opts?: ChartThemeOpts,
): EChartsOption {
  const t = resolveTokens(theme, opts);
  const cfg = opts?.config ?? {};
  const hint = hintHtml(opts, t);
  const matrix = spec.matrix ?? { rows: [], cols: [], values: [] };
  const cells: [number, number, number][] = [];
  matrix.values.forEach((row, r) => {
    row.forEach((v, c) => {
      if (Number.isFinite(v)) cells.push([c, r, v]);
    });
  });
  const finite = cells.map((cell) => cell[2]);
  const lo = finite.length ? Math.min(...finite) : 0;
  const hi = finite.length ? Math.max(...finite) : 0;
  return {
    grid: { left: 8, right: 8, top: 10, bottom: 34, containLabel: true },
    tooltip: {
      trigger: "item",
      ...tooltipChassis(t),
      formatter: (p) => {
        const { value } = p as { value: [number, number, number] };
        const row = matrix.rows[value[1]] ?? "";
        const col = matrix.cols[value[0]] ?? "";
        const body = byPresentation(Number(value[2]), spec.yPresentation, spec.yCurrencySymbol);
        return `${row} · ${col}: ${body}${hint}`;
      },
    },
    xAxis: {
      type: "category",
      data: matrix.cols,
      axisLine: { lineStyle: { color: t.border } },
      axisTick: { show: false },
      axisLabel: { color: t.muted, fontSize: labelSizeOf(cfg), fontFamily: fontOf(t, cfg) },
    },
    yAxis: {
      type: "category",
      data: matrix.rows,
      axisLine: { lineStyle: { color: t.border } },
      axisTick: { show: false },
      axisLabel: { color: t.muted, fontSize: labelSizeOf(cfg), fontFamily: fontOf(t, cfg) },
    },
    visualMap: {
      type: "continuous",
      min: lo,
      max: hi > lo ? hi : lo + 1,
      orient: "horizontal",
      left: "center",
      bottom: 0,
      itemWidth: 10,
      itemHeight: 70,
      calculable: false,
      text: ["", ""],
      inRange: { color: [toRgba(t.foreground, 0.06), t.green] },
    },
    series: [
      {
        type: "heatmap",
        data: cells,
      },
    ],
    animationDuration: 480,
  };
}

/** Treemap: composition as quiet rectangles, labels only where tiles breathe. */
export function buildTreemapOption(
  spec: ChartSpec,
  theme: Theme = "light",
  opts?: ChartThemeOpts,
): EChartsOption {
  const t = resolveTokens(theme, opts);
  const cfg = opts?.config ?? {};
  const hl = highlightSetOf(opts);
  const hint = hintHtml(opts, t);
  const total = spec.points.reduce((sum, p) => sum + p.value, 0);
  return {
    tooltip: {
      trigger: "item",
      ...tooltipChassis(t),
      formatter: (p) => {
        const { name, value } = p as { name: string; value: number };
        const body = byPresentation(Number(value), spec.yPresentation, spec.yCurrencySymbol);
        return `${name}: ${body}${hint}`;
      },
    },
    series: [
      {
        type: "treemap",
        breadcrumb: { show: false },
        nodeClick: false,
        label: {
          show: spec.points.length <= 12,
          color: t.muted,
          fontSize: cfg.labelFontSize ?? 10,
          fontFamily: fontOf(t, cfg),
          overflow: "truncate",
        },
        data: spec.points.map((p, i) => {
          const share = total > 0 ? p.value / total : 0;
          return {
            name: p.label,
            value: p.value,
            itemStyle: {
              color: conditionalOf(p.value, cfg.conditional) ?? t.palette[i % t.palette.length],
              borderRadius: 3,
              gapWidth: 2,
              ...(hl !== null && !hl.has(p.label) ? { opacity: 0.22 } : {}),
            },
            ...(share < 0.08 ? { label: { show: false } } : {}),
          };
        }),
      },
    ],
    animationDuration: 550,
  };
}

export function buildChartOption(
  spec: ChartSpec,
  theme: Theme = "light",
  opts?: ChartThemeOpts,
): EChartsOption {
  switch (spec.kind) {
    case "bar":
      return buildBarOption(spec, theme, opts);
    case "line":
      return buildLineOption(spec, theme, opts);
    case "area":
      return buildAreaOption(spec, theme, opts);
    case "pie":
      return buildPieOption(spec, theme, opts);
    case "heatmap":
      return buildHeatmapOption(spec, theme, opts);
    case "treemap":
      return buildTreemapOption(spec, theme, opts);
    case "hbar":
      return buildHBarOption(spec, theme, opts);
    case "scatter":
      return buildScatterOption(spec, theme, opts);
    case "donut":
    default:
      return buildDonutOption(spec, theme, opts);
  }
}
