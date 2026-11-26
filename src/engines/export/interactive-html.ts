/**
 * ATELIER — EXPORT ENGINE · INTERACTIVE HTML
 *
 * The board as ONE self-contained .html file: open it anywhere — a
 * colleague's laptop, a USB stick, an air-gapped machine — and the
 * dashboard is there, pages turnable, charts alive (hover, tooltip,
 * legend toggling), colours and type exactly as the board wears them.
 * No server, no build, no install: the file carries the computed data,
 * the design tokens, and a small runtime that re-composes the charts
 * through ECharts (loaded once from a public CDN; a quiet notice shows
 * if the file is opened fully offline).
 *
 * The numbers in the file are the numbers the board was showing at
 * export time — filters folded in, frozen honestly. Studio-only
 * instruments (live filter controls, drilling) are not part of a static
 * artifact; everything visual remains.
 */

import type { BoardPayload, NodePayload } from "./pure";
import type { ChartSpec } from "@/engines/viz/types";
import type { ElementStyle, CanvasNode, TextStyle } from "@/engines/editor/types";
import { STYLE_SWATCHES, DEFAULT_STYLE } from "@/engines/editor/types";
import { downloadBlob, safeExportName } from "./raster";
import { metricDisplay, metricSubline, textOf, textStyleOf } from "./pure";
import { formatByPresentation } from "@/lib/format";

/* ------------------------------------------------------------------ *
 * The portable payload
 * ------------------------------------------------------------------ */

interface ChartBlock {
  k: "chart";
  x: number; y: number; w: number; h: number;
  frame: FrameCss;
  title?: string;
  eyebrow: string;
  question?: string;
  chart: ChartSpec;
  /** presentation subset, pre-resolved (seriesColors already hex) */
  config: Record<string, unknown>;
}

interface MetricBlock {
  k: "metric";
  x: number; y: number; w: number; h: number;
  frame: FrameCss;
  label: string;
  value: string;
  sub: string | null;
  fontSize: number;
}

interface TableBlock {
  k: "table";
  x: number; y: number; w: number; h: number;
  frame: FrameCss;
  title?: string;
  eyebrow: string;
  columns: string[];
  aligns: ("left" | "right")[];
  rows: string[][];
}

interface TextBlock {
  k: "text";
  variant: "text" | "title" | "subtitle" | "insight";
  x: number; y: number; w: number; h: number;
  frame: FrameCss;
  heading?: string;
  lines?: string[];
  text?: string;
  style: TextStyle;
}

interface ImageBlock {
  k: "image";
  x: number; y: number; w: number; h: number;
  frame: FrameCss;
  src: string | null;
  alt: string;
  fit: "cover" | "contain" | "fill";
}

interface ShapeBlock {
  k: "shape" | "divider";
  x: number; y: number; w: number; h: number;
  shape?: "rect" | "ellipse" | "line";
  fill?: string | null;
  stroke?: string | null;
  strokeWidth?: number;
  thickness?: number;
  color?: string | null;
  gradient?: boolean;
}

type Block = ChartBlock | MetricBlock | TableBlock | TextBlock | ImageBlock | ShapeBlock;

interface FrameCss {
  background: string;
  borderColor: string | null;
  borderWidth: number;
  radius: number;
  shadow: string;
  padding: number;
  blur: number | null;
}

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

/** Resolve a swatch id (or raw colour) to a hex. */
function resolveSwatch(color: string | null | undefined, fallback: string): string {
  if (!color) return fallback;
  if (color.startsWith("#")) return color;
  const swatch = STYLE_SWATCHES.find((s) => s.id === color);
  return swatch?.value ?? fallback;
}

/** The frame of a block, resolved to plain CSS values for the runtime. */
function frameOf(node: CanvasNode, paper: BoardPayload["paper"], theme: { cardBlur?: number } | null): FrameCss {
  const s: ElementStyle = { ...DEFAULT_STYLE, ...node.style };
  const background =
    s.background === "none"
      ? "transparent"
      : s.background === "paper" || s.background === undefined
        ? paper.card
        : resolveSwatch(s.background, paper.card);
  const borderWidth = s.borderWidth ?? 1;
  const shadow =
    s.shadow === "lifted"
      ? paper.dark
        ? "0 2px 4px rgba(0,0,0,0.5), 0 28px 56px -24px rgba(0,0,0,0.8)"
        : "0 1px 2px rgba(32,36,31,0.08), 0 28px 56px -24px rgba(32,36,31,0.3)"
      : s.shadow === "subtle"
        ? paper.cardShadow
        : "none";
  return {
    background,
    borderColor: s.borderColor ? resolveSwatch(s.borderColor, paper.cardBorder) : paper.cardBorder,
    borderWidth: borderWidth > 0 ? borderWidth : 0,
    radius: s.radius ?? 6,
    shadow,
    padding: s.padding ?? 16,
    blur: theme?.cardBlur ?? null,
  };
}

/** Format a table cell exactly as the board prints it. */
function tableCell(value: number | string | null, presentation?: string, currency?: string): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "number") {
    return formatByPresentation(value, presentation as never, currency);
  }
  return String(value);
}

/* ------------------------------------------------------------------ *
 * Blocks from computed node payloads
 * ------------------------------------------------------------------ */

function chartBlock(p: NodePayload, paper: BoardPayload["paper"], theme: { cardBlur?: number } | null): Block | null {
  const { node, chart } = p;
  if (!chart) return null;
  const raw = (p.chartConfig ?? {}) as Record<string, unknown>;
  const config: Record<string, unknown> = { ...raw };
  // Resolve swatch-based series colours to hex before the trip.
  if (Array.isArray(raw.seriesColors)) {
    config.seriesColors = (raw.seriesColors as (string | null)[]).map((c) =>
      c ? resolveSwatch(c, "#2e5b43") : null,
    );
  }
  if (Array.isArray(raw.conditional)) {
    config.conditional = (raw.conditional as { direction: string; threshold: number; color: string }[]).map((r) => ({
      ...r,
      color: resolveSwatch(r.color, "#8f3a2d"),
    }));
  }
  return {
    k: "chart",
    x: node.x, y: node.y, w: node.width, h: node.height,
    frame: frameOf(node, paper, theme),
    title: node.title,
    eyebrow: CHART_EYEBROW[chart.kind] ?? "Chart",
    question: node.question,
    chart,
    config,
  };
}

function metricBlock(p: NodePayload, paper: BoardPayload["paper"], theme: { cardBlur?: number } | null): Block | null {
  const { node } = p;
  const spec = node.spec as { label: string; value: number; config?: { decimals?: number | null; prefix?: string; suffix?: string } };
  if (!spec) return null;
  return {
    k: "metric",
    x: node.x, y: node.y, w: node.width, h: node.height,
    frame: frameOf(node, paper, theme),
    label: spec.label,
    value: metricDisplay(p.metric, spec.value, spec.config),
    sub: metricSubline(p.metric),
    fontSize: Math.max(22, Math.min(46, node.width / 9)),
  };
}

function tableBlock(p: NodePayload, paper: BoardPayload["paper"], theme: { cardBlur?: number } | null): Block | null {
  const { node, table } = p;
  if (!table) return null;
  return {
    k: "table",
    x: node.x, y: node.y, w: node.width, h: node.height,
    frame: frameOf(node, paper, theme),
    title: node.title,
    eyebrow: "Ranking",
    columns: table.columns.map((c) => c.name),
    aligns: table.columns.map((c) => c.align ?? "left"),
    rows: table.rows.map((row) =>
      row.map((cell, i) => tableCell(cell, table.columns[i]?.presentation, table.columns[i]?.currencySymbol)),
    ),
  };
}

function textBlock(p: NodePayload, paper: BoardPayload["paper"], theme: { cardBlur?: number } | null): Block | null {
  const { node } = p;
  if (node.kind === "insight") {
    const spec = node.spec as { heading: string; lines: string[] };
    if (!spec) return null;
    return {
      k: "text",
      variant: "insight",
      x: node.x, y: node.y, w: node.width, h: node.height,
      frame: frameOf(node, paper, theme),
      heading: spec.heading,
      lines: spec.lines ?? [],
      style: textStyleOf(node),
    };
  }
  const text = textOf(node);
  return {
    k: "text",
    variant: node.kind === "title" ? "title" : node.kind === "subtitle" ? "subtitle" : "text",
    x: node.x, y: node.y, w: node.width, h: node.height,
    frame: frameOf(node, paper, theme),
    text,
    style: textStyleOf(node),
  };
}

function mediaBlock(p: NodePayload, paper: BoardPayload["paper"], theme: { cardBlur?: number } | null): Block | null {
  const { node } = p;
  if (node.kind === "image") {
    const spec = node.spec as { src: string | null; alt: string; fit: "cover" | "contain" | "fill" };
    if (!spec) return null;
    return {
      k: "image",
      x: node.x, y: node.y, w: node.width, h: node.height,
      frame: frameOf(node, paper, theme),
      src: spec.src,
      alt: spec.alt ?? "",
      fit: spec.fit ?? "cover",
    };
  }
  if (node.kind === "shape") {
    const spec = node.spec as { shape: "rect" | "ellipse" | "line"; fill: string | null; stroke: string | null; strokeWidth: number };
    if (!spec) return null;
    return {
      k: "shape",
      x: node.x, y: node.y, w: node.width, h: node.height,
      shape: spec.shape,
      fill: spec.fill ? resolveSwatch(spec.fill, "transparent") : null,
      stroke: spec.stroke ? resolveSwatch(spec.stroke, paper.cardBorder) : null,
      strokeWidth: spec.strokeWidth ?? 1,
    };
  }
  if (node.kind === "divider") {
    const spec = node.spec as { thickness: number; color: string | null; gradient: boolean };
    if (!spec) return null;
    return {
      k: "divider",
      x: node.x, y: node.y, w: node.width, h: node.height,
      thickness: spec.thickness ?? 1,
      color: spec.color ? resolveSwatch(spec.color, paper.rowRule) : null,
      gradient: spec.gradient ?? false,
    };
  }
  return null;
}

/* ------------------------------------------------------------------ *
 * The runtime — self-contained, embedded verbatim into the file
 * ------------------------------------------------------------------ */

/**
 * Everything below runs inside the exported file. It must reference
 * NOTHING outside itself — no imports, no outer-scope names — so its
 * source can be embedded verbatim (minifier-safe, because every free
 * identifier lives inside the function).
 */
function atelierRuntime(): void {
  /* eslint-disable */
  var FN_TAG = "__fn__";

  function revive(value: any): any {
    if (Array.isArray(value)) return value.map(revive);
    if (value && typeof value === "object") {
      if (typeof value[FN_TAG] === "string") {
        try {
          return new Function("return (" + value[FN_TAG] + ")")();
        } catch (e) {
          return function () {};
        }
      }
      var out: any = {};
      for (var key in value) out[key] = revive(value[key]);
      return out;
    }
    return value;
  }

  var payload = JSON.parse(document.getElementById("atelier-payload")!.textContent || "{}");

  /* ---- number presentation (mirrors the studio's ledger dressing) ---- */
  function compactNum(v: number): string {
    var a = Math.abs(v);
    if (a >= 10000) {
      return v.toLocaleString("en", { notation: "compact", maximumFractionDigits: 1 });
    }
    return v.toLocaleString("en", { maximumFractionDigits: 2 });
  }
  function byPres(v: number, pres?: string, cur?: string): string {
    if (pres === "percent") return compactNum(v) + "%";
    if (pres === "currency") return (cur || "$") + compactNum(v);
    return compactNum(v);
  }

  /* ---- the chart option composer (a faithful subset of the studio's) ---- */
  function seriesColorOf(cfg: any, tk: any, i: number, value?: number): string {
    var overrides: (string | null)[] = cfg.seriesColors || [];
    var base = overrides[i] || tk.palette[i % tk.palette.length];
    if (value !== undefined && Array.isArray(cfg.conditional)) {
      for (var r = 0; r < cfg.conditional.length; r++) {
        var rule = cfg.conditional[r];
        if (rule.direction === "above" && value > rule.threshold) return rule.color;
        if (rule.direction === "below" && value < rule.threshold) return rule.color;
      }
    }
    return base;
  }

  function buildOption(c: any, cfg: any, tk: any): any {
    var font = cfg.fontFamily === "display" ? tk.displayFont || tk.font : tk.font;
    var labelSize = cfg.labelFontSize || 9.5;
    var kind = c.kind;
    var categories: string[] = (c.points || []).map(function (p: any) { return p.label; });
    var gridColor = tk.gridline;

    var axisCommon = {
      axisLine: { lineStyle: { color: gridColor } },
      axisTick: { show: false },
      splitLine: { show: false, lineStyle: { color: gridColor } },
    };
    var catAxis = {
      type: "category",
      data: categories,
      axisLabel: {
        show: cfg.showXAxisLabels !== false,
        color: tk.sub,
        fontSize: labelSize,
        fontFamily: font,
        interval: 0,
        hideOverlap: true,
      },
      axisLine: { lineStyle: { color: gridColor } },
      axisTick: { show: false },
    };
    function valAxis(pres?: string, cur?: string, idx?: number): any {
      return {
        type: "value",
        axisLabel: {
          show: cfg.showYAxisLabels !== false,
          color: tk.sub,
          fontSize: labelSize,
          fontFamily: font,
          formatter: function (v: number) { return byPres(v, pres, cur); },
        },
        splitLine: {
          show: cfg.showGridlines !== false,
          lineStyle: { color: gridColor, type: "solid" as const, opacity: 0.9 },
        },
        ...(idx !== undefined ? { position: idx === 1 ? ("right" as const) : ("left" as const) } : {}),
      };
    }

    function tooltipOf(presOf: (s: any) => { p?: string; c?: string }): any {
      return {
        trigger: "item",
        confine: true,
        backgroundColor: tk.popover || "rgba(253,251,247,0.96)",
        borderColor: tk.border,
        textStyle: { color: tk.ink, fontFamily: font, fontSize: Math.max(10, labelSize + 1) },
        formatter: function (params: any) {
          var pres = presOf(params);
          var val = Array.isArray(params.value) ? params.value[params.value.length - 1] : params.value;
          var marker = params.marker || "";
          var name = params.name || "";
          var series = params.seriesName && params.seriesName !== name ? " · " + params.seriesName : "";
          return marker + name + series + "<br/><b>" + byPres(Number(val), pres.p, pres.c) + "</b>";
        },
      };
    }

    function legendOf(): any {
      if (cfg.legendPosition === "none" || c.showLegend === false) return undefined;
      return {
        show: (c.series && c.series.length > 1) || undefined,
        bottom: cfg.legendPosition !== "top",
        top: cfg.legendPosition === "top" ? 0 : undefined,
        textStyle: { color: tk.sub, fontFamily: font, fontSize: labelSize },
        itemWidth: 12,
        itemHeight: 8,
        icon: "circle",
      };
    }

    function labelStyle(pres: string | undefined, cur: string | undefined, color?: string): any {
      if (cfg.labelPosition === "none") return undefined;
      var inside = cfg.labelPosition === "inside";
      return {
        show: c.showLabels !== false,
        position: inside ? "inside" : "outside",
        color: inside ? "#fff" : (color || tk.sub),
        fontSize: labelSize,
        fontFamily: font,
        formatter: function (p: any) {
          return byPres(Number(p.value), pres, cur);
        },
      };
    }

    function markLines(): any[] | undefined {
      var lines = cfg.referenceLines || [];
      if (!lines.length) return undefined;
      return lines.map(function (l: any) {
        return {
          yAxis: l.value,
          silent: true,
          symbol: "none",
          lineStyle: {
            color: l.color || "#a4863c",
            type: l.dashed === false ? "solid" : "dashed",
            width: 1,
          },
          label: {
            show: true,
            formatter: l.label || String(l.value),
            position: "insideEndTop",
            color: tk.sub,
            fontSize: labelSize,
            fontFamily: font,
          },
        };
      });
    }

    var option: any = {
      animationDuration: 420,
      textStyle: { fontFamily: font },
    };

    if (kind === "pie" || kind === "donut") {
      var pres = { p: c.yPresentation, c: c.yCurrencySymbol };
      option.tooltip = tooltipOf(function () { return pres; });
      option.legend = legendOf();
      option.series = [
        {
          type: "pie",
          radius: kind === "donut" ? ["45%", "72%"] : "72%",
          center: ["50%", "52%"],
          avoidLabelOverlap: true,
          itemStyle: { borderWidth: 2, borderColor: "rgba(0,0,0,0)" },
          label: labelStyle(c.yPresentation, c.yCurrencySymbol) || { show: false },
          labelLine: { show: cfg.labelPosition !== "none" && c.showLabels !== false },
          data: (c.points || []).map(function (p: any, i: number) {
            return {
              name: p.label,
              value: p.value,
              itemStyle: { color: seriesColorOf(cfg, tk, i) },
            };
          }),
        },
      ];
      return option;
    }

    if (kind === "treemap") {
      option.tooltip = tooltipOf(function () { return { p: c.yPresentation, c: c.yCurrencySymbol }; });
      var total = (c.points || []).reduce(function (m: number, p: any) { return Math.max(m, Math.abs(p.value)); }, 1);
      option.series = [
        {
          type: "treemap",
          roam: false,
          nodeClick: "zoomToNode",
          breadcrumb: { show: false },
          itemStyle: { borderColor: tk.bg, borderWidth: 2, gapWidth: 2 },
          label: {
            show: true,
            color: "#fff",
            fontSize: labelSize,
            fontFamily: font,
            formatter: function (p: any) { return p.name + "\n" + byPres(Number(p.value), c.yPresentation, c.yCurrencySymbol); },
          },
          data: (c.points || []).map(function (p: any, i: number) {
            return {
              name: p.label,
              value: Math.abs(p.value),
              itemStyle: { color: seriesColorOf(cfg, tk, i) },
              label: { show: Math.abs(p.value) / total > 0.04 },
            };
          }),
        },
      ];
      return option;
    }

    if (kind === "scatter") {
      var pts = c.xy || [];
      var sizeField = c.sizeField;
      option.tooltip = {
        trigger: "item",
        confine: true,
        backgroundColor: tk.popover || "rgba(253,251,247,0.96)",
        borderColor: tk.border,
        textStyle: { color: tk.ink, fontFamily: font, fontSize: Math.max(10, labelSize + 1) },
        formatter: function (params: any) {
          var v = params.value || [];
          return (
            (c.xLabel || "x") + ": <b>" + byPres(Number(v[0]), c.xPresentation, c.xCurrencySymbol) + "</b><br/>" +
            (c.yLabel || "y") + ": <b>" + byPres(Number(v[1]), c.yPresentation, c.yCurrencySymbol) + "</b>" +
            (sizeField && v[2] !== undefined ? "<br/>" + sizeField + ": " + byPres(Number(v[2]), c.yPresentation, c.yCurrencySymbol) : "")
          );
        },
      };
      option.grid = { left: 46, right: 18, top: 14, bottom: 28 };
      option.xAxis = {
        type: "value",
        axisLabel: {
          color: tk.sub, fontSize: labelSize, fontFamily: font,
          formatter: function (v: number) { return byPres(v, c.xPresentation, c.xCurrencySymbol); },
        },
        splitLine: { show: cfg.showGridlines !== false, lineStyle: { color: gridColor } },
        axisLine: { show: false },
      };
      option.yAxis = valAxis(c.yPresentation, c.yCurrencySymbol);
      option.series = [
        {
          type: "scatter",
          symbolSize: function (data: number[]) {
            return sizeField && data[2] !== undefined ? Math.max(6, Math.min(22, Number(data[2]))) : 9;
          },
          itemStyle: { color: tk.palette[0], opacity: 0.72 },
          data: pts.map(function (p: any) { return [p.x, p.y, p.size]; }),
        },
      ];
      return option;
    }

    if (kind === "heatmap") {
      var m = c.matrix || { rows: [], cols: [], values: [] };
      var flat: number[] = [];
      for (var r0 = 0; r0 < m.values.length; r0++) {
        for (var c0 = 0; c0 < (m.values[r0] || []).length; c0++) {
          var cellv = m.values[r0][c0];
          if (!isNaN(cellv)) flat.push(cellv);
        }
      }
      var min = Math.min.apply(null, flat.length ? flat : [0]);
      var max = Math.max.apply(null, flat.length ? flat : [1]);
      option.tooltip = {
        trigger: "item",
        confine: true,
        backgroundColor: tk.popover || "rgba(253,251,247,0.96)",
        borderColor: tk.border,
        textStyle: { color: tk.ink, fontFamily: font, fontSize: Math.max(10, labelSize + 1) },
        formatter: function (params: any) {
          var v = params.value || [0, 0, 0];
          return (m.rows[v[1]] || "?") + " × " + (m.cols[v[0]] || "?") + "<br/><b>" + byPres(Number(v[2]), c.yPresentation, c.yCurrencySymbol) + "</b>";
        },
      };
      option.grid = { left: 92, right: 18, top: 14, bottom: 46 };
      option.xAxis = {
        type: "category",
        data: m.cols,
        splitArea: { show: true },
        axisLabel: { color: tk.sub, fontSize: labelSize, fontFamily: font, hideOverlap: true },
        axisLine: { lineStyle: { color: gridColor } },
      };
      option.yAxis = {
        type: "category",
        data: m.rows,
        splitArea: { show: true },
        axisLabel: { color: tk.sub, fontSize: labelSize, fontFamily: font, hideOverlap: true },
        axisLine: { lineStyle: { color: gridColor } },
      };
      option.visualMap = {
        min: min,
        max: max,
        calculable: false,
        orient: "horizontal",
        left: "center",
        bottom: 0,
        textStyle: { color: tk.sub, fontSize: labelSize - 1 },
        inRange: { color: [tk.palette[4] || "#5c5a4e", tk.palette[1] || "#a4863c", tk.palette[0] || "#2e5b43"] },
        formatter: function (v: number) { return byPres(v, c.yPresentation, c.yCurrencySymbol); },
      };
      var heat: number[][] = [];
      for (var r1 = 0; r1 < m.values.length; r1++) {
        for (var c1 = 0; c1 < (m.values[r1] || []).length; c1++) {
          var val1 = m.values[r1][c1];
          if (!isNaN(val1)) heat.push([c1, r1, val1]);
        }
      }
      option.series = [
        {
          type: "heatmap",
          data: heat,
          itemStyle: { borderColor: tk.bg, borderWidth: 1 },
        },
      ];
      return option;
    }

    /* ---- cartesian kinds: bar / line / area / hbar ---- */
    var horizontal = kind === "hbar" || cfg.orientation === "horizontal";
    var seriesList = c.series && c.series.length > 0
      ? c.series
      : [{ name: c.yLabel || "Value", values: (c.points || []).map(function (p: any) { return p.value; }) }];
    var hasCategories = categories.length > 0;

    option.grid = { left: horizontal ? 12 : 46, right: (c.dualAxis ? 46 : 14) + 4, top: 14, bottom: cfg.legendPosition === "top" ? 34 : 30, containLabel: true };

    option.tooltip = {
      trigger: "axis",
      axisPointer: { type: cfg.tooltipMode === "crosshair" ? "cross" : "line" },
      confine: true,
      backgroundColor: tk.popover || "rgba(253,251,247,0.96)",
      borderColor: tk.border,
      textStyle: { color: tk.ink, fontFamily: font, fontSize: Math.max(10, labelSize + 1) },
      formatter: function (params: any) {
        var rowsHtml = "";
        var list = Array.isArray(params) ? params : [params];
        for (var i = 0; i < list.length; i++) {
          var pr = list[i];
          var s = c.series && c.series.length > 0 ? c.series[pr.seriesIndex] : undefined;
          var pres = s ? s.presentation : c.yPresentation;
          var cur = s ? s.currencySymbol : c.yCurrencySymbol;
          rowsHtml += pr.marker + " " + pr.seriesName + ": <b>" + byPres(Number(pr.value), pres, cur) + "</b><br/>";
        }
        return (list[0] ? "<b>" + list[0].name + "</b><br/>" : "") + rowsHtml;
      },
    };
    option.legend = (function () {
      var l = legendOf();
      if (l && seriesList.length > 1) return l;
      return undefined;
    })();

    function categoryAxis(): any {
      var a = JSON.parse(JSON.stringify(catAxis));
      a.type = "category";
      a.data = categories;
      if (horizontal) {
        a.axisLabel = { show: cfg.showYAxisLabels !== false, color: tk.sub, fontSize: labelSize, fontFamily: font, hideOverlap: true };
      }
      return a;
    }

    if (hasCategories) {
      if (horizontal) {
        option.xAxis = valAxis(c.yPresentation, c.yCurrencySymbol);
        option.yAxis = categoryAxis();
        option.yAxis.inverse = true;
        option.xAxis.splitLine = { show: cfg.showGridlines !== false, lineStyle: { color: gridColor } };
        option.yAxis.splitLine = { show: false };
      } else {
        option.xAxis = categoryAxis();
        option.yAxis = valAxis(c.yPresentation, c.yCurrencySymbol);
        if (c.dualAxis && seriesList.length > 1) {
          option.yAxis = [option.yAxis, valAxis(c.y2Presentation, c.y2CurrencySymbol, 1)];
        }
      }
    } else {
      option.xAxis = { type: "value", axisLabel: { color: tk.sub, fontSize: labelSize, fontFamily: font } };
      option.yAxis = valAxis(c.yPresentation, c.yCurrencySymbol);
    }

    var barRadius = cfg.barRadius ?? 3;
    var seriesOut: any[] = [];
    seriesList.forEach(function (s: any, i: number) {
      var pres = s.presentation || c.yPresentation;
      var cur = s.currencySymbol || c.yCurrencySymbol;
      var color = seriesColorOf(cfg, tk, i);
      var data = (s.values || []).map(function (v: any, j: number) {
        return v === null || v === undefined
          ? (kind === "bar" || kind === "hbar" ? "-" : null)
          : v;
      });
      if (kind === "bar" || kind === "hbar") {
        var bar: any = {
          name: s.name,
          type: "bar",
          data: (s.values || []).map(function (v: any, j: number) {
            var value = v === null || v === undefined ? 0 : v;
            return { value: value, itemStyle: { color: seriesColorOf(cfg, tk, i, value) } };
          }),
          itemStyle: {
            borderRadius: horizontal ? [0, barRadius, barRadius, 0] : [barRadius, barRadius, 0, 0],
          },
          barGap: (cfg.barGapPct ?? 30) + "%",
          barCategoryGap: (cfg.barCategoryGapPct ?? 20) + "%",
          label: labelStyle(pres, cur),
        };
        if (c.stack) bar.stack = "total";
        if (cfg.barGradient) {
          bar.itemStyle.color = {
            type: "linear", x: 0, y: 0, x2: 0, y2: 1,
            colorStops: [
              { offset: 0, color: color, opacity: 0.95 },
              { offset: 1, color: color, opacity: 0.62 },
            ],
          };
        }
        if (c.dualAxis && i === 1) bar.yAxisIndex = 1;
        var mls = markLines();
        if (mls && i === 0) bar.markLine = { silent: true, symbol: "none", data: mls };
        seriesOut.push(bar);
      } else if (kind === "line" || kind === "area") {
        var line: any = {
          name: s.name,
          type: kind === "area" ? "line" : "line",
          smooth: cfg.curved !== false,
          lineStyle: { width: cfg.lineThickness ?? 1.6, color: color, type: cfg.dashed ? "dashed" : "solid" },
          itemStyle: { color: color },
          symbol: cfg.showMarkers ? "circle" : "none",
          symbolSize: cfg.markerSize ?? 5,
          data: data,
          connectNulls: true,
        };
        if (kind === "area") {
          line.areaStyle = { color: color, opacity: cfg.areaOpacity == null ? 0.18 : cfg.areaOpacity };
        }
        if (c.stack && kind === "area") line.stack = "total";
        if (c.dualAxis && i === 1) line.yAxisIndex = 1;
        var mls2 = markLines();
        if (mls2 && i === 0) line.markLine = { silent: true, symbol: "none", data: mls2 };
        seriesOut.push(line);
      }
    });

    option.series = seriesOut;
    return option;
  }

  /* ---- the stage ---- */
  var colors = payload.colors;
  var root = document.documentElement;
  root.style.setProperty("--bg", colors.bg);
  root.style.setProperty("--ink", colors.ink);
  root.style.setProperty("--sub", colors.sub);
  root.style.setProperty("--card", colors.card);
  root.style.setProperty("--card-border", colors.cardBorder);
  root.style.setProperty("--row-rule", colors.rowRule);
  root.style.setProperty("--gold", colors.goldText);
  root.style.setProperty("--gold-rule", colors.goldRule);
  root.style.setProperty("--display", payload.fonts.display);
  root.style.setProperty("--sans", payload.fonts.body);
  document.title = payload.title;

  var header = document.getElementById("chrome")!;
  var titleEl = document.querySelector("#chrome .doc-title") as HTMLElement;
  titleEl.textContent = payload.title;
  var subEl = document.querySelector("#chrome .doc-sub") as HTMLElement;
  if (payload.subtitle) {
    subEl.textContent = payload.subtitle;
  } else {
    subEl.style.display = "none";
  }

  var viewport = document.getElementById("viewport")!;
  var fitter = document.getElementById("fitter")!;
  var pagesEl = document.getElementById("pages")!;
  var tabsEl = document.getElementById("tabs")!;
  var dotsEl = document.getElementById("dots")!;
  var counterEl = document.getElementById("counter")!;
  var prevBtn = document.getElementById("prev")!;
  var nextBtn = document.getElementById("next")!;
  var printBtn = document.getElementById("print")!;

  var current = 0;
  var chartHosts: { el: HTMLElement; chart: any; cfg: any; instance: any }[] = [];

  function applyFrame(el: HTMLElement, frame: any): void {
    el.style.background = frame.background;
    el.style.border = frame.borderWidth > 0
      ? frame.borderWidth + "px solid " + frame.borderColor
      : "none";
    el.style.borderRadius = (frame.radius || 0) + "px";
    el.style.boxShadow = frame.shadow !== "none" ? frame.shadow : "none";
    if (frame.blur) {
      el.style.backdropFilter = "blur(" + frame.blur + "px)";
      Object.assign(el.style, { webkitBackdropFilter: "blur(" + frame.blur + "px)" });
    }
  }

  function buildBlock(block: any, page: HTMLElement): void {
    var el = document.createElement("div");
    el.className = "block";
    el.style.left = block.x + "px";
    el.style.top = block.y + "px";
    el.style.width = block.w + "px";
    el.style.height = block.h + "px";
    applyFrame(el, block.frame);
    page.appendChild(el);

    if (block.k === "chart") {
      var head = document.createElement("div");
      head.className = "block-head";
      var eb = document.createElement("span");
      eb.className = "eyebrow";
      eb.textContent = block.eyebrow;
      head.appendChild(eb);
      if (block.title) {
        var h = document.createElement("h4");
        h.textContent = block.title;
        head.appendChild(h);
      }
      el.appendChild(head);
      var host = document.createElement("div");
      host.className = "chart-host";
      el.appendChild(host);
      chartHosts.push({ el: host, chart: block.chart, cfg: block.config, instance: null });
      return;
    }

    if (block.k === "metric") {
      el.classList.add("kpi");
      el.style.padding = (block.frame.padding != null ? block.frame.padding : 16) + "px";
      var wrap = document.createElement("div");
      wrap.className = "kpi-body";
      var label = document.createElement("p");
      label.className = "kpi-label";
      label.textContent = block.label;
      var value = document.createElement("p");
      value.className = "kpi-value";
      value.textContent = block.value;
      value.style.fontSize = block.fontSize + "px";
      wrap.appendChild(label);
      wrap.appendChild(value);
      if (block.sub) {
        var sub = document.createElement("p");
        sub.className = "kpi-sub";
        sub.textContent = block.sub;
        wrap.appendChild(sub);
      }
      el.appendChild(wrap);
      return;
    }

    if (block.k === "table") {
      var thead = document.createElement("div");
      thead.className = "block-head";
      var eb2 = document.createElement("span");
      eb2.className = "eyebrow";
      eb2.textContent = block.eyebrow;
      thead.appendChild(eb2);
      if (block.title) {
        var h2 = document.createElement("h4");
        h2.textContent = block.title;
        thead.appendChild(h2);
      }
      el.appendChild(thead);
      var scroll = document.createElement("div");
      scroll.className = "table-scroll";
      var table = document.createElement("table");
      var trh = document.createElement("tr");
      block.columns.forEach(function (name: string, i: number) {
        var th = document.createElement("th");
        th.textContent = name;
        th.style.textAlign = block.aligns[i] === "right" ? "right" : "left";
        trh.appendChild(th);
      });
      table.appendChild(trh);
      block.rows.forEach(function (row: string[]) {
        var tr = document.createElement("tr");
        row.forEach(function (cell: string, i: number) {
          var td = document.createElement("td");
          td.textContent = cell;
          td.style.textAlign = block.aligns[i] === "right" ? "right" : "left";
          tr.appendChild(td);
        });
        table.appendChild(tr);
      });
      scroll.appendChild(table);
      el.appendChild(scroll);
      return;
    }

    if (block.k === "text") {
      var st = block.style || {};
      var base = document.createElement("div");
      base.className = "text-body";
      var font = st.fontFamily === "display" ? "var(--display)" : st.fontFamily === "mono" ? "ui-monospace, monospace" : "var(--sans)";
      base.style.fontFamily = font;
      if (st.fontSize) base.style.fontSize = st.fontSize + "px";
      if (st.fontWeight) base.style.fontWeight = String(st.fontWeight);
      base.style.textAlign = st.align || "left";
      if (st.color) base.style.color = st.color;
      if (st.italic) base.style.fontStyle = "italic";
      if (st.letterSpacing) base.style.letterSpacing = st.letterSpacing + "px";
      if (st.uppercase) base.style.textTransform = "uppercase";
      if (block.variant === "insight") {
        el.classList.add("insight");
        if (block.heading) {
          var ih = document.createElement("p");
          ih.className = "insight-heading";
          ih.textContent = block.heading;
          el.appendChild(ih);
        }
        var ul = document.createElement("ul");
        (block.lines || []).forEach(function (line: string) {
          var li = document.createElement("li");
          li.textContent = line;
          ul.appendChild(li);
        });
        el.appendChild(ul);
        return;
      }
      if (block.variant === "title") {
        base.classList.add("as-title");
        base.style.fontSize = (st.fontSize || 30) + "px";
        base.style.fontWeight = String(st.fontWeight || 640);
      } else if (block.variant === "subtitle") {
        base.classList.add("as-subtitle");
        base.style.fontSize = (st.fontSize || 14.5) + "px";
        if (!st.color) base.style.color = "var(--sub)";
      }
      base.textContent = block.text || "";
      el.appendChild(base);
      el.style.padding = (block.frame.padding || 0) + "px";
      return;
    }

    if (block.k === "image") {
      if (block.src) {
        var img = document.createElement("img");
        img.src = block.src;
        img.alt = block.alt || "";
        img.style.width = "100%";
        img.style.height = "100%";
        img.style.objectFit = block.fit === "contain" ? "contain" : block.fit === "fill" ? "fill" : "cover";
        el.appendChild(img);
      }
      return;
    }

    if (block.k === "shape") {
      if (block.shape === "ellipse") el.style.borderRadius = "50%";
      if (block.fill) el.style.background = block.fill;
      if (block.stroke) {
        el.style.border = (block.strokeWidth || 1) + "px solid " + block.stroke;
      } else {
        el.style.border = "none";
      }
      if (block.shape === "line") {
        el.style.height = (block.strokeWidth || 1) + "px";
        el.style.background = block.stroke || block.fill || "var(--row-rule)";
      }
      return;
    }

    if (block.k === "divider") {
      var line = document.createElement("div");
      line.style.height = (block.thickness || 1) + "px";
      line.style.background = block.gradient
        ? "linear-gradient(90deg, transparent, var(--gold-rule), transparent)"
        : (block.color || "var(--row-rule)");
      line.style.width = "100%";
      el.style.background = "transparent";
      el.style.border = "none";
      el.style.boxShadow = "none";
      el.style.display = "flex";
      el.style.alignItems = "center";
      el.appendChild(line);
      return;
    }
  }

  var pages: HTMLElement[] = [];
  payload.pages.forEach(function (pg: any, pi: number) {
    var page = document.createElement("section");
    page.className = "page" + (pi === 0 ? " current" : "");
    if (colors.bgGradient) {
      page.style.backgroundImage = colors.bgGradient;
    }
    pagesEl.appendChild(page);
    pages.push(page);
    (pg.blocks || []).forEach(function (block: any) {
      buildBlock(block, page);
    });

    var tab = document.createElement("button");
    tab.type = "button";
    tab.className = "tab";
    tab.textContent = pg.name;
    tab.addEventListener("click", function () { showPage(pi); });
    tabsEl.appendChild(tab);

    var dot = document.createElement("span");
    dot.className = "dot";
    dot.addEventListener("click", function () { showPage(pi); });
    dotsEl.appendChild(dot);
  });

  function mountCharts(pi: number): void {
    if (typeof (window as any).echarts === "undefined") {
      if ((window as any).__echartsFailed || !(window as any).echarts) {
        var hosts = pages[pi].querySelectorAll(".chart-host");
        hosts.forEach(function (host: any) {
          if (!host.dataset.notified) {
            host.className = "chart-host chart-offline";
            host.textContent =
              "This chart needs the ECharts library, which loads once from a public CDN when the file is opened online.";
            host.dataset.notified = "1";
          }
        });
      }
      return;
    }
    var echarts = (window as any).echarts;
    chartHosts.forEach(function (entry) {
      if (entry.el.closest(".page") !== pages[pi]) return;
      if (entry.instance) return;
      entry.instance = echarts.init(entry.el);
      var option = buildOption(entry.chart, entry.cfg, payload.chartTokens);
      entry.instance.setOption(option);
    });
  }

  function showPage(pi: number): void {
    current = Math.max(0, Math.min(payload.pages.length - 1, pi));
    pages.forEach(function (page, i) {
      page.classList.toggle("current", i === current);
    });
    Array.prototype.forEach.call(tabsEl.children, function (tab: any, i: number) {
      tab.classList.toggle("active", i === current);
    });
    Array.prototype.forEach.call(dotsEl.children, function (dot: any, i: number) {
      dot.classList.toggle("on", i === current);
    });
    counterEl.textContent = current + 1 + " / " + payload.pages.length;
    mountCharts(current);
  }

  function fit(): void {
    fitter.style.width = payload.width + "px";
    fitter.style.height = payload.height + "px";
    var vw = viewport.clientWidth - 48;
    var vh = viewport.clientHeight - 48;
    var scale = Math.min(vw / payload.width, vh / payload.height, 1);
    fitter.style.transform = "scale(" + scale + ")";
  }

  prevBtn.addEventListener("click", function () { showPage(current - 1); });
  nextBtn.addEventListener("click", function () { showPage(current + 1); });
  printBtn.addEventListener("click", function () { window.print(); });
  document.addEventListener("keydown", function (e: KeyboardEvent) {
    if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") { e.preventDefault(); showPage(current + 1); }
    if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); showPage(current - 1); }
    if (e.key === "Home") showPage(0);
    if (e.key === "End") showPage(payload.pages.length - 1);
  });
  window.addEventListener("resize", function () {
    fit();
    chartHosts.forEach(function (entry) { if (entry.instance) entry.instance.resize(); });
  });

  fit();
  showPage(0);
}
/* eslint-enable */

/* ------------------------------------------------------------------ *
 * Assembly — the file itself
 * ------------------------------------------------------------------ */

const ECHARTS_CDN = "https://cdn.jsdelivr.net/npm/echarts@6.1.0/dist/echarts.min.js";

function escapeJsonForScript(json: string): string {
  return json.replace(/<\/script/gi, "<\\/script");
}

export interface InteractiveHtmlOptions {
  payload: BoardPayload;
  fileName: string;
}

/** Build and download the interactive HTML dashboard. */
export function exportInteractiveHtml(opts: InteractiveHtmlOptions): void {
  const { payload } = opts;
  const theme = payload.paper.theme ?? null;
  const paper = payload.paper;

  const colors = {
    bg: paper.bg,
    bgGradient: theme?.bgGradient ?? null,
    ink: paper.ink,
    sub: paper.sub,
    card: paper.card,
    cardBorder: paper.cardBorder,
    cardShadow: paper.cardShadow,
    rowRule: paper.rowRule,
    goldText: paper.goldText,
    goldRule: paper.goldRule,
    positive: theme?.positive ?? "#2e5b43",
    negative: theme?.negative ?? "#8f3a2d",
  };
  const fonts = {
    display:
      theme?.displayStack ??
      '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif',
    body:
      theme?.bodyStack ??
      'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  };
  const chartTokens = {
    palette: theme?.palette ?? (paper.dark
      ? ["#3d704f", "#c7a567", "#8faa9b", "#c15a4b", "#8a8676"]
      : ["#2e5b43", "#a4863c", "#7c9689", "#8f3a2d", "#5c5a4e"]),
    ink: paper.ink,
    sub: paper.sub,
    gridline: theme?.gridline ?? (paper.dark ? "rgba(233,230,219,0.10)" : "rgba(32,36,31,0.12)"),
    popover: paper.card,
    border: paper.cardBorder,
    bg: paper.bg,
    font: theme?.chartStack ?? fonts.body,
    displayFont: theme?.displayStack ?? fonts.display,
  };

  const blocks = payload.pages.map((page) => ({
    name: page.name,
    blocks: page.nodes
      .map((p) => {
        switch (p.node.kind) {
          case "chart":
            return chartBlock(p, paper, theme);
          case "metric":
            return metricBlock(p, paper, theme);
          case "table":
            return tableBlock(p, paper, theme);
          case "filter":
            return null; // studio instruments are not part of a static artifact
          case "title":
          case "subtitle":
          case "text":
          case "insight":
            return textBlock(p, paper, theme);
          case "image":
          case "shape":
          case "divider":
            return mediaBlock(p, paper, theme);
          default:
            return null;
        }
      })
      .filter((b): b is Block => b !== null),
  }));

  const doc = {
    title: payload.doc.title,
    subtitle: payload.doc.subtitle,
    exportedAt: new Date().toISOString(),
    width: payload.canvas.width,
    height: payload.canvas.height,
    colors,
    fonts,
    chartTokens,
    pages: blocks,
  };

  const json = escapeJsonForScript(JSON.stringify(doc));
  const runtime = atelierRuntime.toString();

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(doc.title)}</title>
<style>
:root{--bg:#f7f5ef;--ink:#20241f;--sub:#6c6a5f;--card:#fffefa;--card-border:rgba(32,36,31,.1);--row-rule:rgba(32,36,31,.08);--gold:#8a6d2f;--gold-rule:#a4863c}
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--sans);display:flex;flex-direction:column}
#chrome{flex:0 0 auto;display:flex;align-items:center;gap:16px;padding:14px 22px;border-bottom:1px solid var(--card-border);background:var(--bg);z-index:2}
#chrome .brand{font-family:var(--display);font-size:13px;letter-spacing:.3em;text-transform:uppercase;color:var(--gold);white-space:nowrap}
#chrome .doc-title{font-family:var(--display);font-size:16px;font-weight:600;margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:34vw}
#chrome .doc-sub{font-size:11.5px;color:var(--sub);margin:2px 0 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:28vw}
#tabs{display:flex;gap:6px;margin-left:auto;overflow-x:auto}
#tabs .tab{border:1px solid var(--card-border);background:transparent;color:var(--sub);font-size:11px;font-family:var(--sans);padding:5px 11px;border-radius:999px;cursor:pointer;white-space:nowrap}
#tabs .tab.active{color:var(--ink);border-color:var(--gold-rule);background:color-mix(in srgb,var(--gold-rule) 12%,transparent)}
#chrome .navbtns{display:flex;align-items:center;gap:8px}
#chrome .navbtns button{border:1px solid var(--card-border);background:var(--card);color:var(--ink);width:30px;height:30px;border-radius:8px;cursor:pointer;font-size:13px;line-height:1}
#chrome .navbtns button:hover{border-color:var(--gold-rule)}
#counter{font-size:11px;color:var(--sub);font-variant-numeric:tabular-nums;min-width:34px;text-align:center}
#viewport{flex:1 1 auto;display:flex;align-items:center;justify-content:center;overflow:auto;position:relative}
#fitter{position:relative;transform-origin:center center}
.page{position:absolute;inset:0;background:var(--bg);display:none;overflow:hidden;border-radius:6px;box-shadow:0 1px 2px rgba(32,36,31,.05),0 24px 60px -30px rgba(32,36,31,.25)}
.page.current{display:block}
.block{position:absolute;overflow:hidden}
.block-head{padding:10px 14px 2px}
.block-head .eyebrow{display:block;font-size:8.5px;font-weight:600;letter-spacing:.2em;text-transform:uppercase;color:var(--gold)}
.block-head h4{font-family:var(--display);font-size:13.5px;font-weight:600;margin:4px 0 0;color:var(--ink)}
.chart-host{position:absolute;left:4px;right:4px;top:32px;bottom:4px}
.chart-offline{display:flex;align-items:center;justify-content:center;text-align:center;font-size:11px;color:var(--sub);padding:0 18px}
.kpi{display:flex}
.kpi-body{display:flex;flex-direction:column;justify-content:center;width:100%}
.kpi-label{font-size:9.5px;font-weight:500;letter-spacing:.16em;text-transform:uppercase;color:var(--sub);margin:0}
.kpi-value{font-family:var(--display);font-weight:600;line-height:1;margin:6px 0 0;font-variant-numeric:tabular-nums;color:var(--ink)}
.kpi-sub{font-size:10px;color:var(--sub);margin:6px 0 0;font-variant-numeric:tabular-nums}
.table-scroll{position:absolute;left:4px;right:4px;top:34px;bottom:4px;overflow:auto}
.table-scroll table{width:100%;border-collapse:collapse}
.table-scroll th{position:sticky;top:0;background:var(--card);font-size:8.5px;font-weight:600;text-transform:uppercase;letter-spacing:.14em;color:var(--sub);padding:6px 10px;border-bottom:1px solid var(--card-border)}
.table-scroll td{font-size:10.5px;color:var(--ink);padding:5px 10px;border-bottom:1px solid var(--row-rule);font-variant-numeric:tabular-nums;white-space:nowrap}
.text-body{width:100%;height:100%;display:flex;align-items:flex-start;justify-content:flex-start}
.text-body.as-title{align-items:center}
.insight{padding:14px 16px 12px 18px;border-left:2px solid var(--gold-rule)}
.insight .insight-heading{font-family:var(--display);font-size:12px;font-weight:600;margin:0 0 8px;color:var(--ink)}
.insight ul{margin:0;padding-left:16px}
.insight li{font-size:11px;line-height:1.7;color:var(--ink);opacity:.85;margin-bottom:3px}
#bottombar{flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:10px 22px;border-top:1px solid var(--card-border);background:var(--bg);z-index:2}
#bottombar .hint{font-size:10.5px;color:var(--sub)}
#dots{display:flex;gap:6px}
#dots .dot{width:7px;height:7px;border-radius:50%;background:var(--card-border);cursor:pointer;display:inline-block}
#dots .dot.on{background:var(--gold-rule)}
@media print{
  #chrome,#bottombar{display:none!important}
  #viewport{position:static;overflow:visible;display:block}
  #fitter{transform:none!important}
  .page{display:block!important;position:relative;inset:auto;width:${doc.width}px;height:${doc.height}px;margin:0 auto;page-break-after:always;box-shadow:none;border-radius:0}
  .page:last-child{page-break-after:auto}
}
</style>
</head>
<body>
<header id="chrome">
  <span class="brand">Atelier</span>
  <div style="min-width:0">
    <h1 class="doc-title"></h1>
    <p class="doc-sub"></p>
  </div>
  <nav id="tabs" aria-label="Dashboard pages"></nav>
  <div class="navbtns">
    <button id="prev" type="button" aria-label="Previous page">&#8592;</button>
    <span id="counter"></span>
    <button id="next" type="button" aria-label="Next page">&#8594;</button>
    <button id="print" type="button" aria-label="Print">&#128424;</button>
  </div>
</header>
<main id="viewport"><div id="fitter"><div id="pages"></div></div></main>
<footer id="bottombar">
  <span class="hint">Self-contained dashboard &middot; &#8592; &#8594; to turn pages &middot; charts stay live: hover, toggle the legend</span>
  <div id="dots"></div>
</footer>
<script src="${ECHARTS_CDN}" onerror="window.__echartsFailed=true"></script>
<script id="atelier-payload" type="application/json">${json}</script>
<script>(${runtime})();</script>
</body>
</html>`;

  downloadBlob(new Blob([html], { type: "text/html;charset=utf-8" }), `${safeExportName(opts.fileName)}.html`);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
