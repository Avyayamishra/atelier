"use client";

import { Compass, Database, Layers3, LayoutGrid, Palette, Shapes, Waypoints, WandSparkles } from "lucide-react";

import { Monogram } from "@/components/brand/monogram";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useEditorStore, type EditorPanel } from "@/stores/use-editor-store";

const BASE_TOOLS = [
  { id: "assistant", icon: WandSparkles, label: "Analyst" },
  { id: "data", icon: Database, label: "Data" },
  { id: "model", icon: Waypoints, label: "Model" },
  { id: "insights", icon: Compass, label: "Intelligence" },
] as const;

const EDITOR_TOOLS = [
  { id: "elements", icon: Shapes, label: "Elements" },
  { id: "layers", icon: Layers3, label: "Layers" },
  { id: "theme", icon: Palette, label: "Theme" },
] as const;

const PRE_BOARD_TOOLS = [{ id: "layout", icon: LayoutGrid, label: "Canvas" }] as const;

/**
 * ATELIER — THE TOOL RAIL
 *
 * The narrow column of instruments beside the studio: once a board
 * exists, the elements library and the layer register join the study
 * and the archive.
 */
export function Rail() {
  const panel = useEditorStore((s) => s.panel);
  const setPanel = useEditorStore((s) => s.setPanel);
  const hasBoard = useEditorStore((s) => s.dashboard !== null);

  const tools: readonly { id: string; icon: typeof Database; label: string }[] = hasBoard
    ? [...EDITOR_TOOLS, ...BASE_TOOLS]
    : [...BASE_TOOLS, ...PRE_BOARD_TOOLS];

  return (
    <nav
      aria-label="Workspace tools"
      className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-border bg-sidebar py-2"
    >
      {tools.map((tool) => {
        const active = panel === tool.id;
        const Icon = tool.icon;
        return (
          <Tooltip key={tool.id}>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={tool.label}
                aria-pressed={active}
                onClick={() => setPanel(active ? null : (tool.id as EditorPanel))}
                className={cn(
                  "relative flex size-9 items-center justify-center rounded-md transition-all duration-200 ease-luxe",
                  active
                    ? "bg-sidebar-accent text-foreground"
                    : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
                )}
              >
                <Icon className="size-4" />
                {active ? (
                  <span className="absolute -left-[7px] top-1/2 h-4 w-[2px] -translate-y-1/2 rounded-full bg-gold" />
                ) : null}
              </button>
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={8}>
              {tool.label}
            </TooltipContent>
          </Tooltip>
        );
      })}

      <div className="mt-auto pb-1">
        <Monogram size={20} className="opacity-50" />
      </div>
    </nav>
  );
}
