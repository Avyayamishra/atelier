"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useTheme } from "next-themes";
import { ChevronLeft, ChevronRight, Printer, X } from "lucide-react";

import { NodeContent } from "./node-content";
import { FilterBar } from "./filter-bar";
import { paperForCanvas, canvasBackgroundCss } from "@/engines/theme/resolve";
import type { CanvasNode } from "@/engines/editor/types";
import { useDesignStore } from "@/stores/use-design-store";
import { useEditorStore } from "@/stores/use-editor-store";
import { useEffectiveFilters } from "@/hooks/use-effective-filters";
import { fadeRise } from "@/components/motion";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * ATELIER — PREVIEW MODE
 *
 * The board as its readers will receive it: chrome aside, filters live,
 * pages turned by hand. Escape returns to the studio; the printer icon
 * hands the page to the browser's dialogue (and from there, to PDF).
 */

export function PreviewOverlay() {
  const preview = useDesignStore((s) => s.preview);
  const setPreview = useDesignStore((s) => s.setPreview);
  const doc = useDesignStore((s) => s.doc);
  const canvas = useDesignStore((s) => s.canvas);
  const datasets = useEditorStore((s) => s.datasets);
  const { resolvedTheme } = useTheme();

  const [pageIndex, setPageIndex] = useState(() => useDesignStore.getState().activePage);
  const [wasOpen, setWasOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [frameWidth, setFrameWidth] = useState(0);

  // Render-phase adjustment: entering preview resets to the studio's page.
  if (preview && !wasOpen) {
    setWasOpen(true);
    setPageIndex(useDesignStore.getState().activePage);
  }
  if (!preview && wasOpen) {
    setWasOpen(false);
  }

  const paper = paperForCanvas(canvas, resolvedTheme === "dark" ? "dark" : "light");

  // Filters in force while this page reads — controls and cross-filters,
  // page-scoped or board-wide, exactly as the studio computes them.
  const filters = useEffectiveFilters(pageIndex);

  useEffect(() => {
    if (!preview) return;
    const el = wrapRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      setFrameWidth(entries[0]?.contentRect.width ?? 0);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [preview]);

  if (!preview || !doc) return null;

  const page = doc.pages[Math.min(pageIndex, doc.pages.length - 1)];
  const nodes = page.nodes;

  const scale = frameWidth > 0 ? Math.min(1, (frameWidth - 48) / canvas.width) : 1;

  return (
    <AnimatePresence>
      <motion.div
        key="preview"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.28 }}
        className="print-root fixed inset-0 z-40 flex flex-col bg-background"
        role="dialog"
        aria-label="Dashboard preview"
      >
        {/* reading-room controls */}
        <div className="print-hide flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <p className="eyebrow shrink-0">Preview</p>
            <span className="hidden h-3 w-px bg-border sm:block" aria-hidden />
            <p className="truncate text-[11px] text-muted-foreground">
              {doc.title}
              {doc.pages.length > 1 ? ` · ${page.name}` : ""}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {doc.pages.length > 1 ? (
              <>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Previous page"
                  disabled={pageIndex === 0}
                  onClick={() => setPageIndex((i) => Math.max(0, i - 1))}
                >
                  <ChevronLeft className="size-4" />
                </Button>
                <span className="text-[11px] tabular text-muted-foreground">
                  {pageIndex + 1} / {doc.pages.length}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Next page"
                  disabled={pageIndex >= doc.pages.length - 1}
                  onClick={() => setPageIndex((i) => Math.min(doc.pages.length - 1, i + 1))}
                >
                  <ChevronRight className="size-4" />
                </Button>
              </>
            ) : null}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Print" onClick={() => window.print()}>
                  <Printer className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>
                Print · save as PDF
              </TooltipContent>
            </Tooltip>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Exit preview"
              onClick={() => setPreview(false)}
            >
              <X className="size-4" />
            </Button>
          </div>
        </div>

        {/* the filters in force, filed as chips the reader can remove */}
        <FilterBar variant="preview" />

        {/* the page itself */}
        <div ref={wrapRef} className="flex min-h-0 flex-1 items-start justify-center overflow-auto p-6">
          <motion.div
            variants={fadeRise}
            initial="hidden"
            animate="visible"
            className="relative w-full"
            style={{ height: canvas.height * scale }}
          >
            <div
              data-preview-page
              className="absolute left-0 top-0 origin-top-left overflow-hidden rounded-lg border shadow-card"
              style={{
                width: canvas.width,
                height: canvas.height,
                transform: `scale(${scale})`,
                borderColor: paper.cardBorder,
                ...canvasBackgroundCss(paper, false),
              }}
            >
              {nodes
                .filter((n) => !n.hidden)
                .map((node: CanvasNode) => (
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
          </motion.div>
        </div>

        <p className="print-hide hidden pb-3 text-center text-[10.5px] text-muted-foreground sm:block">
          Esc returns to the studio · click a value to filter the board · click a period to drill
        </p>
      </motion.div>
    </AnimatePresence>
  );
}
