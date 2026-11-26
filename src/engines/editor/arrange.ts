/**
 * ATELIER — DESIGN EDITOR · LAYOUT ENGINE
 *
 * Phase 3's arrangement step: places the composer's blueprint onto the
 * canvas — a 12-column grid with a masthead for the title, a KPI strip,
 * then rows of charts, each row justified to full width so the board
 * never shows gaps. The canvas height adapts to the elements selected
 * (a document, not a straitjacket). Pure and deterministic: the same
 * blueprint always arranges identically.
 */

import type { BlueprintNode } from "@/engines/viz/types";
import type { CanvasNode } from "./types";

/* ------------------------------------------------------------------ *
 * Grid constants
 * ------------------------------------------------------------------ */

const MARGIN = 32;
const GUTTER = 20;
const HEADER_HEIGHT = 96;
const KPI_ROW_HEIGHT = 132;
const CHART_ROW_HEIGHT = 312;
const TABLE_ROW_HEIGHT = 356;
/** Phase 7 — the slim strip the live filter controls occupy. */
const FILTER_ROW_HEIGHT = 72;
const COLUMNS = 12;

/** The masthead, placed as two editable text elements. */
export interface Masthead {
  title: string;
  subtitle: string | null;
}

function mastheadNodes(width: number, masthead: Masthead | undefined): CanvasNode[] {
  if (!masthead) return [];
  const nodes: CanvasNode[] = [{
    id: "masthead-title",
    kind: "title",
    x: MARGIN,
    y: MARGIN,
    width: width - 2 * MARGIN,
    height: 52,
    spec: { text: masthead.title },
    name: "Title",
  }];
  if (masthead.subtitle) {
    nodes.push({
      id: "masthead-subtitle",
      kind: "subtitle",
      x: MARGIN,
      y: 84,
      width: Math.round((width - 2 * MARGIN) * 0.75),
      height: 36,
      spec: { text: masthead.subtitle },
      name: "Subtitle",
    });
  }
  return nodes;
}

export interface ArrangeResult {
  /** canvas width used (unchanged from the request) */
  width: number;
  /** canvas height, adapted to the composition */
  height: number;
  /** placed nodes, document order */
  nodes: CanvasNode[];
}

interface PackedRow {
  nodes: BlueprintNode[];
  spans: number[];
  height: number;
  kind: "metric" | "content";
}

/** Give leftover columns to the widest nodes first, round-robin. */
function justify(spans: number[]): number[] {
  const result = [...spans];
  let leftover = COLUMNS - result.reduce((a, b) => a + b, 0);
  if (leftover <= 0) return result;
  const order = result
    .map((span, i) => ({ span, i }))
    .sort((a, b) => b.span - a.span || a.i - b.i);
  let turn = 0;
  while (leftover > 0) {
    const target = order[turn % order.length];
    result[target.i] += 1;
    leftover -= 1;
    turn += 1;
  }
  return result;
}

/**
 * Arrange a blueprint on a canvas of the given width. Metrics form the
 * KPI strip; content nodes pack left-to-right by preferred span and
 * each row is justified to 12 columns. The masthead — when given — is
 * placed as editable title and subtitle text elements.
 */
export function arrangeDashboard(
  blueprint: BlueprintNode[],
  canvasWidth: number,
  masthead?: Masthead,
): ArrangeResult {
  const contentWidth = Math.max(320, canvasWidth - 2 * MARGIN);
  const columnWidth = (contentWidth - (COLUMNS - 1) * GUTTER) / COLUMNS;
  const xFor = (col: number, span: number): number =>
    MARGIN + col * (columnWidth + GUTTER);
  const wFor = (span: number): number => span * columnWidth + (span - 1) * GUTTER;

  const metrics = blueprint.filter((n) => n.kind === "metric");
  const filters = blueprint.filter((n) => n.kind === "filter");
  const content = blueprint.filter((n) => n.kind !== "metric" && n.kind !== "filter");
  const mastheadEls = mastheadNodes(canvasWidth, masthead);

  const rows: PackedRow[] = [];

  // -- the filter strip: live controls, one slim row under the masthead ----
  if (filters.length > 0) {
    const span = Math.max(4, Math.floor(COLUMNS / filters.length));
    rows.push({
      nodes: filters,
      spans: justify(filters.map(() => span)),
      height: FILTER_ROW_HEIGHT,
      kind: "content",
    });
  }

  // -- KPI strip ---------------------------------------------------------
  if (metrics.length > 0) {
    const span = Math.max(3, Math.floor(COLUMNS / metrics.length));
    rows.push({
      nodes: metrics,
      spans: justify(metrics.map(() => span)),
      height: KPI_ROW_HEIGHT,
      kind: "metric",
    });
  }

  // -- content rows (greedy pack, then justify) -----------------------------
  let current: BlueprintNode[] = [];
  let currentSpan = 0;
  for (const node of content) {
    const span = Math.max(3, Math.min(node.span, COLUMNS));
    if (currentSpan + span > COLUMNS && current.length > 0) {
      rows.push({
        nodes: current,
        spans: justify(current.map((n) => Math.max(3, Math.min(n.span, COLUMNS)))),
        height: CHART_ROW_HEIGHT,
        kind: "content",
      });
      current = [node];
      currentSpan = span;
    } else {
      current.push(node);
      currentSpan += span;
    }
  }
  if (current.length > 0) {
    rows.push({
      nodes: current,
      spans: justify(current.map((n) => Math.max(3, Math.min(n.span, COLUMNS)))),
      height: CHART_ROW_HEIGHT,
      kind: "content",
    });
  }

  // Tables read better with a little more air — widen their rows.
  for (const row of rows) {
    if (row.nodes.some((n) => n.kind === "table")) row.height = TABLE_ROW_HEIGHT;
  }

  // -- geometry ---------------------------------------------------------------
  const nodes: CanvasNode[] = [...mastheadEls];
  let y = MARGIN + HEADER_HEIGHT;
  for (const row of rows) {
    y += GUTTER;
    let col = 0;
    row.nodes.forEach((node, i) => {
      const span = row.spans[i];
      nodes.push({
        id: node.id,
        kind: node.kind,
        x: Math.round(xFor(col, span) * 100) / 100,
        y: Math.round(y * 100) / 100,
        width: Math.round(wFor(span) * 100) / 100,
        height: row.height,
        spec: node.spec,
        title: node.title,
        rationale: node.rationale,
        question: node.question,
        // phase 4 — the live data binding travels with the element
        binding: node.binding ?? null,
      });
      col += span;
    });
    y += row.height;
  }
  const height = Math.round(y + MARGIN);

  return { width: canvasWidth, height, nodes };
}
