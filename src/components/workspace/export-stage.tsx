"use client";

/**
 * ATELIER — THE EXPORT STAGE
 *
 * A quiet, off-screen room where pages dress for their portrait: any page
 * of the board can be mounted here at natural size (filters and drill
 * windows folded in exactly as the reader sees them), settle for a beat,
 * and be rasterised — without flashing the studio, without touching the
 * live canvas, and without the preview room having to be open.
 *
 * The stage renders through the very same NodeContent the board uses,
 * so what the export captures is what the board shows.
 */

import { useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";

import { NodeContent } from "@/components/editor/node-content";
import { paperForCanvas, canvasBackgroundCss } from "@/engines/theme/resolve";
import type { CanvasNode } from "@/engines/editor/types";
import { useDesignStore } from "@/stores/use-design-store";
import { useEditorStore } from "@/stores/use-editor-store";
import { effectiveFilters } from "@/engines/viz/filters";

/* ------------------------------------------------------------------ *
 * The stage request bus (module-scope, promise-aware)
 * ------------------------------------------------------------------ */

interface StageRequest {
  page: number;
  token: number;
}

let request: StageRequest = { page: 0, token: 0 };
const listeners = new Set<() => void>();
let renderedResolver: (() => void) | null = null;

function emit(): void {
  for (const listener of listeners) listener();
}

/**
 * Ask the stage to mount one page. Resolves once React has committed the
 * page to the DOM — callers then wait a beat for the charts to settle
 * before rasterising.
 */
export function requestStagePage(page: number): Promise<void> {
  return new Promise<void>((resolve) => {
    renderedResolver = resolve;
    request = { page, token: request.token + 1 };
    emit();
  });
}

/** The element the current stage page lives in (null before mount). */
export function stageElement(): HTMLElement | null {
  return document.querySelector<HTMLElement>("[data-export-page]");
}

/* ------------------------------------------------------------------ *
 * The stage itself
 * ------------------------------------------------------------------ */

export function ExportStage() {
  const doc = useDesignStore((s) => s.doc);
  const canvas = useDesignStore((s) => s.canvas);
  const datasets = useEditorStore((s) => s.datasets);
  const { resolvedTheme } = useTheme();

  const [req, setReq] = useState<StageRequest>(request);
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const listener = () => setReq(request);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    // React has committed this page — unblock the waiting exporter.
    renderedResolver?.();
    renderedResolver = null;
  }, [req.token, req.page]);

  if (!doc) return null;

  const room = resolvedTheme === "dark" ? "dark" : "light";
  const paper = paperForCanvas(canvas, room);
  const page = doc.pages[Math.min(req.page, doc.pages.length - 1)];
  const filters = effectiveFilters(doc, useDesignStore.getState().filterState, req.page);
  const nodes: CanvasNode[] = page?.nodes ?? [];

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed top-0 z-[-1] overflow-hidden"
      style={{ left: -20000, width: canvas.width, height: canvas.height }}
    >
      <div
        ref={hostRef}
        data-export-page
        className="relative overflow-hidden"
        style={{
          width: canvas.width,
          height: canvas.height,
          ...canvasBackgroundCss(paper, false),
        }}
      >
        {nodes
          .filter((n) => !n.hidden)
          .map((node) => (
            <div
              key={node.id}
              className="absolute"
              style={{
                left: node.x,
                top: node.y,
                width: node.width,
                height: node.height,
              }}
            >
              <NodeContent
                node={node}
                paper={paper}
                theme={paper.theme ?? null}
                datasets={datasets}
                filters={filters}
                mode="preview"
              />
            </div>
          ))}
      </div>
    </div>
  );
}
