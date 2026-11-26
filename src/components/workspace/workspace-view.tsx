"use client";

import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";

import { Monogram } from "@/components/brand/monogram";
import { AssistantPanel } from "@/components/assistant/assistant-panel";
import { CanvasStage } from "@/components/workspace/canvas";
import { DataPanel } from "@/components/workspace/data-panel";
import { InsightsPanel } from "@/components/workspace/insights-panel";
import { LayoutPanel } from "@/components/workspace/layout-panel";
import { ModelPanel } from "@/components/model/model-panel";
import { PresentationOverlay } from "@/components/workspace/presentation";
import { Rail } from "@/components/workspace/rail";
import { StatusBar } from "@/components/workspace/status-bar";
import { RecoveryBanner } from "@/components/workspace/recovery-banner";
import { WorkspaceTopbar } from "@/components/workspace/workspace-topbar";
import { ThemePanel } from "@/components/theme/theme-panel";
import { ElementsPanel } from "@/components/editor/elements-panel";
import { LayersPanel } from "@/components/editor/layers-panel";
import { PropertiesPanel } from "@/components/editor/properties-panel";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { TooltipProvider } from "@/components/ui/tooltip";
import { luxeEase } from "@/components/motion";
import { useAppStore } from "@/stores/use-app-store";
import { useDesignStore } from "@/stores/use-design-store";
import { useEditorStore } from "@/stores/use-editor-store";

/**
 * ATELIER — THE WORKSPACE
 *
 * The design editor's environment, laid out like a studio: the masthead
 * (toolbar) above; the tool rail, the contextual panel and the properties
 * panel flanking the canvas; the status line beneath. When a board
 * exists, the elements library and layer register join the rail and the
 * properties panel takes the right-hand seat.
 */
export function WorkspaceView() {
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const goHome = useAppStore((s) => s.goHome);
  const { loadProject, unload, panel, setPanel, loadState, dashboard } = useEditorStore();
  const mobilePropertiesOpen = useDesignStore((s) => s.mobilePropertiesOpen);
  const setMobilePropertiesOpen = useDesignStore((s) => s.setMobilePropertiesOpen);

  // Open the project document (persistence layer) whenever the stage
  // is set — the load state lives in the editor store.
  useEffect(() => {
    if (activeProjectId) void loadProject(activeProjectId);
  }, [activeProjectId, loadProject]);

  // Leaving the workspace unloads the document (returns to home view)
  // and closes the design session with it — but a debounced save still
  // pending is flushed first (phase 12: no edit is dropped on the door).
  useEffect(
    () => () => {
      const design = useDesignStore.getState();
      if (design.doc && design.saveState !== "saved") {
        design.flushRecoveryNow();
        void design.persistNow().catch(() => undefined);
      }
      unload();
      useDesignStore.getState().closeSession();
    },
    [unload],
  );

  const panelNode =
    panel === "assistant" ? (
      <AssistantPanel />
    ) : panel === "data" ? (
      <DataPanel />
    ) : panel === "model" ? (
      <ModelPanel />
    ) : panel === "insights" ? (
      <InsightsPanel />
    ) : panel === "layout" ? (
      <LayoutPanel />
    ) : panel === "elements" ? (
      <ElementsPanel />
    ) : panel === "layers" ? (
      <LayersPanel />
    ) : panel === "theme" ? (
      <ThemePanel />
    ) : null;

  return (
    <TooltipProvider delayDuration={280}>
      <div className="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
        <WorkspaceTopbar />
        <RecoveryBanner />

        <div className="relative flex min-h-0 flex-1">
          <Rail />

          {/* Mobile scrim behind panels */}
          {panel ? (
            <div
              aria-hidden
              className="absolute inset-0 z-20 bg-foreground/10 lg:hidden"
              onClick={() => setPanel(null)}
            />
          ) : null}

          <AnimatePresence initial={false}>
            {panel ? (
              <motion.aside
                key={panel}
                initial={{ opacity: 0, x: -14 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -14 }}
                transition={{ duration: 0.28, ease: luxeEase }}
                className="absolute inset-y-0 left-12 z-30 w-72 overflow-y-auto border-r border-border bg-sidebar shadow-card lg:static lg:w-80 lg:shadow-none"
              >
                {panelNode}
              </motion.aside>
            ) : null}
          </AnimatePresence>

          <main className="relative min-w-0 flex-1 overflow-hidden" aria-label="Dashboard canvas">
            {loadState === "ready" ? (
              <CanvasStage />
            ) : loadState === "missing" ? (
              <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
                <Monogram size={44} className="opacity-70" />
                <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
                  This project is no longer on this device.
                </p>
                <Button variant="outline" onClick={goHome}>
                  Return to the gallery
                </Button>
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-5 text-center">
                <motion.div
                  animate={{ rotate: 360 }}
                  transition={{ duration: 16, ease: "linear", repeat: Infinity }}
                >
                  <Monogram size={48} />
                </motion.div>
                <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground">
                  Opening project…
                </p>
              </div>
            )}
          </main>

          {/* The properties panel — the board's right-hand seat */}
          {dashboard ? (
            <aside
              aria-label="Element properties"
              className="hidden w-80 shrink-0 overflow-y-auto border-l border-border bg-sidebar lg:block"
            >
              <PropertiesPanel />
            </aside>
          ) : null}
        </div>

        <StatusBar />

        {/* Phase 11 — the podium the board can be taken to */}
        <PresentationOverlay />

        {/* Mobile: the properties panel travels as an overlay */}
        <Sheet open={mobilePropertiesOpen} onOpenChange={setMobilePropertiesOpen}>
          <SheetContent side="right" className="w-[85vw] max-w-sm overflow-y-auto border-border bg-sidebar p-0 sm:max-w-sm">
            <SheetHeader className="sr-only">
              <SheetTitle>Element properties</SheetTitle>
              <SheetDescription>
                Contextual controls for the selected element.
              </SheetDescription>
            </SheetHeader>
            <PropertiesPanel />
          </SheetContent>
        </Sheet>
      </div>
    </TooltipProvider>
  );
}
