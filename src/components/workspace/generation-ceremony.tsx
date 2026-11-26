"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Check, Loader2 } from "lucide-react";

import { Monogram } from "@/components/brand/monogram";
import { luxeEase } from "@/components/motion";
import { useEditorStore } from "@/stores/use-editor-store";
import { cn } from "@/lib/utils";

/**
 * The generation ceremony — a quiet, staged account of what the
 * composer is actually doing. The steps are the real pipeline (the
 * deterministic study, KPI selection, comparison discovery, chart
 * composition, naming and arrangement); the pacing lets the eye follow
 * the craft. Nothing here is theatre that isn't happening.
 */
export function GenerationCeremony() {
  const generation = useEditorStore((s) => s.generation);
  if (!generation.active) return null;

  return (
    <AnimatePresence>
      <motion.div
        key="ceremony"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.25, ease: luxeEase }}
        className="absolute inset-0 z-40 flex items-center justify-center bg-background/70 p-6 backdrop-blur-[3px]"
        role="status"
        aria-live="polite"
        aria-label="Generating your dashboard"
      >
        <motion.div
          initial={{ opacity: 0, y: 14, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.4, ease: luxeEase }}
          className="w-full max-w-sm rounded-lg border border-border bg-card p-6 shadow-card"
        >
          <div className="flex items-center gap-3.5">
            <div className="relative">
              <Monogram size={34} className="text-foreground/80" />
              <motion.span
                aria-hidden
                className="absolute inset-0 rounded-full border border-gold/30"
                animate={{ scale: [1, 1.25, 1], opacity: [0.7, 0, 0.7] }}
                transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
              />
            </div>
            <div className="min-w-0">
              <p className="eyebrow">Atelier is composing</p>
              <h3 className="mt-1 font-display text-lg font-semibold leading-none">
                Your dashboard
              </h3>
            </div>
          </div>

          <ul className="mt-5 space-y-2.5">
            {generation.stages.map((stage, i) => {
              const done = i < generation.stage;
              const inProgress = i === generation.stage;
              return (
                <li key={stage} className="flex items-center gap-3">
                  <span className="flex size-5 shrink-0 items-center justify-center">
                    {done ? (
                      <motion.span
                        initial={{ scale: 0.6, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        transition={{ duration: 0.25, ease: luxeEase }}
                      >
                        <Check className="size-3.5 text-chart-1" aria-hidden />
                      </motion.span>
                    ) : inProgress ? (
                      <Loader2 className="size-3.5 animate-spin text-gold" aria-hidden />
                    ) : (
                      <span
                        aria-hidden
                        className="size-1.5 rounded-full bg-muted-foreground/25"
                      />
                    )}
                  </span>
                  <span
                    className={cn(
                      "text-[12px] leading-tight",
                      done
                        ? "text-foreground/75"
                        : inProgress
                          ? "font-medium text-foreground"
                          : "text-muted-foreground/60"
                    )}
                  >
                    {stage}
                  </span>
                </li>
              );
            })}
          </ul>

          {generation.detail ? (
            <p className="mt-5 border-t border-border pt-3.5 text-[10.5px] tabular leading-relaxed text-muted-foreground">
              {generation.detail}
            </p>
          ) : (
            <p className="mt-5 border-t border-border pt-3.5 text-[10.5px] leading-relaxed text-muted-foreground/70">
              Deterministic statistics, composed on this device. The language
              model only names the result.
            </p>
          )}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
