/**
 * ATELIER — THE THEME ENGINE · SMART DESIGN REVIEW
 *
 * The editor's critical eye: a deterministic pass over the board that
 * reads like a human designer's margin notes — "too many colours",
 * "your KPI cards have inconsistent spacing", "this chart would
 * communicate the comparison better as horizontal bars" — each backed
 * by numbers counted off the document itself, never invented, and
 * each carrying the exact patch that repairs it.
 *
 * The review reads only presentation (frames, palettes, type sizes,
 * geometry). It never reads data values, and its findings never claim
 * anything about the data.
 */

import type {
  CanvasNode,
  ChartConfig,
  DashboardDoc,
  ElementStyle,
} from "@/engines/editor/types";
import { STYLE_SWATCHES } from "@/engines/editor/types";
import type { ChartNodeSpec, TextNodeSpec } from "@/engines/viz/types";
import { chartBindingComplete } from "@/engines/viz/compute";

/* ------------------------------------------------------------------ *
 * Findings & fixes
 * ------------------------------------------------------------------ */

export type DesignFix =
  | { kind: "reset-series-colors"; nodeIds: string[] }
  | { kind: "unify-padding"; nodeIds: string[]; padding: number }
  | { kind: "unify-radius"; nodeIds: string[]; radius: number }
  | { kind: "unify-shadow"; nodeIds: string[]; shadow: ElementStyle["shadow"] }
  | { kind: "raise-label-size"; nodeIds: string[]; size: number }
  | { kind: "to-horizontal-bars"; nodeIds: string[] }
  | { kind: "raise-title"; nodeIds: string[]; size: number }
  | { kind: "align-left"; nodeIds: string[]; x: number };

export interface DesignFinding {
  id: string;
  severity: "tip" | "advice" | "warning";
  area: "Colour" | "Typography" | "Layout" | "Charts" | "Consistency";
  /** the sentence the editor would write in the margin */
  message: string;
  nodeIds?: string[];
  fix?: DesignFix;
}

/* ------------------------------------------------------------------ *
 * Small statistics helpers
 * ------------------------------------------------------------------ */

function modeOf(values: number[]): number {
  if (values.length === 0) return 0;
  const counts = new Map<number, number>();
  let best = values[0];
  let bestCount = 0;
  for (const v of values) {
    const c = (counts.get(v) ?? 0) + 1;
    counts.set(v, c);
    if (c > bestCount || (c === bestCount && v < best)) {
      best = v;
      bestCount = c;
    }
  }
  return best;
}

/** Resolve swatch ids / named colours to comparable hex. */
function concreteColor(color: string): string | null {
  if (color.startsWith("#")) return color.toLowerCase();
  const swatch = STYLE_SWATCHES.find((s) => s.id === color);
  return swatch ? swatch.value.toLowerCase() : null;
}

function chartConfigOf(node: CanvasNode): ChartConfig | undefined {
  if (node.kind !== "chart") return undefined;
  return (node.spec as ChartNodeSpec | undefined)?.config;
}

const CARD_KINDS = new Set(["chart", "metric", "table", "insight", "filter"]);

/* ------------------------------------------------------------------ *
 * The review
 * ------------------------------------------------------------------ */

export function auditDesign(doc: DashboardDoc | null | undefined): DesignFinding[] {
  if (!doc || !Array.isArray(doc.pages)) return [];
  const nodes = doc.pages.flatMap((p) => p.nodes).filter((n) => !n.hidden);
  if (nodes.length === 0) return [];
  const findings: DesignFinding[] = [];

  /* ---- 1 · colour population ---- */
  const seenColors = new Set<string>();
  const customColorCharts: string[] = [];
  for (const node of nodes) {
    if (node.kind === "chart") {
      const config = chartConfigOf(node);
      const seriesColors = (config?.seriesColors ?? []).filter(Boolean) as string[];
      if (seriesColors.length > 0) customColorCharts.push(node.id);
      for (const c of seriesColors) {
        const hex = concreteColor(c);
        if (hex) seenColors.add(hex);
      }
      for (const rule of config?.conditional ?? []) {
        const hex = concreteColor(rule.color);
        if (hex) seenColors.add(hex);
      }
    }
    if (node.kind === "metric") {
      const conditional = ((node.spec as { config?: { conditional?: { color: string }[] } })?.config?.conditional ?? []);
      for (const rule of conditional) {
        const hex = concreteColor(rule.color);
        if (hex) seenColors.add(hex);
      }
    }
  }
  if (seenColors.size > 9) {
    findings.push({
      id: "colour-population",
      severity: "advice",
      area: "Colour",
      message: `This dashboard has too many colours — ${seenColors.size} distinct hues compete for attention. A disciplined palette reads at a glance.`,
      fix: customColorCharts.length
        ? { kind: "reset-series-colors", nodeIds: customColorCharts }
        : undefined,
    });
  }

  /* ---- 2 · KPI spacing consistency ---- */
  const metrics = nodes.filter((n) => n.kind === "metric");
  const metricPaddings = metrics
    .map((n) => n.style?.padding)
    .filter((p): p is number => typeof p === "number");
  const distinctPaddings = new Set(metricPaddings);
  if (metrics.length >= 2 && (distinctPaddings.size >= 3 || (metricPaddings.length > 1 && Math.max(...metricPaddings) - Math.min(...metricPaddings) > 8))) {
    findings.push({
      id: "kpi-spacing",
      severity: "advice",
      area: "Consistency",
      message: "Your KPI cards have inconsistent spacing — equal breathing room makes the strip read as one instrument panel.",
      nodeIds: metrics.map((n) => n.id),
      fix: {
        kind: "unify-padding",
        nodeIds: metrics.map((n) => n.id),
        padding: modeOf(metricPaddings),
      },
    });
  }

  /* ---- 3 · chart label legibility ---- */
  const tinyLabelCharts = nodes.filter((n) => {
    const size = chartConfigOf(n)?.labelFontSize;
    return typeof size === "number" && size < 8.5;
  });
  if (tinyLabelCharts.length > 0) {
    findings.push({
      id: "label-legibility",
      severity: "advice",
      area: "Typography",
      message: `${tinyLabelCharts.length === 1 ? "One chart has labels" : `${tinyLabelCharts.length} charts have labels`} below 8.5px — difficult to read at presentation distance. 9.5px is the quiet standard.`,
      nodeIds: tinyLabelCharts.map((n) => n.id),
      fix: { kind: "raise-label-size", nodeIds: tinyLabelCharts.map((n) => n.id), size: 9.5 },
    });
  }

  /* ---- 4 · vertical bars with long category names ---- */
  const barCandidates = nodes.filter((n) => {
    if (n.kind !== "chart") return false;
    const binding = n.binding as { chartKind?: string; dimension?: string | null } | null;
    if (!binding || binding.chartKind !== "bar") return false;
    const spec = n.spec as ChartNodeSpec | undefined;
    const points = spec?.chart?.points ?? [];
    if (points.length < 6) return false;
    const avg = points.reduce((n, p) => n + p.label.length, 0) / points.length;
    return avg > 11;
  });
  if (barCandidates.length > 0) {
    findings.push({
      id: "long-category-bars",
      severity: "tip",
      area: "Charts",
      message:
        barCandidates.length === 1
          ? "This chart's category names are long — it would communicate the comparison better as a horizontal bar chart, where names read left to right."
          : `${barCandidates.length} charts carry long category names — horizontal bars would communicate those comparisons better.`,
      nodeIds: barCandidates.map((n) => n.id),
      fix: { kind: "to-horizontal-bars", nodeIds: barCandidates.map((n) => n.id) },
    });
  }

  /* ---- 5 · visual hierarchy: the masthead ---- */
  const titles = nodes.filter((n) => n.kind === "title");
  if (titles.length === 0) {
    findings.push({
      id: "no-masthead",
      severity: "tip",
      area: "Layout",
      message: "This dashboard needs more visual hierarchy — a headline anchors the reader before the numbers begin. Add a title element from the library.",
    });
  } else {
    const weak = titles.filter((n) => {
      const style = (n.spec as TextNodeSpec | undefined)?.style;
      const size = style?.fontSize ?? 30;
      return size < 24;
    });
    if (weak.length > 0) {
      findings.push({
        id: "weak-masthead",
        severity: "tip",
        area: "Typography",
        message: "Your dashboard needs more visual hierarchy — the headline should lead, not whisper. 30px gives the page a spine.",
        nodeIds: weak.map((n) => n.id),
        fix: { kind: "raise-title", nodeIds: weak.map((n) => n.id), size: 30 },
      });
    }
  }

  /* ---- 6 · corner radius consistency ---- */
  const cardNodes = nodes.filter((n) => CARD_KINDS.has(n.kind));
  const radii = cardNodes
    .map((n) => n.style?.radius)
    .filter((r): r is number => typeof r === "number");
  const distinctRadii = new Set(radii);
  if (radii.length >= 3 && (distinctRadii.size >= 3 || Math.max(...radii) - Math.min(...radii) >= 10)) {
    findings.push({
      id: "radius-consistency",
      severity: "tip",
      area: "Consistency",
      message: `The cards carry ${distinctRadii.size} different corner radii — one radius makes the board feel machined rather than assembled.`,
      fix: {
        kind: "unify-radius",
        nodeIds: cardNodes.map((n) => n.id),
        radius: modeOf(radii),
      },
    });
  }

  /* ---- 7 · shadow consistency ---- */
  const shadows = cardNodes
    .map((n) => n.style?.shadow)
    .filter((s): s is ElementStyle["shadow"] => s !== undefined);
  const distinctShadows = new Set(shadows);
  if (shadows.length >= 3 && distinctShadows.size >= 3) {
    const shadowMode = modeOf(
      shadows.map((s) => (s === "none" ? 0 : s === "subtle" ? 1 : 2)),
    );
    const shadow: ElementStyle["shadow"] =
      shadowMode === 0 ? "none" : shadowMode === 1 ? "subtle" : "lifted";
    findings.push({
      id: "shadow-consistency",
      severity: "tip",
      area: "Consistency",
      message: "Mixed shadow strengths make cards float at different heights — agree on one elevation and the board settles.",
      fix: {
        kind: "unify-shadow",
        nodeIds: cardNodes.map((n) => n.id),
        shadow,
      },
    });
  }

  /* ---- 8 · alignment of the left rail ---- */
  for (let p = 0; p < doc.pages.length; p += 1) {
    const page = doc.pages[p];
    const visible = page.nodes.filter((n) => !n.hidden);
    if (visible.length < 4) continue;
    const minX = Math.min(...visible.map((n) => n.x));
    const cluster = visible.filter((n) => n.x < minX + 24);
    const xs = new Set(cluster.map((n) => Math.round(n.x / 4) * 4));
    if (cluster.length >= 3 && xs.size >= 3) {
      findings.push({
        id: `left-rail-p${p}`,
        severity: "advice",
        area: "Layout",
        message: `On “${page.name}”, the left edges of the first column don't agree — ${xs.size} near-misses within 24px. Alignment is what makes a board feel composed.`,
        nodeIds: cluster.map((n) => n.id),
        fix: {
          kind: "align-left",
          nodeIds: cluster.map((n) => n.id),
          x: modeOf(cluster.map((n) => Math.round(n.x / 4) * 4)),
        },
      });
    }
  }

  /* ---- 9 · charts still waiting for their data ---- */
  const unbound = nodes.filter((n) => {
    if (n.kind !== "chart") return false;
    const binding = n.binding as object | null | undefined;
    return !binding || !chartBindingComplete(binding as Parameters<typeof chartBindingComplete>[0]);
  });
  if (unbound.length > 0) {
    findings.push({
      id: "unbound-charts",
      severity: "warning",
      area: "Charts",
      message: `${unbound.length === 1 ? "One chart is" : `${unbound.length} charts are`} still waiting for data — select fields in Properties to bring ${unbound.length === 1 ? "it" : "them"} to life.`,
      nodeIds: unbound.map((n) => n.id),
    });
  }

  /* ---- 10 · composition charts competing ---- */
  const composition = nodes.filter((n) => {
    const binding = n.binding as { chartKind?: string } | null | undefined;
    return binding?.chartKind === "pie" || binding?.chartKind === "donut" || binding?.chartKind === "treemap";
  });
  if (composition.length >= 3) {
    findings.push({
      id: "composition-overload",
      severity: "tip",
      area: "Charts",
      message: `${composition.length} composition charts share the board — each asks the reader to compare shapes. One strong composition (the ranking bars make a calm second) usually lands better.`,
    });
  }

  const rank = { warning: 0, advice: 1, tip: 2 } as const;
  return findings.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

/** Findings that carry a patch the studio can apply in one click. */
export function fixableFindings(findings: DesignFinding[]): DesignFix[] {
  return findings.flatMap((f) => (f.fix ? [f.fix] : []));
}
