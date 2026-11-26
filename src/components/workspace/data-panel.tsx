"use client";

import { useState } from "react";
import { Combine, FileSpreadsheet, Plus, SlidersHorizontal, X } from "lucide-react";

import { CalculatedFieldsSection } from "@/components/analytics/calculated-fields";
import { TransformStudio } from "@/components/analytics/transform-studio";
import { DataTable } from "@/components/data/data-table";
import { DistributionSpark } from "@/components/data/distribution-spark";
import { RoleBadge, TypeBadge } from "@/components/data/type-badge";
import type { ColumnProfile } from "@/engines/data/types";
import {
  formatByPresentation,
  formatCompact,
  formatIsoDate,
  formatMetricValue,
  pluralize,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/stores/use-app-store";
import { useEditorStore } from "@/stores/use-editor-store";

/** The study's summary of one column — a ledger line, not a novel. */
function columnSummary(col: ColumnProfile): string {
  const parts: string[] = [];
  switch (col.type) {
    case "number":
      if (col.min !== undefined && col.max !== undefined) {
        parts.push(
          `range ${formatByPresentation(col.min, col.presentation, col.currencySymbol)} – ${formatByPresentation(col.max, col.presentation, col.currencySymbol)}`,
        );
      }
      if (col.median !== undefined) {
        parts.push(`median ${formatMetricValue(col.median)}`);
      }
      if (col.outlierCount !== undefined && col.outlierCount > 0) {
        parts.push(`${formatCompact(col.outlierCount)} outliers`);
      }
      break;
    case "text":
      if (col.topValues?.[0]) {
        parts.push(`top “${col.topValues[0].value}” ×${formatCompact(col.topValues[0].count)}`);
      }
      if (col.avgLength !== undefined) parts.push(`~${Math.round(col.avgLength)} chars`);
      if (col.duplicates !== undefined && col.duplicates > 0) {
        parts.push(`${formatCompact(col.duplicates)} repeats`);
      }
      break;
    case "date":
      if (col.minDate && col.maxDate) {
        parts.push(`${formatIsoDate(col.minDate, true)} → ${formatIsoDate(col.maxDate, true)}`);
      }
      if (col.dateSpanDays !== undefined) {
        parts.push(pluralize(col.dateSpanDays, "day"));
      }
      if (col.dateFormat) parts.push(col.dateFormat);
      break;
    case "boolean":
      if (col.trueCount !== undefined && col.falseCount !== undefined) {
        parts.push(`${formatCompact(col.trueCount)} true · ${formatCompact(col.falseCount)} false`);
      }
      break;
    default:
      break;
  }
  if (col.distinctCapped) parts.push("high cardinality");
  else if (col.distinct !== null) parts.push(`${formatCompact(col.distinct)} distinct`);
  if (col.nulls > 0) parts.push(`${formatCompact(col.nulls)} empty`);
  return parts.join(" · ") || "—";
}

/**
 * The data panel — your datasets as a private archive: the collection,
 * the ledger of rows, and the full study of every column.
 */
export function DataPanel() {
  const { datasets, activeDatasetId, setActiveDataset, removeDataset } = useEditorStore();
  const openImport = useAppStore((s) => s.openImport);
  const [studioOpen, setStudioOpen] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const active = datasets.find((d) => d.id === activeDatasetId) ?? null;
  const transformCount = active?.transforms?.length ?? 0;
  /* The effective (prepared) view: transformation pipeline folded and
   * row-level calculated fields appended. Falls back to the raw record. */
  const effective = useEditorStore((s) =>
    activeDatasetId ? s.resolvedDataset(activeDatasetId) : null,
  ) ?? active;

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-border px-4 py-3.5">
        <p className="eyebrow">Data</p>
        <h3 className="mt-1 font-display text-lg font-semibold leading-none">
          The archive
        </h3>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {/* Collection */}
        <ul className="p-2">
          {datasets.map((ds) => {
            const isActive = ds.id === activeDatasetId;
            const isDerived = ds.kind === "derived";
            return (
              <li key={ds.id} className="group/item relative">
                <button
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setActiveDataset(ds.id)}
                  className={cn(
                    "relative flex w-full items-center gap-2.5 rounded-md px-3 py-2.5 text-left transition-colors duration-200 ease-luxe",
                    isActive ? "bg-sidebar-accent" : "hover:bg-sidebar-accent/50"
                  )}
                >
                  {isActive ? (
                    <span className="absolute left-0 top-1/2 h-5 w-[2px] -translate-y-1/2 rounded-full bg-gold" />
                  ) : null}
                  {isDerived ? (
                    <Combine
                      className={cn(
                        "size-4 shrink-0",
                        isActive ? "text-gold-strong" : "text-muted-foreground"
                      )}
                    />
                  ) : (
                    <FileSpreadsheet
                      className={cn(
                        "size-4 shrink-0",
                        isActive ? "text-gold-strong" : "text-muted-foreground"
                      )}
                    />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-foreground/90">
                      {ds.name}
                    </span>
                    <span className="mt-0.5 block truncate text-[10.5px] tabular text-muted-foreground">
                      {isDerived
                        ? `${pluralize(ds.rowCount, "row")} · blended · ${ds.columns.length} columns`
                        : `${pluralize(ds.rowCount, "row")} · ${ds.columns.length} columns`}
                    </span>
                    {isDerived && ds.sourceName ? (
                      <span className="mt-0.5 block truncate text-[9.5px] leading-relaxed text-muted-foreground/70">
                        {ds.sourceName}
                      </span>
                    ) : null}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${ds.name} from the archive`}
                  title="Remove dataset"
                  disabled={removingId !== null}
                  onClick={(e) => {
                    e.stopPropagation();
                    setRemovingId(ds.id);
                    void removeDataset(ds.id).finally(() => setRemovingId(null));
                  }}
                  className={cn(
                    "absolute right-1.5 top-1/2 hidden -translate-y-1/2 items-center justify-center rounded-full p-1 text-muted-foreground/70 transition-all duration-150 group-hover/item:flex hover:bg-foreground/10 hover:text-foreground",
                    removingId === ds.id ? "flex opacity-60" : ""
                  )}
                >
                  <X className="size-3" />
                </button>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              onClick={() => openImport("append")}
              className="flex w-full items-center justify-center gap-2 rounded-md border border-dashed border-border px-3 py-2.5 text-[12px] text-muted-foreground transition-colors duration-200 ease-luxe hover:border-gold/50 hover:bg-gold-soft/40 hover:text-foreground"
            >
              <Plus className="size-3.5" />
              Add datasets
            </button>
          </li>
        </ul>

        {/* Ledger of rows */}
        {active && effective ? (
          <>
            <div className="flex items-center justify-between gap-2 border-t border-border px-4 pb-2 pt-3.5">
              <p className="eyebrow">Rows</p>
              <button
                type="button"
                onClick={() => setStudioOpen(true)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] transition-colors duration-200 ease-luxe",
                  transformCount > 0
                    ? "border-gold/60 bg-gold-soft text-foreground"
                    : "border-border text-muted-foreground hover:border-gold/40 hover:text-foreground",
                )}
                aria-label="Open the preparation room"
                title="Rename, filter, pivot — twelve deterministic steps"
              >
                <SlidersHorizontal className="size-3" aria-hidden />
                Prepare data
                {transformCount > 0 ? (
                  <span className="rounded-full bg-background/60 px-1.5 text-[9px] tabular text-gold-strong">
                    {transformCount}
                  </span>
                ) : null}
              </button>
            </div>
            <div className="px-2 pb-2">
              <DataTable
                columns={effective.columns}
                rows={effective.rows}
                maxRows={12}
                showTypes={false}
                className="rounded-md border border-border bg-card"
              />
              <p className="px-2.5 pt-2 text-[10.5px] text-muted-foreground">
                First {Math.min(12, effective.rows.length)} of{" "}
                <span className="tabular">{effective.rows.length.toLocaleString()}</span> rows —
                scroll the ledger sideways for full values.
                {transformCount > 0 ? " Prepared view of the raw file." : ""}
              </p>
            </div>

            {/* Column studies */}
            <div className="border-t border-border px-4 pb-2 pt-3.5">
              <p className="eyebrow">
                Columns · {pluralize(effective.profile.columns.length, "study", "studies")}
              </p>
            </div>
            <ul className="space-y-3 px-4 pb-8 pt-1.5">
              {effective.profile.columns.map((col) => (
                <li
                  key={col.name}
                  className="rounded-md border border-border/70 bg-card/50 px-3 py-2.5"
                >
                  <div className="flex items-center gap-2">
                    <TypeBadge type={col.type} presentation={col.presentation} />
                    <RoleBadge role={col.role} />
                  </div>
                  <p className="mt-1.5 truncate text-[12px] font-medium text-foreground/90">
                    {col.name}
                  </p>
                  <p className="mt-0.5 text-[10.5px] leading-relaxed tabular text-muted-foreground">
                    {columnSummary(col)}
                  </p>
                  {col.histogram || col.topValues ? (
                    <div className="mt-2 flex items-end gap-1">
                      <DistributionSpark profile={col} className="flex-1" />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>

            {/* Phase 6 — the studio's calculated fields */}
            <CalculatedFieldsSection datasetId={active.id} />
          </>
        ) : (
          <div className="px-4 py-10 text-center">
            <p className="text-xs leading-relaxed text-muted-foreground">
              No dataset yet — bring a file to begin.
            </p>
          </div>
        )}
      </div>

      {/* Phase 6 — the preparation room */}
      <TransformStudio
        open={studioOpen}
        onOpenChange={setStudioOpen}
        datasetId={active?.id ?? null}
      />
    </div>
  );
}
