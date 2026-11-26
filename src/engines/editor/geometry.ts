/**
 * ATELIER — DESIGN EDITOR · GEOMETRY ENGINE
 *
 * The mathematics of direct manipulation: bounding boxes, snap-to-grid,
 * alignment guides against neighbouring elements and the page edges,
 * marquee intersection, and the proportional scaling of groups. Pure
 * functions only — no state, no DOM.
 */

import type { CanvasNode } from "./types";
import { EDITOR_GRID, GUIDE_TOLERANCE } from "./types";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GuideLine {
  /** page-space coordinate the guide sits at */
  pos: number;
  /** true when the moving box's edge/centre was drawn toward it */
  kind: "edge" | "center";
}

export interface SnapResult {
  /** the box after grid snapping and guide attraction (adjusted by deltas) */
  box: Box;
  /** vertical guide lines (x positions) that engaged */
  vGuides: GuideLine[];
  /** horizontal guide lines (y positions) that engaged */
  hGuides: GuideLine[];
}

/** Bounding box of a set of nodes. */
export function boundsOf(nodes: { x: number; y: number; width: number; height: number }[]): Box {
  if (nodes.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const n of nodes) {
    x1 = Math.min(x1, n.x);
    y1 = Math.min(y1, n.y);
    x2 = Math.max(x2, n.x + n.width);
    y2 = Math.max(y2, n.y + n.height);
  }
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

/** Snap a scalar to the editing grid. */
export function snapValue(v: number, grid: number = EDITOR_GRID): number {
  return Math.round(v / grid) * grid;
}

function near(target: number, candidate: number, tolerance: number): number {
  const delta = candidate - target;
  return Math.abs(delta) <= tolerance ? delta : 0;
}

/**
 * Attract a moving box to alignment guides — the edges and centres of the
 * other elements and of the page — while optionally snapping to the grid.
 * Guide attraction outranks the grid (as a fine jeweller's loupe outranks
 * a ruler). Returns the adjusted box plus the guides that engaged, so the
 * canvas can draw them.
 */
export function applySnap(
  box: Box,
  others: CanvasNode[],
  page: { width: number; height: number },
  opts: { snapToGrid: boolean; grid?: number; tolerance?: number },
): SnapResult {
  const tolerance = opts.tolerance ?? GUIDE_TOLERANCE;
  const grid = opts.grid ?? EDITOR_GRID;
  const vGuides: GuideLine[] = [];
  const hGuides: GuideLine[] = [];

  let x = box.x;
  let y = box.y;

  // -- candidate x lines --------------------------------------------------
  const xLines: { pos: number; kind: "edge" | "center" }[] = [
    { pos: 0, kind: "edge" },
    { pos: page.width, kind: "edge" },
    { pos: page.width / 2, kind: "center" },
  ];
  for (const o of others) {
    xLines.push({ pos: o.x, kind: "edge" });
    xLines.push({ pos: o.x + o.width, kind: "edge" });
    xLines.push({ pos: o.x + o.width / 2, kind: "center" });
  }
  // -- candidate y lines --------------------------------------------------
  const yLines: { pos: number; kind: "edge" | "center" }[] = [
    { pos: 0, kind: "edge" },
    { pos: page.height, kind: "edge" },
    { pos: page.height / 2, kind: "center" },
  ];
  for (const o of others) {
    yLines.push({ pos: o.y, kind: "edge" });
    yLines.push({ pos: o.y + o.height, kind: "edge" });
    yLines.push({ pos: o.y + o.height / 2, kind: "center" });
  }

  // Try, in order: left edge, centre, right edge → the first match wins.
  for (const moving of [
    { pos: x, kind: "edge" as const },
    { pos: x + box.width / 2, kind: "center" as const },
    { pos: x + box.width, kind: "edge" as const },
  ]) {
    let best: GuideLine | null = null;
    let bestDelta = 0;
    for (const line of xLines) {
      const delta = near(moving.pos, line.pos, tolerance);
      if (delta !== 0 && (best === null || Math.abs(delta) < Math.abs(bestDelta))) {
        best = line;
        bestDelta = delta;
      }
    }
    if (best) {
      x = moving.pos - bestDelta;
      vGuides.push({ pos: best.pos, kind: best.kind });
      break;
    }
  }

  for (const moving of [
    { pos: y, kind: "edge" as const },
    { pos: y + box.height / 2, kind: "center" as const },
    { pos: y + box.height, kind: "edge" as const },
  ]) {
    let best: GuideLine | null = null;
    let bestDelta = 0;
    for (const line of yLines) {
      const delta = near(moving.pos, line.pos, tolerance);
      if (delta !== 0 && (best === null || Math.abs(delta) < Math.abs(bestDelta))) {
        best = line;
        bestDelta = delta;
      }
    }
    if (best) {
      y = moving.pos - bestDelta;
      hGuides.push({ pos: best.pos, kind: best.kind });
      break;
    }
  }

  // Grid snapping only where no guide claimed the axis.
  if (opts.snapToGrid) {
    if (vGuides.length === 0) x = snapValue(x, grid);
    if (hGuides.length === 0) y = snapValue(y, grid);
  }

  return { box: { ...box, x, y }, vGuides, hGuides };
}

/** Do two boxes overlap (used by the marquee)? Edge-touching counts. */
export function boxesIntersect(a: Box, b: Box): boolean {
  return (
    a.x <= b.x + b.width &&
    a.x + a.width >= b.x &&
    a.y <= b.y + b.height &&
    a.y + a.height >= b.y
  );
}

/** Clamp a box inside the page (elements never leave the sheet). */
export function clampToPage(
  box: Box,
  page: { width: number; height: number },
): Box {
  const x = Math.max(0, Math.min(box.x, page.width - Math.min(box.width, page.width)));
  const y = Math.max(0, Math.min(box.y, page.height - Math.min(box.height, page.height)));
  return { ...box, x, y };
}

/**
 * Resize a single box from a handle, given the pointer's page-space
 * position. Handles: nw, n, ne, e, se, s, sw, w. Min size 24 × 24.
 */
export function resizeBox(
  start: Box,
  handle: string,
  dx: number,
  dy: number,
): Box {
  let { x, y, width, height } = start;
  switch (handle) {
    case "nw":
      x += dx;
      y += dy;
      width -= dx;
      height -= dy;
      break;
    case "n":
      y += dy;
      height -= dy;
      break;
    case "ne":
      y += dy;
      width += dx;
      height -= dy;
      break;
    case "e":
      width += dx;
      break;
    case "se":
      width += dx;
      height += dy;
      break;
    case "s":
      height += dy;
      break;
    case "sw":
      x += dx;
      width -= dx;
      height += dy;
      break;
    case "w":
      x += dx;
      width -= dx;
      break;
  }
  const MIN = 24;
  if (width < MIN) {
    if (handle.includes("w") || handle === "nw" || handle === "sw") x = start.x + start.width - MIN;
    width = MIN;
  }
  if (height < MIN) {
    if (handle.includes("n") || handle === "nw" || handle === "ne") y = start.y + start.height - MIN;
    height = MIN;
  }
  return { x, y, width, height };
}

/**
 * Map the members of a group (or any node set) into a resized bounding
 * box — positions and sizes scale proportionally, like a well-cut suit.
 */
export function scaleIntoBounds(
  members: { x: number; y: number; width: number; height: number }[],
  newBounds: Box,
): { x: number; y: number; width: number; height: number }[] {
  const old = boundsOf(members);
  const sx = old.width > 0 ? newBounds.width / old.width : 1;
  const sy = old.height > 0 ? newBounds.height / old.height : 1;
  return members.map((m) => ({
    x: Math.round(newBounds.x + (m.x - old.x) * sx),
    y: Math.round(newBounds.y + (m.y - old.y) * sy),
    width: Math.max(24, Math.round(m.width * sx)),
    height: Math.max(24, Math.round(m.height * sy)),
  }));
}

/** Alignment actions offered when several elements are selected. */
export type AlignAxis = "left" | "centerX" | "right" | "top" | "centerY" | "bottom";

export function alignNodes(
  nodes: CanvasNode[],
  axis: AlignAxis,
): { id: string; x: number; y: number }[] {
  if (nodes.length < 2) return [];
  const b = boundsOf(nodes);
  return nodes.map((n) => {
    switch (axis) {
      case "left":
        return { id: n.id, x: b.x, y: n.y };
      case "centerX":
        return { id: n.id, x: Math.round(b.x + b.width / 2 - n.width / 2), y: n.y };
      case "right":
        return { id: n.id, x: b.x + b.width - n.width, y: n.y };
      case "top":
        return { id: n.id, x: n.x, y: b.y };
      case "centerY":
        return { id: n.id, x: n.x, y: Math.round(b.y + b.height / 2 - n.height / 2) };
      case "bottom":
        return { id: n.id, x: n.x, y: b.y + b.height - n.height };
    }
  });
}
