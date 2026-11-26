"use client";

/**
 * ATELIER — UNION DIALOG
 *
 * The second way to blend: stack tables of the same shape on top of one
 * another, in the order they are ticked. Columns align by name — a
 * column one part lacks arrives empty, a type disagreement widens to
 * text — and the preview states exactly what each part contributes
 * before the union becomes a derived dataset.
 */

import { useMemo, useState } from "react";
import { Combine, FileSpreadsheet, Loader2, TriangleAlert } from "lucide-react";

import { DataTable } from "@/components/data/data-table";
import { DraftInput } from "@/components/editor/properties/controls";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { blendName, computeUnion, type GridLike, type UnionResult } from "@/engines/data";
import type { DatasetRecord } from "@/lib/projects/types";
import { pluralize } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useEditorStore } from "@/stores/use-editor-store";

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

const PREVIEW_ROWS = 6;

/** The live union preview — either the computed result or its refusal. */
type UnionPreview = { result: UnionResult; error: null } | { result: null; error: string };

/** The effective (prepared) grid of a dataset, as the engine wants it. */
function gridOf(ds: DatasetRecord): GridLike {
  return { id: ds.id, name: ds.name, columns: ds.columns, rows: ds.rows };
}

/* ------------------------------------------------------------------ *
 * The dialog
 * ------------------------------------------------------------------ */

export function UnionDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const datasets = useEditorStore((s) => s.datasets);
  const createDerivedDataset = useEditorStore((s) => s.createDerivedDataset);

  /* The stack, as an ordered array of ids — the order the parts will be
   * laid down in. Re-seeded (emptied) whenever the dialog opens —
   * render-phase adjustment (React docs). */
  const [selected, setSelected] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [creating, setCreating] = useState(false);
  const [seeded, setSeeded] = useState<string | null>(null);

  const seedKey = open ? "open" : null;
  if (seedKey !== seeded) {
    setSeeded(seedKey);
    if (seedKey !== null) {
      setSelected([]);
      setName("");
      setNameTouched(false);
    }
  }

  const nameById = useMemo(
    () => new Map(datasets.map((d) => [d.id, d.name])),
    [datasets],
  );

  /* The resolved grids of the ticked parts — recomputed whenever the
   * selection or the archive itself changes. */
  const grids = useMemo<GridLike[]>(() => {
    const out: GridLike[] = [];
    for (const id of selected) {
      const resolved = useEditorStore.getState().resolvedDataset(id);
      if (resolved) out.push(gridOf(resolved));
    }
    return out;
  }, [selected, datasets]);

  /* Live preview — the union computed honestly before anything is written. */
  const preview = useMemo<UnionPreview | null>(() => {
    if (grids.length < 2) return null;
    try {
      return { result: computeUnion(grids), error: null };
    } catch (error) {
      return {
        result: null,
        error: error instanceof Error ? error.message : "This union could not be computed.",
      };
    }
  }, [grids]);

  const unionResult = preview !== null && preview.error === null ? preview.result : null;
  const unionError = preview !== null && preview.error !== null ? preview.error : null;

  const defaultName = useMemo(
    () => (selected.length > 0 ? blendName({ kind: "union", datasetIds: selected }, (id) => nameById.get(id) ?? "") : ""),
    [selected, nameById],
  );

  const toggle = (id: string): void => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const canCreate = selected.length >= 2 && !creating && preview?.error == null;

  const handleCreate = (): void => {
    if (!canCreate) return;
    setCreating(true);
    void createDerivedDataset(
      { kind: "union", datasetIds: selected },
      nameTouched ? name : undefined,
    ).then((record) => {
      setCreating(false);
      if (record !== null) onOpenChange(false); // the store toasts both outcomes
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-xl">
        <DialogHeader className="px-6 pb-3 pt-6 text-left">
          <p className="eyebrow">Blend</p>
          <DialogTitle className="font-display text-lg font-semibold leading-tight">
            Union tables
          </DialogTitle>
          <DialogDescription className="text-[11.5px] leading-relaxed">
            Stack tables of the same shape — matching columns align, mismatched ones arrive empty.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 px-6 pb-6">
          {/* the stack, ticked in order */}
          <div className="space-y-1.5">
            <Label className="text-[10.5px] font-medium text-muted-foreground">
              The stack · ticked order is kept
            </Label>
            <ul className="space-y-1.5">
              {datasets.map((ds) => {
                const position = selected.indexOf(ds.id);
                const checked = position >= 0;
                const isDerived = ds.kind === "derived";
                return (
                  <li key={ds.id}>
                    <label
                      htmlFor={`union-${ds.id}`}
                      className={cn(
                        "flex cursor-pointer items-center gap-2.5 rounded-md border px-2.5 py-2 transition-colors duration-200 ease-luxe",
                        checked
                          ? "border-gold/50 bg-gold-soft/30"
                          : "border-border/70 bg-card/50 hover:border-gold/40",
                      )}
                    >
                      <Checkbox
                        id={`union-${ds.id}`}
                        checked={checked}
                        onCheckedChange={() => toggle(ds.id)}
                        aria-label={`Include ${ds.name} in the union`}
                        className="shrink-0"
                      />
                      {isDerived ? (
                        <Combine className="size-3.5 shrink-0 text-gold-strong" aria-hidden />
                      ) : (
                        <FileSpreadsheet className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] font-medium text-foreground/90">
                          {ds.name}
                        </span>
                        <span className="mt-0.5 block truncate text-[10px] tabular text-muted-foreground">
                          {pluralize(ds.rowCount, "row")} · {ds.columns.length} columns
                        </span>
                      </span>
                      {checked ? (
                        <span
                          className="shrink-0 rounded-full bg-gold-soft px-1.5 text-[9px] font-medium tabular text-gold-strong"
                          aria-label={`${ds.name} is stack position ${position + 1}`}
                        >
                          #{position + 1}
                        </span>
                      ) : (
                        <span className="w-0 shrink-0" aria-hidden />
                      )}
                    </label>
                  </li>
                );
              })}
            </ul>
            {datasets.length < 2 ? (
              <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                A union needs at least two tables.
              </p>
            ) : selected.length < 2 ? (
              <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                Tick at least two tables — the union stacks them by column name.
              </p>
            ) : null}
          </div>

          {/* the honest preview */}
          {unionError !== null ? (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-md border border-destructive/30 bg-destructive/[0.06] px-3.5 py-3"
            >
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
              <p className="text-xs leading-relaxed text-muted-foreground">{unionError}</p>
            </div>
          ) : unionResult !== null ? (
            <div className="space-y-2">
              <p className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Preview
              </p>
              <div className="space-y-1 rounded-md border border-border/70 bg-card/50 px-3 py-2.5 text-[11px] tabular leading-relaxed text-muted-foreground">
                <p>
                  <span className="font-medium text-foreground">
                    {unionResult.stats.totalRows.toLocaleString()} rows
                  </span>{" "}
                  · {unionResult.columns.length} columns
                </p>
                {grids.map((grid, i) => {
                  const rows = unionResult.stats.partRows[i] ?? 0;
                  const added = unionResult.stats.columnsAddedPerPart[i] ?? 0;
                  const missing = unionResult.stats.missingColumnsPerPart[i] ?? 0;
                  return (
                    <p key={grid.id}>
                      {grid.name} — {rows.toLocaleString()} rows
                      {added > 0 ? ` · +${pluralize(added, "column")}` : ""}
                      {missing > 0 ? ` · ${pluralize(missing, "column")} absent (null cells)` : ""}
                    </p>
                  );
                })}
              </div>
              <DataTable
                columns={unionResult.columns}
                rows={unionResult.rows}
                maxRows={PREVIEW_ROWS}
                showTypes={false}
                className="rounded-md border border-border bg-card"
              />
              <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                First {Math.min(PREVIEW_ROWS, unionResult.rows.length).toLocaleString()} of{" "}
                {unionResult.rows.length.toLocaleString()} rows.
              </p>
            </div>
          ) : null}

          {/* the blend's name */}
          <div className="space-y-1.5">
            <Label className="text-[10.5px] font-medium text-muted-foreground">Blend name</Label>
            <DraftInput
              value={nameTouched ? name : defaultName}
              onChange={(v) => {
                setName(v);
                setNameTouched(true);
              }}
              placeholder={defaultName || "Name the blend"}
              ariaLabel="Blend name"
              maxLength={60}
              className="h-7 w-full max-w-none"
            />
          </div>
        </div>

        <DialogFooter className="border-t border-border px-6 py-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={creating}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button type="button" size="sm" disabled={!canCreate} onClick={handleCreate}>
            {creating ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
            ) : (
              <Combine className="size-3.5" aria-hidden />
            )}
            Create blended dataset
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
