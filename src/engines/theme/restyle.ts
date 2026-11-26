/**
 * ATELIER — THE THEME ENGINE · RESTYLE
 *
 * One-click redesign, done honestly: every frame, typeface and chart
 * colour on the board is re-dressed in the theme's language, and
 * *nothing else moves*. Bindings, measures, filters, table
 * calculations, drill paths, reference lines and conditional rules —
 * the analytical meaning — are carried across untouched. The restyle
 * is a pure function over the document, so it can run on generation,
 * on preset change, on every design-control nudge, and always undo
 * to the previous board.
 */

import type {
  CanvasDoc,
  CanvasNode,
  ChartConfig,
  DashboardDoc,
  ElementStyle,
} from "@/engines/editor/types";
import { DEFAULT_CHART_CONFIG } from "@/engines/editor/types";
import type { ChartNodeSpec, InsightNodeSpec, TextNodeSpec } from "@/engines/viz/types";

import { legacyBackgroundOf } from "./resolve";
import type { ResolvedTheme } from "./types";

/* ------------------------------------------------------------------ *
 * Frames — per-kind card geometry in the theme's language
 * ------------------------------------------------------------------ */

function frame(theme: ResolvedTheme, padding: number): ElementStyle {
  return {
    background: "paper",
    borderColor: null,
    borderWidth: theme.borderWidth,
    radius: theme.radius,
    shadow: theme.shadow,
    padding,
  };
}

/** The "no frame" dress text and rules wear on any paper. */
const BARE: ElementStyle = {
  background: "none",
  borderColor: null,
  borderWidth: 0,
  shadow: "none",
  padding: 0,
};

/* ------------------------------------------------------------------ *
 * Chart config — the wardrobe re-dressed, the encodings untouched
 * ------------------------------------------------------------------ */

/**
 * The chart's presentation wardrobe rewritten to the theme's voice.
 * Kept intact: conditional formatting, reference lines, axis number
 * formatting, legend & tooltip behaviour, label toggles — everything
 * the reader relies on to read the chart. Rewritten: series colours
 * (cleared to read the palette), bar/line styling, typography.
 */
export function restyleChartConfig(
  existing: ChartConfig | undefined,
  theme: ResolvedTheme,
): ChartConfig {
  const base: ChartConfig = { ...DEFAULT_CHART_CONFIG, ...(existing ?? {}) };
  return {
    ...base,
    ...theme.chartDefaults,
    // colour returns to the palette; typography follows the theme
    seriesColors: [],
    fontFamily: undefined,
    labelFontSize: undefined,
  };
}

/* ------------------------------------------------------------------ *
 * Node restyle
 * ------------------------------------------------------------------ */

function restyleNode(node: CanvasNode, theme: ResolvedTheme): CanvasNode {
  switch (node.kind) {
    case "chart": {
      const spec = node.spec as ChartNodeSpec;
      return {
        ...node,
        style: frame(theme, node.style?.padding ?? 8),
        spec: {
          ...spec,
          config: restyleChartConfig(spec.config, theme),
        },
      };
    }

    case "metric": {
      return { ...node, style: frame(theme, theme.cardPadding) };
    }

    case "table": {
      return { ...node, style: frame(theme, Math.max(12, theme.cardPadding - 2)) };
    }

    case "insight": {
      const spec = node.spec as InsightNodeSpec;
      // the editorial voice keeps its accent rule (rendered from the paper)
      return {
        ...node,
        style: frame(theme, theme.cardPadding),
        spec: {
          ...spec,
          style: {
            ...(spec.style ?? {}),
            color: null,
            fontSize: theme.bodySize,
          },
        },
      };
    }

    case "title":
    case "subtitle":
    case "text": {
      const spec = node.spec as TextNodeSpec;
      const display =
        node.kind === "title" ? theme.displayFontChoice : theme.bodyFontChoice;
      const size =
        node.kind === "title"
          ? theme.titleSize
          : node.kind === "subtitle"
            ? theme.subtitleSize
            : theme.bodySize;
      return {
        ...node,
        style: { ...BARE },
        spec: {
          ...spec,
          style: {
            ...(spec.style ?? {}),
            fontFamily: display,
            fontSize: size,
            color: null,
          },
        },
      };
    }

    case "image": {
      return {
        ...node,
        style: {
          background: "porcelain",
          borderColor: null,
          borderWidth: theme.borderWidth,
          radius: theme.radius,
          shadow: theme.shadow,
          padding: 0,
        },
      };
    }

    case "filter": {
      return { ...node, style: frame(theme, Math.max(10, theme.cardPadding - 4)) };
    }

    // shapes, dividers carry their own geometry dress
    default:
      return node;
  }
}

/** Restyle every page of the document. Pure — no store, no side effects. */
export function restyleDoc(doc: DashboardDoc, theme: ResolvedTheme): DashboardDoc {
  return {
    ...doc,
    pages: doc.pages.map((page) => ({
      ...page,
      nodes: page.nodes.map((node) => restyleNode(node, theme)),
    })),
  };
}

/** The canvas patch that carries a theme (and keeps legacy records sane). */
export function restyledCanvas(canvas: CanvasDoc, theme: ResolvedTheme): CanvasDoc {
  return {
    ...canvas,
    background: legacyBackgroundOf(theme),
  };
}
