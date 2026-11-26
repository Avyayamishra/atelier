"use client";

import { Check } from "lucide-react";

import { CANVAS_PRESETS, type CanvasBackground, type CanvasPreset } from "@/engines/editor/types";
import { cn } from "@/lib/utils";
import { useEditorStore } from "@/stores/use-editor-store";

const BACKGROUNDS: { id: CanvasBackground; label: string; swatch: string; ring: string }[] = [
  { id: "ivory", label: "Ivory", swatch: "#F7F5EF", ring: "#c3a66b" },
  { id: "white", label: "Paper", swatch: "#FCFCF8", ring: "#c3a66b" },
  { id: "ink", label: "Ink", swatch: "#151713", ring: "#c3a66b" },
];

/**
 * The canvas panel — the artboard's format, paper and grid. Every
 * change is written to the project on this device, quietly.
 */
export function LayoutPanel() {
  const project = useEditorStore((s) => s.project);
  const updateCanvas = useEditorStore((s) => s.updateCanvas);
  if (!project) return null;

  const canvas = project.canvas;
  const activePreset = (Object.keys(CANVAS_PRESETS) as CanvasPreset[]).find(
    (key) => CANVAS_PRESETS[key].width === canvas.width && CANVAS_PRESETS[key].height === canvas.height
  ) ?? "16:9";

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-border px-4 py-3.5">
        <p className="eyebrow">Canvas</p>
        <h3 className="mt-1 font-display text-lg font-semibold leading-none">The artboard</h3>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        {/* Format */}
        <div className="pt-4">
          <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
            Format
          </p>
          <div className="mt-2.5 grid grid-cols-3 gap-2">
            {(Object.keys(CANVAS_PRESETS) as CanvasPreset[]).map((key) => {
              const preset = CANVAS_PRESETS[key];
              const selected = activePreset === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={selected}
                  onClick={() =>
                    updateCanvas({ width: preset.width, height: preset.height })
                  }
                  className={cn(
                    "flex flex-col items-center gap-1.5 rounded-md border px-2 py-3 text-center transition-all duration-200 ease-luxe",
                    selected
                      ? "border-gold bg-gold-soft/50"
                      : "border-border bg-card hover:border-gold/40"
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "block border",
                      selected ? "border-gold bg-gold-soft" : "border-border bg-muted/60"
                    )}
                    style={{
                      width: key === "4:3" ? 22 : 26,
                      height: key === "4:3" ? 17 : key === "auto" ? 16 : 15,
                    }}
                  />
                  <span className="text-[11px] font-medium leading-none">{key}</span>
                  <span className="text-[9.5px] tabular text-muted-foreground">
                    {preset.width}×{preset.height}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Paper */}
        <div className="mt-7">
          <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
            Paper
          </p>
          <div className="mt-2.5 flex items-center gap-3">
            {BACKGROUNDS.map((bg) => {
              const selected = canvas.background === bg.id;
              return (
                <button
                  key={bg.id}
                  type="button"
                  aria-pressed={selected}
                  aria-label={`${bg.label} canvas background`}
                  onClick={() => updateCanvas({ background: bg.id })}
                  className={cn(
                    "flex size-10 items-center justify-center rounded-full border transition-all duration-200 ease-luxe",
                    selected ? "border-gold" : "border-border hover:border-gold/50"
                  )}
                >
                  <span
                    className="flex size-7 items-center justify-center rounded-full border border-border/70"
                    style={{ backgroundColor: bg.swatch }}
                  >
                    {selected ? <Check className="size-3 text-gold-strong" /> : null}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-2.5 text-[10.5px] text-muted-foreground">
            The paper your dashboard is printed on.
          </p>
        </div>

        {/* Grid */}
        <div className="mt-7">
          <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
            Editor grid
          </p>
          <button
            type="button"
            role="switch"
            aria-checked={canvas.showGrid}
            onClick={() => updateCanvas({ showGrid: !canvas.showGrid })}
            className="mt-2.5 flex w-full items-center justify-between gap-3 rounded-md border border-border bg-card px-3.5 py-3 text-left transition-colors duration-200 ease-luxe hover:border-gold/40"
          >
            <span className="text-[12px] text-foreground/85">Fine dot grid</span>
            <span
              aria-hidden
              className={cn(
                "relative h-5 w-9 rounded-full transition-colors duration-200",
                canvas.showGrid ? "bg-primary" : "bg-muted"
              )}
            >
              <span
                className={cn(
                  "absolute top-0.5 size-4 rounded-full bg-card shadow transition-all duration-200 ease-luxe",
                  canvas.showGrid ? "left-[18px]" : "left-0.5"
                )}
              />
            </span>
          </button>
        </div>

        <p className="mt-8 border-t border-border pt-4 text-[10.5px] leading-relaxed text-muted-foreground">
          Saved to this project automatically — on this device only.
        </p>
      </div>
    </div>
  );
}
