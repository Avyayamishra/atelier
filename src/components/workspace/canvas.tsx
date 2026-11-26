"use client";

import { GenerationCeremony } from "@/components/workspace/generation-ceremony";
import { GenerateCard } from "@/components/workspace/generate-card";
import { SuggestionCard } from "@/components/workspace/suggestion-card";
import { DesignEditor } from "@/components/editor/design-editor";
import { staggerContainer } from "@/components/motion";
import { useEditorStore } from "@/stores/use-editor-store";
import { motion } from "framer-motion";

/**
 * The dashboard canvas — the design editor's stage. Before generation
 * the board presents the visualization engine's studies (the preview
 * strip) and the generator's invitation on the artboard; once
 * composed, the stage becomes the studio proper — the phase-4 visual
 * editor, canvas and all. The ceremony overlays the room while Atelier
 * works.
 */
export function CanvasStage() {
  const { suggestions, suggestionsState, dashboard, loadState } = useEditorStore();

  return (
    <div className="relative flex h-full flex-col overflow-hidden">
      {/* The ceremony overlays the room while the composer works */}
      <GenerationCeremony />

      {/* Studies in waiting — shown until a board exists */}
      {!dashboard ? (
        <section className="shrink-0 border-b border-border">
          <div className="flex items-end justify-between gap-4 px-5 pt-4">
            <div className="min-w-0">
              <p className="eyebrow">Suggested by Atelier</p>
              <h4 className="mt-1.5 truncate font-display text-lg font-semibold leading-none">
                Studies from your data
              </h4>
            </div>
            <p className="hidden shrink-0 text-[11px] italic text-muted-foreground sm:block">
              Previews — the generator composes these onto the board
            </p>
          </div>

          <div className="relative">
            <div
              role="region"
              aria-label="Suggested visualizations"
              tabIndex={0}
              className="snap-x overflow-x-auto px-5 pb-4 pt-3.5 focus-visible:outline-none"
            >
              {suggestionsState === "loading" ||
              (!suggestions && suggestionsState !== "ready") ? (
                <div className="flex gap-4">
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className="shimmer w-[300px] shrink-0 rounded-lg border border-border bg-card p-4"
                    >
                      <div className="h-2.5 w-24 rounded bg-muted/70" />
                      <div className="mt-3 h-4 w-40 rounded bg-muted/60" />
                      <div className="mt-2 h-2.5 w-52 rounded bg-muted/40" />
                      <div className="mt-4 h-32 w-full rounded bg-muted/30" />
                    </div>
                  ))}
                </div>
              ) : suggestions && suggestions.length > 0 ? (
                <motion.div
                  variants={staggerContainer}
                  initial="hidden"
                  animate="visible"
                  className="flex gap-4"
                >
                  {suggestions.map((rec) => (
                    <SuggestionCard key={rec.id} rec={rec} />
                  ))}
                </motion.div>
              ) : (
                <p className="py-6 text-xs text-muted-foreground">
                  No previews for this dataset yet — richer columns yield richer studies.
                </p>
              )}
            </div>
            {/* A whisper that the studies continue rightward */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-y-0 right-0 w-24 bg-gradient-to-r from-transparent to-background"
            />
          </div>
        </section>
      ) : null}

      {/* The board — invitation before generation, the studio after */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {loadState === "ready" && dashboard ? (
          <DesignEditor />
        ) : (
          <div className="flex min-h-0 flex-1 items-start justify-center overflow-auto p-6 md:p-10">
            <GenerateCard />
          </div>
        )}
      </div>
    </div>
  );
}
