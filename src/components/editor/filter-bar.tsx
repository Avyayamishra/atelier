"use client";

import { AnimatePresence, motion } from "framer-motion";
import { RotateCcw, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { describeFilter, liveFilterActive } from "@/engines/viz/filters";
import type { LiveFilter } from "@/engines/viz/filters";
import { useDesignStore } from "@/stores/use-design-store";
import { useEditorStore } from "@/stores/use-editor-store";
import { luxeEase } from "@/components/motion";
import { cn } from "@/lib/utils";

/**
 * ATELIER — THE FILTER BAR
 *
 * Phase 7's instrument panel: every filter in force on the board — the
 * ones controls set and the ones chart clicks cross-filtered — filed as
 * removable chips, with one reset that clears the lot (and every drill
 * with it). It appears the moment anything is active and steps aside
 * when the board is quiet, in the studio and in the reading room alike.
 */

function FilterChip({
  live,
  datasetName,
}: {
  live: LiveFilter;
  datasetName: string;
}) {
  const clearFilter = useDesignStore((s) => s.clearFilter);
  const cross = live.origin === "cross";
  return (
    <span
      className="inline-flex max-w-[280px] items-center gap-1.5 rounded-full border bg-card pl-2.5 pr-1 py-[3px] text-[10.5px] leading-none"
      title={`${datasetName} · ${live.field}${cross ? " · cross-filtered" : ""}${live.scope === "page" ? " · this page" : ""}`}
    >
      <span
        aria-hidden
        className="size-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: cross ? "#a4863c" : "#2e5b43" }}
      />
      <span className="shrink-0 font-medium text-foreground/90">{live.field}</span>
      <span className="shrink-0 text-muted-foreground/70">:</span>
      <span className="truncate tabular text-muted-foreground">{describeFilter(live)}</span>
      <button
        type="button"
        aria-label={`Clear ${live.field} filter`}
        onClick={() => clearFilter(live.datasetId, live.field)}
        className="flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground/60 transition-colors hover:bg-accent hover:text-foreground"
      >
        <X className="size-2.5" />
      </button>
    </span>
  );
}

export function FilterBar({ variant = "edit" }: { variant?: "edit" | "preview" }) {
  const filterState = useDesignStore((s) => s.filterState);
  const drillState = useDesignStore((s) => s.drillState);
  const resetAllFilters = useDesignStore((s) => s.resetAllFilters);
  const datasets = useEditorStore((s) => s.datasets);

  const active = Object.entries(filterState)
    .filter(([, live]) => liveFilterActive(live))
    .sort((a, b) => a[1].field.localeCompare(b[1].field));
  const drills = Object.values(drillState).reduce((n, path) => n + path.length, 0);
  const anything = active.length > 0 || drills > 0;

  const datasetNameOf = (datasetId: string): string =>
    datasets.find((d) => d.id === datasetId)?.name ?? "dataset";

  return (
    <AnimatePresence initial={false}>
      {anything ? (
        <motion.div
          key="filter-bar"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.3, ease: luxeEase }}
          className={cn(
            "overflow-hidden",
            variant === "edit"
              ? "shrink-0 border-b border-border bg-background"
              : "print-hide shrink-0 border-b border-border bg-background",
          )}
        >
          <div className="flex min-h-9 items-center gap-2 px-3 py-1.5">
            <p className="eyebrow shrink-0 pt-[1px]">Filters</p>
            <span aria-hidden className="hidden h-3 w-px bg-border sm:block" />
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 overflow-y-auto max-h-[72px]">
              {active.map(([key, live]) => (
                <FilterChip key={key} live={live} datasetName={datasetNameOf(live.datasetId)} />
              ))}
              {drills > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-dashed pl-2.5 pr-2.5 py-[3px] text-[10.5px] leading-none text-muted-foreground">
                  {drills} drill{drills === 1 ? "" : "s"} active
                </span>
              ) : null}
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={resetAllFilters}
              className="h-6 shrink-0 gap-1 px-2 text-[10.5px]"
              aria-label="Reset all filters and drills"
            >
              <RotateCcw className="size-3" />
              Reset
            </Button>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
