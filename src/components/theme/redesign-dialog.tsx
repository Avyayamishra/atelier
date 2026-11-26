"use client";

import { useState } from "react";
import { Check, Paintbrush } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { THEME_PRESETS, THEME_LIBRARY_ORDER } from "@/engines/theme/presets";
import type { ThemePresetId } from "@/engines/theme/types";
import { useDesignStore } from "@/stores/use-design-store";

/**
 * ATELIER — ONE-CLICK REDESIGN
 *
 * The phase-10 centrepiece: choose a visual style, and the whole
 * dashboard is re-dressed — every paper, palette, typeface, frame and
 * chart wardrobe — without moving a single number. The promise is
 * stated where it is made: data, calculations and analytical meaning
 * are not participants in a redesign.
 */

export function RedesignDialog({
  trigger,
}: {
  /** the control that opens the wardrobe (topbar button, panel button…) */
  trigger?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const doc = useDesignStore((s) => s.doc);
  const canvas = useDesignStore((s) => s.canvas);
  const setTheme = useDesignStore((s) => s.setTheme);

  const current: ThemePresetId = (doc ? canvas.theme : null)?.preset ?? "atelier";

  const pick = (id: ThemePresetId) => {
    setTheme({ preset: id, overrides: {} });
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger ? (
        <DialogTrigger asChild>{trigger}</DialogTrigger>
      ) : (
        <DialogTrigger asChild>
          <Button variant="outline" size="sm" className="h-8 gap-1.5">
            <Paintbrush className="size-3.5" />
            <span className="hidden sm:inline">Redesign</span>
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">
            Redesign the board
          </DialogTitle>
          <DialogDescription>
            Pick a visual style — Atelier restyles every element of the
            dashboard without changing its underlying data, calculations or
            analytical meaning. Undo returns the previous look.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-3 pb-1 sm:grid-cols-3">
          {THEME_LIBRARY_ORDER.map((id) => {
            const def = THEME_PRESETS[id];
            const active = id === current;
            return (
              <button
                key={id}
                type="button"
                onClick={() => pick(id)}
                aria-pressed={active}
                title={def.tagline}
                className={cn(
                  "group relative overflow-hidden rounded-lg border text-left transition-all duration-200 ease-luxe hover:shadow-card",
                  active
                    ? "border-gold/70 ring-1 ring-gold/50"
                    : "border-border hover:border-gold/40",
                )}
              >
                {/* a miniature of the board itself */}
                <div
                  className="relative h-28 p-3"
                  style={{
                    backgroundColor: def.preview.bg,
                    backgroundImage:
                      def.id === "modern-gradient"
                        ? "linear-gradient(160deg, #FDEEE4 0%, #E8F3EC 100%)"
                        : def.id === "glass"
                          ? "linear-gradient(160deg, rgba(46,91,67,0.16) 0%, rgba(164,134,60,0.14) 100%)"
                          : undefined,
                  }}
                >
                  {/* masthead */}
                  <div className="flex items-baseline justify-between">
                    <span
                      className={cn(
                        "text-[12px] font-semibold leading-none",
                        def.preview.serif
                          ? "font-display"
                          : def.id === "financial-terminal"
                            ? "font-mono"
                            : "font-sans",
                      )}
                      style={{ color: def.preview.dark ? "#EFE9DC" : "#20241F" }}
                    >
                      Quarterly Review
                    </span>
                    <span
                      className="text-[6.5px] font-semibold uppercase tracking-[0.18em]"
                      style={{
                        color: def.preview.dark ? "#A79F8D" : "#6C6A5F",
                      }}
                    >
                      {def.preview.dark ? "Night" : "Day"}
                    </span>
                  </div>
                  {/* KPI strip */}
                  <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                    {def.preview.palette.slice(0, 3).map((c, i) => (
                      <div
                        key={i}
                        className="h-8 rounded-[4px] p-1"
                        style={{
                          backgroundColor: def.preview.card,
                          border: `1px solid ${
                            def.preview.dark
                              ? "rgba(255,255,255,0.16)"
                              : "rgba(32,36,31,0.14)"
                          }`,
                          backdropFilter: def.id === "glass" ? "blur(5px)" : undefined,
                        }}
                      >
                        <span
                          className="block h-[3px] w-5 rounded-full"
                          style={{ backgroundColor: c }}
                        />
                        <span
                          className="mt-1 block h-[3px] w-8 rounded-full"
                          style={{
                            backgroundColor: def.preview.dark
                              ? "rgba(239,233,220,0.5)"
                              : "rgba(32,36,31,0.4)",
                          }}
                        />
                      </div>
                    ))}
                  </div>
                  {/* a chart card */}
                  <div
                    className="mt-1.5 flex h-[74px] items-end gap-[3px] rounded-[4px] p-2"
                    style={{
                      backgroundColor: def.preview.card,
                      border: `1px solid ${
                        def.preview.dark
                          ? "rgba(255,255,255,0.16)"
                          : "rgba(32,36,31,0.14)"
                      }`,
                      backdropFilter: def.id === "glass" ? "blur(5px)" : undefined,
                    }}
                  >
                    {def.preview.palette.map((c, i) => (
                      <span
                        key={i}
                        className="flex-1 rounded-t-[2px]"
                        style={{
                          height: `${26 + ((i * 17) % 42)}%`,
                          backgroundColor: c,
                          borderRadius: def.id === "editorial" || def.id === "financial-terminal" || def.id === "minimal-white" ? 0 : 2,
                        }}
                      />
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-1.5 border-t border-border px-2.5 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-[11.5px] font-semibold leading-tight">
                      {def.label}
                    </p>
                    <p className="truncate text-[9.5px] leading-tight text-muted-foreground">
                      {def.tagline}
                    </p>
                  </div>
                  {active ? (
                    <Check className="size-3.5 shrink-0 text-gold-strong" aria-hidden />
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>

        <DialogFooter className="flex-col items-start gap-1.5 sm:flex-col sm:items-start">
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            The restyle re-dresses frames, palettes, typefaces and chart
            wardrobes. Bindings, measures, filters, table calculations and
            every number on the board are carried across untouched — the same
            queries, the same answers, in a new suit.
          </p>
          <Button variant="ghost" size="sm" className="h-7" onClick={() => setOpen(false)}>
            Keep the current look
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
