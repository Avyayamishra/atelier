"use client";

import { useEffect } from "react";
import { motion } from "framer-motion";
import { useTheme } from "next-themes";
import { Sparkles } from "lucide-react";

import { Monogram } from "@/components/brand/monogram";
import { fadeRise } from "@/components/motion";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useEditorStore } from "@/stores/use-editor-store";
import { paperForCanvas } from "@/engines/theme/resolve";

/**
 * The invitation — phase 3's signature moment. After import, the empty
 * artboard becomes the generator's foyer: the dataset is ready, its
 * census is stated plainly, a recommended dashboard is proposed (named
 * by the advisory interpreter, with a deterministic title standing in
 * until it replies), and one button composes the whole board.
 */
export function GenerateCard() {
  const { resolvedTheme } = useTheme();
  const project = useEditorStore((s) => s.project);
  const datasets = useEditorStore((s) => s.datasets);
  const activeDatasetId = useEditorStore((s) => s.activeDatasetId);
  const insights = useEditorStore((s) => s.insights);
  const insightsState = useEditorStore((s) => s.insightsState);
  const briefs = useEditorStore((s) => s.briefs);
  const briefState = useEditorStore((s) => s.briefState);
  const ensureBrief = useEditorStore((s) => s.ensureBrief);
  const generate = useEditorStore((s) => s.generateDashboard);
  const generation = useEditorStore((s) => s.generation);

  const dataset = datasets.find((d) => d.id === activeDatasetId) ?? null;
  const brief = activeDatasetId ? briefs[activeDatasetId] : undefined;

  // Ask the interpreter to name the recommendation (deterministic title
  // shows instantly; the AI title refines it when it arrives).
  useEffect(() => {
    if (!dataset || briefState === "ready" || brief) return;
    void ensureBrief(dataset.id).catch(() => undefined);
  }, [dataset, briefState, brief, ensureBrief]);

  if (!project || !dataset) return null;

  const canvas = project.canvas;
  const paper = paperForCanvas(canvas, resolvedTheme === "dark" ? "dark" : "light");

  const columnCount = dataset.columns.length;
  const dimensionCount =
    (insights?.dimensions.length ?? 0) + (insights?.geography.length ?? 0);
  const measureCount = insights?.measures.length ?? 0;
  const dateCount = insights?.dateColumns.length ?? 0;

  const nothingToCompose =
    insightsState === "ready" &&
    insights !== null &&
    measureCount === 0 &&
    dimensionCount === 0 &&
    dateCount === 0;

  return (
    <motion.div variants={fadeRise} initial="hidden" animate="visible" className="w-full max-w-4xl">
      <div
        role="img"
        aria-label="Empty dashboard canvas awaiting generation"
        className="relative w-full overflow-hidden rounded-lg border shadow-card"
        style={{
          aspectRatio: `${canvas.width} / ${canvas.height}`,
          backgroundColor: paper.bg,
          borderColor: paper.cardBorder,
          backgroundImage: canvas.showGrid
            ? `radial-gradient(${paper.dot} 1px, transparent 1px)`
            : undefined,
          backgroundSize: canvas.showGrid ? "24px 24px" : undefined,
        }}
      >
        {/* Corner registration marks, like a fine print */}
        <span aria-hidden className="absolute left-3 top-3 size-1.5 border-l border-t" style={{ borderColor: paper.sub, opacity: 0.3 }} />
        <span aria-hidden className="absolute right-3 top-3 size-1.5 border-r border-t" style={{ borderColor: paper.sub, opacity: 0.3 }} />
        <span aria-hidden className="absolute bottom-3 left-3 size-1.5 border-b border-l" style={{ borderColor: paper.sub, opacity: 0.3 }} />
        <span aria-hidden className="absolute bottom-3 right-3 size-1.5 border-b border-r" style={{ borderColor: paper.sub, opacity: 0.3 }} />

        <div className="absolute inset-0 flex flex-col items-center justify-center px-8 py-10 text-center sm:px-14">
          <div style={{ color: paper.ink }}>
            <Monogram size={52} />
          </div>

          <span
            className="mt-4 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-[3px] text-[9px] font-medium uppercase tracking-[0.2em]"
            style={{ borderColor: paper.goldRule, color: paper.goldText }}
          >
            <Sparkles className="size-2.5" aria-hidden />
            AI assisted
          </span>

          <h3
            className="mt-4 font-display text-2xl font-semibold tracking-tight md:text-[27px]"
            style={{ color: paper.ink }}
          >
            Generate my dashboard
          </h3>

          {insightsState === "loading" || !insights ? (
            <div className="mt-3 w-full max-w-sm space-y-2">
              <Skeleton className="mx-auto h-3 w-52" style={{ backgroundColor: paper.rowRule }} />
              <Skeleton className="mx-auto h-3 w-40" style={{ backgroundColor: paper.rowRule }} />
            </div>
          ) : nothingToCompose ? (
            <p className="mt-3 max-w-md text-[13px] leading-relaxed" style={{ color: paper.sub }}>
              The study found nothing to compose yet — no numeric measures, no
              sliceable dimensions, no dates. Import a richer file and the
              generator wakes up.
            </p>
          ) : (
            <p className="mt-3 max-w-md text-[13px] leading-relaxed" style={{ color: paper.sub }}>
              Your data is ready. We identified{" "}
              <span className="tabular" style={{ color: paper.ink }}>
                {columnCount} column{columnCount === 1 ? "" : "s"}
              </span>
              {dimensionCount > 0 ? (
                <>
                  ,{" "}
                  <span className="tabular" style={{ color: paper.ink }}>
                    {dimensionCount} dimension{dimensionCount === 1 ? "" : "s"}
                  </span>
                </>
              ) : null}
              {measureCount > 0 ? (
                <>
                  {" "}
                  and{" "}
                  <span className="tabular" style={{ color: paper.ink }}>
                    {measureCount} measure{measureCount === 1 ? "" : "s"}
                  </span>
                </>
              ) : null}
              .
            </p>
          )}

          <div className="mt-7 w-full max-w-md">
            <div className="mx-auto h-px w-24" style={{ backgroundColor: paper.rowRule }} aria-hidden />
            <p
              className="mt-5 text-[10px] font-semibold uppercase tracking-[0.26em]"
              style={{ color: paper.goldText }}
            >
              Recommended dashboard
            </p>

            <div className="mt-2.5 min-h-[64px]">
              {brief ? (
                <motion.div
                  key={`${brief.title}-${brief.aiAssisted}`}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                >
                  <h4
                    className="font-display text-lg font-semibold leading-snug md:text-xl"
                    style={{ color: paper.ink }}
                  >
                    {brief.title}
                  </h4>
                  <p
                    className="mx-auto mt-1.5 max-w-md text-[12.5px] leading-relaxed"
                    style={{ color: paper.sub }}
                  >
                    {brief.subtitle}
                  </p>
                  <p className="mt-2 text-[9.5px] uppercase tracking-[0.18em]" style={{ color: paper.sub, opacity: 0.75 }}>
                    {brief.aiAssisted ? "Named by the interpreter · advisory" : "Deterministic title"}
                  </p>
                </motion.div>
              ) : (
                <div className="mx-auto w-full max-w-sm space-y-2 pt-1">
                  <Skeleton className="mx-auto h-5 w-56" style={{ backgroundColor: paper.rowRule }} />
                  <Skeleton className="mx-auto h-3 w-72" style={{ backgroundColor: paper.rowRule }} />
                  <p className="pt-1.5 text-[10px] italic" style={{ color: paper.sub, opacity: 0.8 }}>
                    The interpreter is naming it — composition itself needs no AI.
                  </p>
                </div>
              )}
            </div>
          </div>

          <Button
            size="lg"
            className="mt-6 gap-2.5 px-7"
            disabled={generation.active || insightsState === "loading" || nothingToCompose}
            onClick={() => void generate()}
          >
            <Sparkles className="size-4" aria-hidden />
            Explore dashboard generation
          </Button>

          <p className="mt-4 max-w-sm text-[10px] leading-relaxed" style={{ color: paper.sub, opacity: 0.8 }}>
            Composed entirely on this device from deterministic statistics — the
            language model only suggests the name, and every element explains
            itself on the board.
          </p>
        </div>
      </div>

      <p className="mt-3 text-center text-[11px] tabular text-muted-foreground">
        {canvas.width} × {canvas.height} · {canvas.background} paper
        {canvas.showGrid ? " · grid on" : ""}
      </p>
    </motion.div>
  );
}
