"use client";

/**
 * ATELIER — PRESENTATION MODE
 *
 * The board taken to the podium: full-screen, one page per slide, the
 * studio chrome left behind. Arrow keys turn the slides; the gold thread
 * beneath keeps the place. And when the reader wants paper, the same
 * room files every page — a print-friendly layout, one sheet per page,
 * scaled to the paper — through the browser's own dialogue (and from
 * there, to PDF).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useTheme } from "next-themes";
import { ChevronLeft, ChevronRight, Maximize, Minimize, Printer, X } from "lucide-react";

import { NodeContent } from "@/components/editor/node-content";
import { paperForCanvas, canvasBackgroundCss } from "@/engines/theme/resolve";
import type { ResolvedTheme } from "@/engines/theme/types";
import type { PaperPalette } from "@/components/workspace/paper";
import type { CanvasNode } from "@/engines/editor/types";
import type { DatasetRecord } from "@/lib/projects/types";
import type { RowFilter } from "@/engines/viz/filters";
import { useAppStore } from "@/stores/use-app-store";
import { useDesignStore } from "@/stores/use-design-store";
import { useEditorStore } from "@/stores/use-editor-store";
import { effectiveFilters } from "@/engines/viz/filters";
import { luxeEase } from "@/components/motion";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** Printable width of an A4 landscape sheet at CSS resolution, minus breathing room. */
const PRINTABLE_WIDTH_PX = 1000;

export function PresentationOverlay() {
  const presentation = useAppStore((s) => s.presentation);
  const autoPrint = useAppStore((s) => s.presentationAutoPrint);
  const endPresentation = useAppStore((s) => s.endPresentation);

  const doc = useDesignStore((s) => s.doc);
  const canvas = useDesignStore((s) => s.canvas);
  const datasets = useEditorStore((s) => s.datasets);
  const { resolvedTheme } = useTheme();

  const [slide, setSlide] = useState(0);
  const [printMode, setPrintMode] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [wasOpen, setWasOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [frameWidth, setFrameWidth] = useState(0);

  /* Reset to the studio's page each time the podium is taken — a
     render-phase adjustment, not an effect, so the first slide is right
     before a single pixel lands. */
  if (presentation && !wasOpen) {
    setWasOpen(true);
    setSlide(Math.min(useDesignStore.getState().activePage, (doc?.pages.length ?? 1) - 1));
  }
  if (!presentation && wasOpen) {
    setWasOpen(false);
    setPrintMode(false);
  }

  /* Fullscreen is requested (and relinquished) politely — it can fail in
     embedded contexts, and the show goes on regardless. */
  useEffect(() => {
    if (!presentation) return;
    if (document.fullscreenElement) return;
    document.documentElement.requestFullscreen?.().then(
      () => setFullscreen(true),
      () => undefined,
    );
    const onFsChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => undefined);
      }
    };
  }, [presentation]);

  const exitPresentation = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => undefined);
    }
    endPresentation();
  }, [endPresentation]);

  /* The keyboard turns the slides. */
  useEffect(() => {
    if (!presentation) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        exitPresentation();
      } else if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") {
        e.preventDefault();
        setSlide((i) => Math.min((doc?.pages.length ?? 1) - 1, i + 1));
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        setSlide((i) => Math.max(0, i - 1));
      } else if (e.key === "Home") {
        setSlide(0);
      } else if (e.key === "End") {
        setSlide((doc?.pages.length ?? 1) - 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [presentation, doc?.pages.length, exitPresentation]);

  /* The print-all flow: mount every page as a print sheet, let the charts
     settle, hand the stack to the browser, then leave the podium. */
  useEffect(() => {
    if (!presentation || !autoPrint) return;
    let cancelled = false;
    const printTimers: number[] = [];
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setPrintMode(true);
      printTimers.push(
        window.setTimeout(() => {
          if (cancelled) return;
          window.print();
          printTimers.push(
            window.setTimeout(() => {
              if (!cancelled) exitPresentation();
            }, 400),
          );
        }, 1100),
      );
    }, 350);
    printTimers.push(timer);

    const onAfterPrint = () => {
      if (!cancelled) exitPresentation();
    };
    window.addEventListener("afterprint", onAfterPrint);
    return () => {
      cancelled = true;
      for (const t of printTimers) clearTimeout(t);
      window.removeEventListener("afterprint", onAfterPrint);
      setPrintMode(false);
    };
  }, [presentation, autoPrint, exitPresentation]);

  /* Slide fit. */
  useEffect(() => {
    if (!presentation) return;
    const el = wrapRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      setFrameWidth(entries[0]?.contentRect.width ?? 0);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [presentation]);

  if (!presentation || !doc) return null;

  const room = resolvedTheme === "dark" ? "dark" : "light";
  const paper = paperForCanvas(canvas, room);
  const pages = doc.pages;
  const pageIndex = Math.min(slide, pages.length - 1);
  const page = pages[pageIndex];
  const nodes = page.nodes;

  const scale = frameWidth > 0 ? Math.min(1, (frameWidth - 24) / canvas.width) : 1;
  const printScale = Math.min(1, PRINTABLE_WIDTH_PX / canvas.width);

  return (
    <div
      className="print-root fixed inset-0 z-50 flex flex-col bg-background"
      role="dialog"
      aria-label="Dashboard presentation"
    >
      {/* the podium's quiet instruments */}
      <div className="print-hide flex h-12 shrink-0 items-center justify-between px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <p className="eyebrow shrink-0">Presenting</p>
          <span className="hidden h-3 w-px bg-border sm:block" aria-hidden />
          <p className="truncate text-[11px] text-muted-foreground">
            {doc.title}
            {pages.length > 1 ? ` · ${page.name}` : ""}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label={fullscreen ? "Leave full screen" : "Full screen"}
                onClick={() => {
                  if (document.fullscreenElement) {
                    document.exitFullscreen?.().catch(() => undefined);
                  } else {
                    document.documentElement.requestFullscreen?.().catch(() => undefined);
                  }
                }}
              >
                {fullscreen ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>Full screen</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Print all pages"
                onClick={() => {
                  setPrintMode(true);
                  setTimeout(() => {
                    window.print();
                    setTimeout(() => setPrintMode(false), 600);
                  }, 1100);
                }}
              >
                <Printer className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>Print · all pages</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="End the presentation" onClick={exitPresentation}>
                <X className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>End · Esc</TooltipContent>
          </Tooltip>
        </div>
      </div>

      {/* the slide itself */}
      <div ref={wrapRef} className="print-hide relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={page.id}
            initial={{ opacity: 0, x: 28 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            transition={{ duration: 0.34, ease: luxeEase }}
            className="relative"
            style={{ width: canvas.width * scale, height: canvas.height * scale }}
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
              <SlideNodes
                nodes={nodes}
                paper={paper}
                theme={paper.theme ?? null}
                datasets={datasets}
                pageIndex={pageIndex}
              />
            </div>
          </motion.div>
        </AnimatePresence>

        {/* click zones — the edges turn the slides */}
        {pages.length > 1 ? (
          <>
            <button
              type="button"
              aria-label="Previous slide"
              className="absolute left-0 top-0 h-full w-[14%] cursor-w-resize"
              onClick={() => setSlide((i) => Math.max(0, i - 1))}
            />
            <button
              type="button"
              aria-label="Next slide"
              className="absolute right-0 top-0 h-full w-[14%] cursor-e-resize"
              onClick={() => setSlide((i) => Math.min(pages.length - 1, i + 1))}
            />
          </>
        ) : null}
      </div>

      {/* the gold thread — progress and place */}
      {pages.length > 1 ? (
        <div className="print-hide flex h-14 shrink-0 items-center justify-center gap-4 px-6">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Previous slide"
            disabled={slide === 0}
            onClick={() => setSlide((i) => Math.max(0, i - 1))}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <div className="flex items-center gap-1.5" role="tablist" aria-label="Slides">
            {pages.map((p, i) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={i === slide}
                aria-label={`Slide ${i + 1} — ${p.name}`}
                onClick={() => setSlide(i)}
                className="group relative flex h-3 items-center"
              >
                <span
                  className={`h-[3px] rounded-full transition-all duration-300 ${
                    i === slide ? "w-6 bg-gold-strong" : "w-3 bg-border group-hover:bg-muted-foreground/40"
                  }`}
                />
              </button>
            ))}
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Next slide"
            disabled={slide >= pages.length - 1}
            onClick={() => setSlide((i) => Math.min(pages.length - 1, i + 1))}
          >
            <ChevronRight className="size-4" />
          </Button>
          <span className="ml-2 text-[11px] tabular text-muted-foreground">
            {slide + 1} / {pages.length}
          </span>
        </div>
      ) : (
        <div className="print-hide h-8 shrink-0" />
      )}

      <p className="print-hide hidden pb-3 text-center text-[10.5px] text-muted-foreground sm:block">
        &#8592; &#8594; to turn · click the edges · Esc to return to the studio
      </p>

      {/* The print stack — one sheet per page, scaled to the paper. */}
      {printMode ? (
        <div className="print-stack">
          {pages.map((p, i) => (
            <div
              key={p.id}
              className="print-sheet"
              style={{ width: canvas.width * printScale, height: canvas.height * printScale }}
            >
              <div
                data-print-page
                className="print-page-board"
                style={{
                  width: canvas.width,
                  height: canvas.height,
                  transform: `scale(${printScale})`,
                  transformOrigin: "top left",
                  ...canvasBackgroundCss(paper, false),
                }}
              >
                <SlideNodes
                  nodes={p.nodes}
                  paper={paper}
                  theme={paper.theme ?? null}
                  datasets={datasets}
                  pageIndex={i}
                />
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** One slide's nodes — the shared body of the slide and the print sheet. */
function SlideNodes({
  nodes,
  paper,
  theme,
  datasets,
  pageIndex,
}: {
  nodes: CanvasNode[];
  paper: PaperPalette;
  theme: ResolvedTheme | null;
  datasets: DatasetRecord[];
  pageIndex: number;
}) {
  const doc = useDesignStore((s) => s.doc);
  const filterState = useDesignStore((s) => s.filterState);
  if (!doc) return null;
  const filters: RowFilter[] = effectiveFilters(doc, filterState, pageIndex);
  return (
    <>
      {nodes
        .filter((n) => !n.hidden)
        .map((node: CanvasNode) => (
          <div
            key={node.id}
            className="absolute"
            style={{ left: node.x, top: node.y, width: node.width, height: node.height }}
          >
            <NodeContent
              node={node}
              paper={paper}
              theme={theme}
              datasets={datasets}
              filters={filters}
              mode="preview"
            />
          </div>
        ))}
    </>
  );
}
