"use client";

import { useEffect } from "react";
import { SlidersHorizontal } from "lucide-react";

import { DesignCanvas } from "./design-canvas";
import { FilterBar } from "./filter-bar";
import { PagesBar } from "./pages-bar";
import { PreviewOverlay } from "./preview-overlay";
import { ShortcutsHelp, useDesignShortcuts } from "./shortcuts";
import { PropertiesPanel } from "./properties-panel";
import { ExportStage } from "@/components/workspace/export-stage";
import { useDesignStore } from "@/stores/use-design-store";
import { useEditorStore } from "@/stores/use-editor-store";

/**
 * ATELIER — THE DESIGN EDITOR
 *
 * The studio proper: the infinite canvas above, the pages bar below,
 * the preview room and the shortcuts card close at hand. The session
 * opens from the project's dashboard document the moment one exists,
 * and re-opens freshly whenever the generator composes a new board.
 *
 * Phase 7 seats the filter bar between the room and the canvas: the
 * board's active filters — set by controls or cross-filtered by chart
 * clicks — always in sight, always one reset away.
 */

export function DesignEditor() {
  const project = useEditorStore((s) => s.project);
  const dashboard = useEditorStore((s) => s.dashboard);

  useDesignShortcuts();

  /* ---- session lifecycle ---- */
  useEffect(() => {
    if (!project || !dashboard) return;
    const design = useDesignStore.getState();
    const sameBoard = design.doc && design.doc.generatedAt === dashboard.generatedAt;
    if (!sameBoard) {
      if (design.doc) design.syncFromGeneration(dashboard, project.canvas);
      else design.openSession(project, dashboard, project.canvas);
    }
  }, [project?.id, dashboard?.generatedAt, dashboard]);

  /* ---- the board is re-fitted whenever the page size changes ---- */
  useEffect(() => {
    useDesignStore.getState().requestFit();
  }, [project?.canvas.width, project?.canvas.height]);

  /* ---- phase 12 — the last-second safety net ---- */
  useEffect(() => {
    const onBeforeUnload = (): void => {
      // Best effort, in order of reliability: the synchronous journal
      // mirror (localStorage) always lands; the IndexedDB journal and
      // the debounced save usually do. The recovery banner settles it
      // all on the next visit.
      const design = useDesignStore.getState();
      if (design.doc && design.saveState !== "saved") {
        design.flushRecoveryNow();
        void design.persistNow().catch(() => undefined);
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <FilterBar />
      <main className="relative min-h-0 flex-1">
        <DesignCanvas />
      </main>
      <PagesBar />
      <PreviewOverlay />
      <ShortcutsHelp />

      {/* Mobile: the properties panel travels as an overlay */}
      <MobileProperties />

      {/* The quiet room pages dress in before their export portraits */}
      <ExportStage />
    </div>
  );
}

function MobileProperties() {
  return (
    <button
      type="button"
      aria-label="Element properties"
      onClick={() => useDesignStore.getState().setMobilePropertiesOpen(true)}
      className="fixed bottom-16 right-4 z-20 flex size-11 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-card transition-transform hover:scale-105 active:scale-95 lg:hidden"
    >
      <SlidersHorizontal className="size-4" />
    </button>
  );
}
