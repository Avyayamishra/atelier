"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "next-themes";

import { NodeContent } from "./node-content";
import { NodeErrorBoundary } from "./node-error-boundary";
import { paperForCanvas, canvasBackgroundCss } from "@/engines/theme/resolve";
import type { CanvasNode } from "@/engines/editor/types";
import {
  applySnap,
  boxesIntersect,
  boundsOf,
  clampToPage,
  resizeBox,
  scaleIntoBounds,
  type Box,
  type GuideLine,
} from "@/engines/editor/geometry";
import { activeNodes, useDesignStore } from "@/stores/use-design-store";
import { useAppStore } from "@/stores/use-app-store";
import { useEditorStore } from "@/stores/use-editor-store";
import { useEffectiveFilters } from "@/hooks/use-effective-filters";
import { cn } from "@/lib/utils";

/**
 * ATELIER — THE INFINITE DESIGN CANVAS
 *
 * The board as a place, not a picture: free positioning with snap-to-grid
 * and alignment guides, eight-handle resizing (groups scale like a
 * well-cut suit), marquee multi-selection, panning by wheel, space or
 * middle button, zooming toward the pointer, double-click text editing,
 * and drops from the elements library. Everything happens on plain
 * pointer events — no framework between the hand and the page.
 *
 * PHASE 12 makes the canvas an incremental renderer. Each element sits
 * in its own memoised frame (a pan or zoom no longer re-renders forty
 * charts); pages with many elements mount in rAF batches so the first
 * paint of a big board is immediate; elements far outside the viewport
 * are culled (with a padded window, frozen mid-drag so panning never
 * thrashes chart mounts); and a per-element error boundary keeps one
 * stumbling chart from taking the studio down. The elements are also
 * keyboard-navigable — Tab walks the board, Enter selects — because a
 * board should answer to more than a mouse.
 */

interface Geom {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface DragState {
  mode: "move" | "resize" | "marquee" | "pan";
  handle?: string;
  startClientX: number;
  startClientY: number;
  originBox: Box;
  members: CanvasNode[];
}

const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;

/* ---- phase 12 · incremental rendering knobs ---- */

/** Elements mounted per progressive batch (rAF-paced). */
const MOUNT_BATCH = 24;
/** Boards this small mount in one breath — the common case. */
const MOUNT_THRESHOLD = 24;
/** Culling engages only for genuinely dense boards. */
const CULL_THRESHOLD = 48;
/** Screen-space padding (px) around the viewport kept mounted. */
const CULL_PADDING = 320;

/** The quiet human names of elements, for the keyboard's benefit. */
const KIND_LABELS: Record<string, string> = {
  chart: "Chart",
  metric: "KPI card",
  table: "Table",
  filter: "Filter control",
  insight: "Insight",
  title: "Title",
  subtitle: "Subtitle",
  text: "Text",
  image: "Image",
  shape: "Shape",
  divider: "Divider",
};

/* ------------------------------------------------------------------ *
 * The element frame — memoised, keyboard-reachable, protected
 * ------------------------------------------------------------------ */

interface FrameProps {
  node: CanvasNode;
  x: number;
  y: number;
  width: number;
  height: number;
  paper: ReturnType<typeof paperForCanvas>;
  theme: ReturnType<typeof paperForCanvas>["theme"];
  datasets: ReturnType<typeof useEditorStore.getState>["datasets"];
  filters: ReturnType<typeof useEffectiveFilters>;
  interactive: boolean;
  onPointerDown: (e: React.PointerEvent, node: CanvasNode) => void;
  onDoubleClick: (e: React.MouseEvent, node: CanvasNode) => void;
  onKeyDown: (e: React.KeyboardEvent, node: CanvasNode) => void;
}

/**
 * One element's place on the page. Geometry travels as primitives so a
 * pan, a zoom or a neighbour's edit cannot re-render it; the frame is
 * the unit the progressive mounter releases and the culler withholds.
 */
const CanvasNodeFrame = memo(function CanvasNodeFrame({
  node,
  x,
  y,
  width,
  height,
  paper,
  theme,
  datasets,
  filters,
  interactive,
  onPointerDown,
  onDoubleClick,
  onKeyDown,
}: FrameProps) {
  const label = `${KIND_LABELS[node.kind] ?? node.kind}${node.title ? ` — ${node.title}` : ""}`;
  return (
    <div
      data-node-id={node.id}
      className="absolute select-none focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-2"
      style={{
        left: x,
        top: y,
        width,
        height,
        cursor: node.locked ? "default" : "move",
        pointerEvents: node.locked ? "none" : undefined,
        outlineColor: paper.goldText,
      }}
      tabIndex={interactive && !node.locked ? 0 : -1}
      role={interactive && !node.locked ? "button" : undefined}
      aria-label={label}
      onPointerDown={(e) => onPointerDown(e, node)}
      onDoubleClick={(e) => onDoubleClick(e, node)}
      onKeyDown={(e) => onKeyDown(e, node)}
    >
      <NodeErrorBoundary label={KIND_LABELS[node.kind] ?? "element"}>
        <NodeContent
          node={node}
          paper={paper}
          theme={theme ?? null}
          datasets={datasets}
          filters={filters}
        />
      </NodeErrorBoundary>
    </div>
  );
});

/* ------------------------------------------------------------------ *
 * The canvas
 * ------------------------------------------------------------------ */

export function DesignCanvas() {
  const { resolvedTheme } = useTheme();
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const pageRef = useRef<HTMLDivElement | null>(null);

  const doc = useDesignStore((s) => s.doc);
  const canvas = useDesignStore((s) => s.canvas);
  const activePage = useDesignStore((s) => s.activePage);
  const selection = useDesignStore((s) => s.selection);
  const zoom = useDesignStore((s) => s.zoom);
  const pan = useDesignStore((s) => s.pan);
  const fitSignal = useDesignStore((s) => s.fitSignal);
  const preview = useDesignStore((s) => s.preview);
  const datasets = useEditorStore((s) => s.datasets);
  const generationActive = useEditorStore((s) => s.generation.active);
  const presentation = useAppStore((s) => s.presentation);

  const store = useDesignStore;
  const nodes = useMemo(
    () => (doc ? activeNodes({ doc, activePage }) : []),
    [doc, activePage],
  );
  /* The paper is memoised — it is a prop of every frame, and a stable
   * reference is what lets those frames skip re-rendering on pan. */
  const paper = useMemo(
    () => paperForCanvas(canvas, resolvedTheme === "dark" ? "dark" : "light"),
    [canvas, resolvedTheme],
  );
  const background = useMemo(
    () => canvasBackgroundCss(paper, canvas.showGrid && zoom >= 0.5),
    [paper, canvas.showGrid, zoom],
  );

  /* ---- live interaction state (transient — committed on release) ---- */
  const [, setLive] = useState<Record<string, Geom> | null>(null);
  const [guides, setGuides] = useState<{ v: GuideLine[]; h: GuideLine[] }>({ v: [], h: [] });
  const [marquee, setMarquee] = useState<Box | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  const dragRef = useRef<DragState | null>(null);
  const liveRef = useRef<Record<string, Geom> | null>(null);
  const marqueeRef = useRef<Box | null>(null);
  const spaceDownRef = useRef(false);

  /* ---- phase 12 · the viewport's measured size (for culling) ---- */
  const [viewportSize, setViewportSize] = useState({ w: 0, h: 0 });

  /* ---- phase 12 · progressive mounting ---- */
  const mountedCountRef = useRef(MOUNT_THRESHOLD);
  const [mountedCount, setMountedCount] = useState(MOUNT_THRESHOLD);
  /** identity that separates "a different board / page to mount" */
  const mountKey = `${doc?.generatedAt ?? 0}:${activePage}`;

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      setViewportSize({ w: rect.width, h: rect.height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    // A new board or page mounts its first batch at once, then breathes
    // the rest in on animation frames — the room fills without a stall.
    mountedCountRef.current = Math.min(MOUNT_THRESHOLD, nodes.length);
    setMountedCount(mountedCountRef.current);
    let alive = true;
    const step = (): void => {
      if (!alive) return;
      const state = useDesignStore.getState();
      const total = state.doc ? activeNodes({ doc: state.doc, activePage }).length : 0;
      if (total > mountedCountRef.current) {
        mountedCountRef.current = Math.min(mountedCountRef.current + MOUNT_BATCH, total);
        setMountedCount(mountedCountRef.current);
        requestAnimationFrame(step);
      }
    };
    requestAnimationFrame(step);
    return () => {
      alive = false;
    };
    // mountKey only turns when the board/page truly changes; ordinary
    // edits keep the mounted population (and its live charts) intact.
     
  }, [mountKey]);

  /* ---- phase 12 · viewport culling (dense boards, never mid-drag) ---- */
  const cullWindowRef = useRef<{ left: number; top: number; right: number; bottom: number } | null>(null);
  const dragHeldRef = useRef(false);
  const [dragHeld, setDragHeld] = useState(false);
  const cullingEligible =
    nodes.length > CULL_THRESHOLD && !preview && !presentation && viewportSize.w > 0;
  if (!dragHeldRef.current && cullingEligible) {
    // Compute the padded page-space window during render (pure, cheap);
    // frozen the moment a drag begins so charts never thrash mid-move.
    const inv = 1 / zoom;
    const pad = CULL_PADDING * inv;
    cullWindowRef.current = {
      left: (-pan.x * inv) - pad,
      top: (-pan.y * inv) - pad,
      right: (-pan.x * inv) + viewportSize.w * inv + pad,
      bottom: (-pan.y * inv) + viewportSize.h * inv + pad,
    };
  }
  const cullWindow = cullingEligible ? cullWindowRef.current : null;

  const visibleNodes = useMemo(() => {
    const mounted = nodes.slice(0, mountedCount);
    if (!cullWindow) return mounted;
    const w = cullWindow;
    return mounted.filter(
      (n) =>
        !n.hidden &&
        n.x + n.width >= w.left &&
        n.x <= w.right &&
        n.y + n.height >= w.top &&
        n.y <= w.bottom,
    );
    // The window is frozen mid-drag, so these deps change only on real
    // navigation, not per-pointer-move.
     
  }, [nodes, mountedCount, cullWindow]);

  /* ---- page-space helpers (state read imperatively → stable) ---- */
  const toPage = useCallback(
    (clientX: number, clientY: number) => {
      const rect = viewportRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      const state = store.getState();
      return {
        x: (clientX - rect.left - state.pan.x) / state.zoom,
        y: (clientY - rect.top - state.pan.y) / state.zoom,
      };
    },
    [store],
  );

  const geomOf = useCallback(
    (node: CanvasNode): Geom => {
      const override = liveRef.current?.[node.id];
      if (override) {
        return {
          x: override.x,
          y: override.y,
          width: override.width ?? node.width,
          height: override.height ?? node.height,
        };
      }
      return { x: node.x, y: node.y, width: node.width, height: node.height };
    },
    [],
  );

  /* ---- fit the page into the viewport ---- */
  const fit = useCallback(() => {
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return;
    const z = Math.max(
      0.1,
      Math.min(1, (rect.width - 96) / canvas.width, (rect.height - 96) / canvas.height),
    );
    store.getState().setZoom(z);
    store.getState().setPan(
      (rect.width - canvas.width * z) / 2,
      (rect.height - canvas.height * z) / 2,
    );
  }, [canvas.width, canvas.height, store]);

  useEffect(() => {
    fit();
  }, [fitSignal, doc?.generatedAt, canvas.width, canvas.height]);

  /* ---- wheel: pan, zoom toward the pointer ---- */
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (generationActive) return;
      e.preventDefault();
      const state = store.getState();
      if (e.ctrlKey || e.metaKey) {
        const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        const rect = el.getBoundingClientRect();
        const cx = e.clientX - rect.left;
        const cy = e.clientY - rect.top;
        const oldZoom = state.zoom;
        const newZoom = Math.max(0.1, Math.min(4, oldZoom * factor));
        const k = newZoom / oldZoom;
        state.setPan(state.pan.x * k + cx * (1 - k), state.pan.y * k + cy * (1 - k));
        state.setZoom(newZoom);
      } else {
        state.setPan(state.pan.x - e.deltaX, state.pan.y - e.deltaY);
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [store, generationActive]);

  /* ---- spacebar pans ---- */
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === "Space" && !e.repeat) {
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
        setSpaceDown(true);
        spaceDownRef.current = true;
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        setSpaceDown(false);
        spaceDownRef.current = false;
      }
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  /* ---- the shared pointer choreography ---- */
  const beginDrag = (
    e: React.PointerEvent,
    drag: Partial<DragState> & { mode: DragState["mode"] },
  ) => {
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const page = toPage(e.clientX, e.clientY);
    dragRef.current = {
      handle: undefined,
      members: [],
      ...drag,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originBox: drag.originBox ?? { x: page.x, y: page.y, width: 0, height: 0 },
    };
    dragHeldRef.current = true;
    setDragHeld(true);
  };

  const onNodePointerDown = useCallback(
    (e: React.PointerEvent, node: CanvasNode) => {
      if (store.getState().preview) return;
      if (spaceDownRef.current) return; // panning takes the hand
      const target = e.target as HTMLElement;
      if (target.closest("[data-no-drag]")) {
        // Interactive surfaces (filter controls, chart plates) keep the click
        // for themselves — stop it here or the surface would arm a marquee
        // drag, capture the pointer, and swallow the click. The element still
        // takes the selection; only the move is declined.
        e.stopPropagation();
        const state = store.getState();
        if (!e.shiftKey && !state.selection.includes(node.id)) {
          state.select([node.id]);
        }
        return;
      }
      if (useDesignStore.getState().editingTextId === node.id) return;
      e.stopPropagation();
      const state = store.getState();
      // Locked elements select (for properties) but never move.
      if (e.shiftKey) {
        state.toggleSelect(node.id);
        if (!store.getState().selection.includes(node.id)) return;
      } else if (!state.selection.includes(node.id)) {
        state.select([node.id]);
      }
      const after = store.getState();
      const selected = activeNodes(after).filter((n) => after.selection.includes(n.id) && !n.locked);
      if (selected.length === 0) return;
      const box = boundsOf(selected.map(geomOf));
      beginDrag(e, {
        mode: "move",
        members: selected,
        originBox: { x: box.x, y: box.y, width: box.width, height: box.height },
      });
    },
    // stable: every mutable input is read through the store imperatively
     
    [store, geomOf, toPage],
  );

  const onHandlePointerDown = (e: React.PointerEvent, handle: string) => {
    e.stopPropagation();
    const state = store.getState();
    const selected = activeNodes(state).filter((n) => state.selection.includes(n.id) && !n.locked);
    if (selected.length === 0) return;
    const box = boundsOf(selected.map(geomOf));
    beginDrag(e, {
      mode: "resize",
      handle,
      members: selected,
      originBox: { x: box.x, y: box.y, width: box.width, height: box.height },
    });
  };

  const onSurfacePointerDown = (e: React.PointerEvent) => {
    if (store.getState().preview) return;
    if (e.button === 1 || spaceDownRef.current) {
      beginDrag(e, { mode: "pan" });
      return;
    }
    if (e.button !== 0) return;
    const state = store.getState();
    if (!e.shiftKey) state.clearSelection();
    const page = toPage(e.clientX, e.clientY);
    beginDrag(e, { mode: "marquee", originBox: { x: page.x, y: page.y, width: 0, height: 0 } });
  };

  /* Global move/up — the session's pointer never escapes us. */
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const state = store.getState();
      const dx = (e.clientX - drag.startClientX) / state.zoom;
      const dy = (e.clientY - drag.startClientY) / state.zoom;

      if (drag.mode === "pan") {
        state.setPan(state.pan.x + e.movementX, state.pan.y + e.movementY);
        return;
      }

      if (drag.mode === "marquee") {
        const start = { x: drag.originBox.x, y: drag.originBox.y };
        const box = {
          x: Math.min(start.x, start.x + dx),
          y: Math.min(start.y, start.y + dy),
          width: Math.abs(dx),
          height: Math.abs(dy),
        };
        marqueeRef.current = box;
        setMarquee(box);
        return;
      }

      if (drag.mode === "move") {
        const others = activeNodes(state).filter(
          (n) => !drag.members.some((m) => m.id === n.id) && !n.hidden,
        );
        const candidate = {
          x: drag.originBox.x + dx,
          y: drag.originBox.y + dy,
          width: drag.originBox.width,
          height: drag.originBox.height,
        };
        const snap = applySnap(candidate, others, canvas, {
          snapToGrid: state.snapToGrid,
        });
        const adjX = snap.box.x - drag.originBox.x;
        const adjY = snap.box.y - drag.originBox.y;
        const next: Record<string, Geom> = {};
        for (const m of drag.members) {
          const g = geomOf(m);
          next[m.id] = {
            x: m.x + adjX,
            y: m.y + adjY,
            width: g.width,
            height: g.height,
          };
        }
        setLive(next);
        liveRef.current = next;
        setGuides({ v: snap.vGuides, h: snap.hGuides });
        return;
      }

      if (drag.mode === "resize" && drag.handle) {
        const resized = clampToPage(
          resizeBox(drag.originBox, drag.handle, dx, dy),
          canvas,
        );
        let next: Record<string, Geom>;
        if (drag.members.length === 1) {
          next = { [drag.members[0].id]: resized };
        } else {
          const scaled = scaleIntoBounds(drag.members, resized);
          next = {};
          drag.members.forEach((m, i) => {
            next[m.id] = scaled[i];
          });
        }
        setLive(next);
        liveRef.current = next;
        setGuides({ v: [], h: [] });
        return;
      }
    };

    const onUp = () => {
      const drag = dragRef.current;
      if (!drag) return;
      const state = store.getState();
      const currentLive = liveRef.current;

      if (drag.mode === "marquee" && marqueeRef.current) {
        const rect = marqueeRef.current;
        const hit = activeNodes(state).filter(
          (n) => !n.hidden && boxesIntersect(rect, n),
        );
        if (hit.length > 0) {
          const ids = hit.map((n) => n.id);
          state.select([...new Set([...state.selection, ...ids])]);
        }
      } else if ((drag.mode === "move" || drag.mode === "resize") && currentLive) {
        if (drag.mode === "move") {
          const patches = drag.members.map((m) => {
            const g = currentLive[m.id];
            return { id: m.id, x: g.x, y: g.y };
          });
          if (patches.some((p, i) => p.x !== drag.members[i].x || p.y !== drag.members[i].y)) {
            state.moveNodes(patches);
          }
        } else {
          const patches = drag.members.map((m) => {
            const g = currentLive[m.id];
            return {
              id: m.id,
              x: g.x,
              y: g.y,
              width: g.width ?? m.width,
              height: g.height ?? m.height,
            };
          });
          state.geometryNodes(patches);
        }
      }

      dragRef.current = null;
      liveRef.current = null;
      marqueeRef.current = null;
      setLive(null);
      setGuides({ v: [], h: [] });
      setMarquee(null);
      // the interaction released — the cull window may breathe again
      dragHeldRef.current = false;
      setDragHeld(false);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [canvas, store, geomOf]);

  /* ---- double-click: enter text, or reach inside a group ---- */
  const onNodeDoubleClick = useCallback(
    (e: React.MouseEvent, node: CanvasNode) => {
      e.stopPropagation();
      const state = store.getState();
      if (node.kind === "title" || node.kind === "subtitle" || node.kind === "text" || node.kind === "insight" || node.kind === "metric") {
        if (!node.locked) {
          state.setEditingText(node.id);
          return;
        }
      }
      if (node.groupId) state.selectDeep(node.id);
    },
    [store],
  );

  /* ---- phase 12 · the keyboard's reach into an element ---- */
  const onNodeKeyDown = useCallback(
    (e: React.KeyboardEvent, node: CanvasNode) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault(); // the key selects; it never scrolls the page
      e.stopPropagation();
      const state = store.getState();
      if (e.shiftKey) state.toggleSelect(node.id);
      else state.select([node.id]);
    },
    [store],
  );

  const onSurfaceDoubleClick = () => {
    store.getState().clearSelection();
  };

  /* ---- drops from the elements library ---- */
  const onDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes("application/x-atelier-element")) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    }
  };

  const onDrop = (e: React.DragEvent) => {
    const raw = e.dataTransfer.getData("application/x-atelier-element");
    if (!raw) return;
    e.preventDefault();
    try {
      const payload = JSON.parse(raw) as { kind: string; variant?: string };
      const page = toPage(e.clientX, e.clientY);
      store
        .getState()
        .addElementAt(payload.kind as never, payload.variant, { x: page.x - 12, y: page.y - 12 });
    } catch {
      /* an imperfect payload is ignored with grace */
    }
  };

  /* ---- filters in force on this page (controls, cross-filters, scopes) ---- */
  const pageFilters = useEffectiveFilters(activePage);

  /* ---- selection chrome geometry ---- */
  const selectedNodes = nodes.filter((n) => selection.includes(n.id));
  const selectionBox =
    selectedNodes.length > 0 ? boundsOf(selectedNodes.map(geomOf)) : null;
  const groupOnly =
    selectedNodes.length === 1 && selectedNodes[0].groupId !== null && selectedNodes[0].groupId !== undefined;
  const resizeHandles =
    selectedNodes.length === 1 && !groupOnly
      ? HANDLES
      : selectedNodes.length > 0
        ? (["nw", "ne", "sw", "se"] as const)
        : [];
  const anyLocked = selectedNodes.some((n) => n.locked);

  if (!doc) return null;

  return (
    <div
      ref={viewportRef}
      className={cn(
        "relative h-full w-full overflow-hidden bg-background",
        spaceDown && "cursor-grab",
        dragHeld && "cursor-grabbing",
      )}
      onPointerDown={onSurfacePointerDown}
      onDoubleClick={onSurfaceDoubleClick}
      onDragOver={onDragOver}
      onDrop={onDrop}
      role="application"
      aria-label="Dashboard design canvas"
    >
      <div
        className="absolute left-0 top-0"
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: "0 0",
        }}
      >
        {/* The page frame — the artboard proper */}
        <div
          ref={pageRef}
          data-page-frame
          className="relative"
          style={{
            width: canvas.width,
            height: canvas.height,
            ...background,
            boxShadow: paper.dark
              ? "0 24px 64px -32px rgba(0,0,0,0.9)"
              : "0 24px 64px -32px rgba(32,36,31,0.45)",
          }}
        >
          {/* corner registration marks, like a fine print */}
          <span aria-hidden className="absolute left-3 top-3 size-1.5 border-l border-t" style={{ borderColor: paper.sub, opacity: 0.3 }} />
          <span aria-hidden className="absolute right-3 top-3 size-1.5 border-r border-t" style={{ borderColor: paper.sub, opacity: 0.3 }} />
          <span aria-hidden className="absolute bottom-3 left-3 size-1.5 border-b border-l" style={{ borderColor: paper.sub, opacity: 0.3 }} />
          <span aria-hidden className="absolute bottom-3 right-3 size-1.5 border-b border-r" style={{ borderColor: paper.sub, opacity: 0.3 }} />

          {/* the elements, in document (z) order — phase 12: frames */}
          {visibleNodes.map((node) => {
            if (node.hidden) return null;
            const g = geomOf(node);
            return (
              <CanvasNodeFrame
                key={node.id}
                node={node}
                x={g.x}
                y={g.y}
                width={g.width}
                height={g.height}
                paper={paper}
                theme={paper.theme}
                datasets={datasets}
                filters={pageFilters}
                interactive={!preview && !presentation}
                onPointerDown={onNodePointerDown}
                onDoubleClick={onNodeDoubleClick}
                onKeyDown={onNodeKeyDown}
              />
            );
          })}

          {/* empty page whisper */}
          {nodes.length === 0 ? (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 text-center">
              <p className="font-display text-[22px] font-semibold" style={{ color: paper.ink }}>
                An empty page
              </p>
              <p className="max-w-[380px] text-[12px] leading-relaxed" style={{ color: paper.sub }}>
                Drag any element from the library — a chart, a KPI card, a
                line of text — and Atelier wires it to your data the moment
                it lands.
              </p>
            </div>
          ) : null}

          {/* alignment guides — gold, whisper-thin */}
          {guides.v.map((g, i) => (
            <div
              key={`v${i}`}
              aria-hidden
              className="pointer-events-none absolute top-0"
              style={{
                left: g.pos,
                width: 1 / zoom,
                height: canvas.height,
                backgroundColor: paper.goldRule,
              }}
            />
          ))}
          {guides.h.map((g, i) => (
            <div
              key={`h${i}`}
              aria-hidden
              className="pointer-events-none absolute left-0"
              style={{
                top: g.pos,
                height: 1 / zoom,
                width: canvas.width,
                backgroundColor: paper.goldRule,
              }}
            />
          ))}

          {/* marquee */}
          {marquee ? (
            <div
              aria-hidden
              className="pointer-events-none absolute border"
              style={{
                left: marquee.x,
                top: marquee.y,
                width: marquee.width,
                height: marquee.height,
                borderWidth: 1 / zoom,
                borderColor: paper.goldText,
                borderStyle: "dashed",
              }}
            />
          ) : null}

          {/* selection chrome */}
          {selectionBox ? (
            <div
              aria-hidden
              className="pointer-events-none absolute"
              style={{
                left: selectionBox.x,
                top: selectionBox.y,
                width: selectionBox.width,
                height: selectionBox.height,
                outline: `${1.5 / zoom}px solid ${paper.goldText}`,
                outlineOffset: 2 / zoom,
              }}
            >
              {anyLocked ? (
                <span
                  className="absolute"
                  style={{
                    right: 4 / zoom,
                    top: -10 / zoom,
                    fontSize: 8 / zoom,
                    color: paper.sub,
                  }}
                >
                  locked
                </span>
              ) : null}
              {resizeHandles.map((h) => {
                const size = 9 / zoom;
                const pos: React.CSSProperties = { position: "absolute", width: size, height: size };
                if (h.includes("n")) pos.top = -size / 2;
                if (h.includes("s")) pos.bottom = -size / 2;
                if (h.includes("w")) pos.left = -size / 2;
                if (h.includes("e")) pos.right = -size / 2;
                if (h === "n" || h === "s") {
                  pos.left = `calc(50% - ${size / 2}px)`;
                }
                if (h === "e" || h === "w") {
                  pos.top = `calc(50% - ${size / 2}px)`;
                }
                return (
                  <span
                    key={h}
                    className="pointer-events-auto rounded-[2px] border"
                    style={{
                      ...pos,
                      backgroundColor: "#fffdf6",
                      borderColor: paper.goldText,
                      borderWidth: 1.25 / zoom,
                      cursor: `${h}-resize`,
                      touchAction: "none",
                    }}
                    onPointerDown={(e) => onHandlePointerDown(e, h)}
                  />
                );
              })}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
