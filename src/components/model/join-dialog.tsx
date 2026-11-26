"use client";

/**
 * ATELIER — JOIN DIALOG
 *
 * The blend studio for two tables: pick the fact table and the table to
 * fold onto it, choose the join and the key pair, and the honest
 * preview answers before anything is written — rows gained and lost,
 * match rate, fan-out warnings, the first rows of the result. The blend
 * itself becomes a derived dataset that follows its parents.
 */

import { useMemo, useState } from "react";
import { Combine, Loader2, TriangleAlert } from "lucide-react";

import { DataTable } from "@/components/data/data-table";
import { ChoiceSelect, DraftInput } from "@/components/editor/properties/controls";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { computeJoin, type JoinResult } from "@/engines/data";
import type { JoinHopStats, JoinType } from "@/engines/data/types";
import type { DatasetRecord } from "@/lib/projects/types";
import { cn } from "@/lib/utils";
import { useEditorStore } from "@/stores/use-editor-store";

/* ------------------------------------------------------------------ *
 * Constants & helpers
 * ------------------------------------------------------------------ */

const JOIN_OPTIONS: { value: JoinType; label: string }[] = [
  { value: "inner", label: "Inner" },
  { value: "left", label: "Left" },
  { value: "right", label: "Right" },
  { value: "outer", label: "Outer" },
];

const JOIN_HINT: Record<JoinType, string> = {
  inner: "Inner — only rows with a match on both sides",
  left: "Left — keep every fact row",
  right: "Right — keep every joined-table row",
  outer: "Outer — keep all rows from both",
};

const PREVIEW_ROWS = 8;

interface JoinForm {
  baseId: string;
  rightId: string;
  leftField: string;
  rightField: string;
}

/** The live join preview — either the computed result or its refusal. */
type JoinPreview = { result: JoinResult; error: null } | { result: null; error: string };

const EMPTY_FORM: JoinForm = { baseId: "", rightId: "", leftField: "", rightField: "" };

/** The effective (prepared) grid of a dataset, as the engine wants it. */
function gridOf(ds: DatasetRecord): {
  id: string;
  name: string;
  columns: DatasetRecord["columns"];
  rows: DatasetRecord["rows"];
} {
  return { id: ds.id, name: ds.name, columns: ds.columns, rows: ds.rows };
}

/** The form's opening state — the edge that launched it, or fresh defaults. */
function seedJoinForm(
  props: {
    baseDatasetId?: string | null;
    leftField?: string | null;
    rightDatasetId?: string | null;
    rightField?: string | null;
  },
  datasets: DatasetRecord[],
): JoinForm {
  const byId = new Map(datasets.map((d) => [d.id, d]));
  const bases = datasets.filter((d) => d.kind !== "derived");
  const base =
    (props.baseDatasetId ? byId.get(props.baseDatasetId) : null) ??
    bases[0] ??
    datasets[0] ??
    null;
  const right =
    (props.rightDatasetId ? byId.get(props.rightDatasetId) : null) ??
    bases.find((d) => d.id !== base?.id) ??
    datasets.find((d) => d.id !== base?.id) ??
    null;

  const columnsOf = (id: string): Set<string> => {
    const resolved = useEditorStore.getState().resolvedDataset(id);
    return new Set((resolved ?? byId.get(id) ?? null)?.columns.map((c) => c.name) ?? []);
  };
  const leftField =
    base && props.leftField && columnsOf(base.id).has(props.leftField) ? props.leftField : "";
  const rightField =
    right && props.rightField && columnsOf(right.id).has(props.rightField) ? props.rightField : "";

  return { baseId: base?.id ?? "", rightId: right?.id ?? "", leftField, rightField };
}

/* ------------------------------------------------------------------ *
 * The dialog
 * ------------------------------------------------------------------ */

export function JoinDialog({
  open,
  onOpenChange,
  baseDatasetId = null,
  leftField = null,
  rightDatasetId = null,
  rightField = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** pre-filled when launched from a relationship edge */
  baseDatasetId?: string | null;
  leftField?: string | null;
  rightDatasetId?: string | null;
  rightField?: string | null;
}) {
  const datasets = useEditorStore((s) => s.datasets);
  const createDerivedDataset = useEditorStore((s) => s.createDerivedDataset);

  const [form, setForm] = useState<JoinForm>(EMPTY_FORM);
  const [joinType, setJoinType] = useState<JoinType>("left");
  const [dropRightKey, setDropRightKey] = useState(true);
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [creating, setCreating] = useState(false);
  const [seeded, setSeeded] = useState<string | null>(null);

  /* Re-seed the draft whenever the dialog opens — render-phase
   * adjustment (React docs); the props are read at open time. */
  const seedKey = open ? "open" : null;
  if (seedKey !== seeded) {
    setSeeded(seedKey);
    if (seedKey !== null) {
      setForm(seedJoinForm({ baseDatasetId, leftField, rightDatasetId, rightField }, datasets));
      setJoinType("left");
      setDropRightKey(true);
      setName("");
      setNameTouched(false);
    }
  }

  const baseResolved = useEditorStore((s) =>
    form.baseId ? s.resolvedDataset(form.baseId) : null,
  );
  const rightResolved = useEditorStore((s) =>
    form.rightId ? s.resolvedDataset(form.rightId) : null,
  );

  const datasetOptions = useMemo(
    () => datasets.map((d) => ({ value: d.id, label: d.name })),
    [datasets],
  );
  const baseColumnOptions = useMemo(
    () => (baseResolved?.columns ?? []).map((c) => ({ value: c.name, label: c.name })),
    [baseResolved],
  );
  const rightColumnOptions = useMemo(
    () => (rightResolved?.columns ?? []).map((c) => ({ value: c.name, label: c.name })),
    [rightResolved],
  );

  const distinctTables = form.baseId !== "" && form.rightId !== "" && form.baseId !== form.rightId;

  /* Live preview — one honest hop, computed over the resolved grids. */
  const preview = useMemo<JoinPreview | null>(() => {
    if (!baseResolved || !rightResolved || !distinctTables) return null;
    if (form.leftField === "" || form.rightField === "") return null;
    try {
      return {
        result: computeJoin(
          gridOf(baseResolved),
          gridOf(rightResolved),
          form.leftField,
          form.rightField,
          joinType,
          dropRightKey,
        ),
        error: null,
      };
    } catch (error) {
      return {
        result: null,
        error: error instanceof Error ? error.message : "The join could not be computed.",
      };
    }
  }, [baseResolved, rightResolved, distinctTables, form.leftField, form.rightField, joinType, dropRightKey]);

  const joinResult =
    preview !== null && preview.error === null ? preview.result : null;
  const joinError = preview !== null && preview.error !== null ? preview.error : null;
  const stats: JoinHopStats | null = joinResult?.hopStats[0] ?? null;
  const clashCount =
    joinResult?.sources.filter((s) => !s.left && s.name !== s.original).length ?? 0;

  const baseName = datasets.find((d) => d.id === form.baseId)?.name ?? "";
  const rightName = datasets.find((d) => d.id === form.rightId)?.name ?? "";
  const defaultName =
    baseName !== "" && rightName !== "" ? `${baseName} × ${rightName}` : "";

  const canCreate = Boolean(
    distinctTables &&
      form.leftField !== "" &&
      form.rightField !== "" &&
      joinError === null &&
      !creating,
  );

  const handleCreate = (): void => {
    if (!canCreate) return;
    setCreating(true);
    void createDerivedDataset(
      {
        kind: "join",
        baseDatasetId: form.baseId,
        hops: [
          {
            datasetId: form.rightId,
            leftField: form.leftField,
            rightField: form.rightField,
            joinType,
            dropRightKey,
          },
        ],
      },
      nameTouched ? name : undefined,
    ).then((record) => {
      setCreating(false);
      if (record !== null) onOpenChange(false); // the store toasts both outcomes
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-2xl">
        <DialogHeader className="px-6 pb-3 pt-6 text-left">
          <p className="eyebrow">Blend</p>
          <DialogTitle className="font-display text-lg font-semibold leading-tight">
            Join two tables
          </DialogTitle>
          <DialogDescription className="text-[11.5px] leading-relaxed">
            Fold one table onto another by matching keys — the blend becomes its own dataset and
            follows its parents.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 px-6 pb-6">
          {/* the tables and their keys */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-[10.5px] font-medium text-muted-foreground">
                Fact table (base)
              </Label>
              <ChoiceSelect
                value={form.baseId}
                options={datasetOptions}
                onChange={(v) =>
                  setForm((f) => ({
                    ...f,
                    baseId: v,
                    leftField: f.baseId === v ? f.leftField : "",
                  }))
                }
                placeholder="Choose a table…"
                ariaLabel="Fact table"
                className="h-7 w-full max-w-none"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[10.5px] font-medium text-muted-foreground">
                Joined table
              </Label>
              <ChoiceSelect
                value={form.rightId}
                options={datasetOptions}
                onChange={(v) =>
                  setForm((f) => ({
                    ...f,
                    rightId: v,
                    rightField: f.rightId === v ? f.rightField : "",
                  }))
                }
                placeholder="Choose a table…"
                ariaLabel="Joined table"
                className="h-7 w-full max-w-none"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[10.5px] font-medium text-muted-foreground">
                Key on {baseName || "the fact table"}
              </Label>
              <ChoiceSelect
                value={form.leftField}
                options={baseColumnOptions}
                onChange={(v) => setForm((f) => ({ ...f, leftField: v }))}
                placeholder="Choose a field…"
                ariaLabel="Key field on the fact table"
                className="h-7 w-full max-w-none"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[10.5px] font-medium text-muted-foreground">
                Key on {rightName || "the joined table"}
              </Label>
              <ChoiceSelect
                value={form.rightField}
                options={rightColumnOptions}
                onChange={(v) => setForm((f) => ({ ...f, rightField: v }))}
                placeholder="Choose a field…"
                ariaLabel="Key field on the joined table"
                className="h-7 w-full max-w-none"
              />
            </div>
          </div>

          {/* the join itself */}
          <div className="space-y-1.5">
            <Label className="text-[10.5px] font-medium text-muted-foreground">Join type</Label>
            <div
              role="radiogroup"
              aria-label="Join type"
              onKeyDown={(e) => {
                if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                  e.preventDefault();
                  const delta = e.key === "ArrowRight" ? 1 : -1;
                  const index = JOIN_OPTIONS.findIndex((o) => o.value === joinType);
                  const next =
                    JOIN_OPTIONS[(index + delta + JOIN_OPTIONS.length) % JOIN_OPTIONS.length];
                  setJoinType(next.value);
                }
              }}
              className="flex overflow-hidden rounded-md border border-border bg-card"
            >
              {JOIN_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={joinType === option.value}
                  title={JOIN_HINT[option.value]}
                  onClick={() => setJoinType(option.value)}
                  className={cn(
                    "h-7 flex-1 px-2.5 text-[11px] transition-colors duration-200 ease-luxe",
                    joinType === option.value
                      ? "bg-gold-soft font-medium text-gold-strong"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <p className="text-[10.5px] leading-relaxed text-muted-foreground">
              {JOIN_HINT[joinType]}
            </p>
          </div>

          {/* the duplicate key column */}
          <div className="flex items-center justify-between gap-3 rounded-md border border-border/70 bg-card/50 px-3 py-2.5">
            <div className="min-w-0">
              <Label className="text-[11px] font-medium text-foreground/90">
                Skip the duplicate key column
              </Label>
              <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted-foreground">
                The joined table&rsquo;s key mirrors the fact table&rsquo;s key.
              </p>
            </div>
            <Switch
              checked={dropRightKey}
              onCheckedChange={setDropRightKey}
              aria-label="Skip the duplicate key column"
              className="scale-90"
            />
          </div>

          {/* the honest preview */}
          <div className="space-y-2">
            <p className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Preview
            </p>

            {!preview ? (
              <p className="rounded-md border border-dashed border-border px-3.5 py-3 text-center text-[11px] leading-relaxed text-muted-foreground">
                Choose the two tables and their keys — the blend previews here.
              </p>
            ) : joinError !== null ? (
              <div
                role="alert"
                className="flex items-start gap-3 rounded-md border border-destructive/30 bg-destructive/[0.06] px-3.5 py-3"
              >
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
                <p className="text-xs leading-relaxed text-muted-foreground">{joinError}</p>
              </div>
            ) : joinResult !== null ? (
              <>
                {stats ? (
                  <div className="space-y-1 rounded-md border border-border/70 bg-card/50 px-3 py-2.5 text-[11px] tabular leading-relaxed text-muted-foreground">
                    <p>
                      <span className="font-medium text-foreground">
                        {stats.resultRows.toLocaleString()} rows
                      </span>{" "}
                      in the blend · {joinResult.columns.length} columns
                    </p>
                    <p>
                      {stats.leftRows.toLocaleString()} fact rows ·{" "}
                      {stats.rightRows.toLocaleString()} joined rows
                    </p>
                    <p>
                      {Math.round(stats.matchRate * 100)}% matched ·{" "}
                      {stats.unmatchedLeftRows.toLocaleString()} unmatched fact ·{" "}
                      {stats.unmatchedRightRows.toLocaleString()} unmatched joined
                    </p>
                    {stats.fanOutLeftRows > 0 ? (
                      <p className="text-gold-strong">
                        {stats.fanOutLeftRows.toLocaleString()} fact rows multiply — each matches
                        several joined rows.
                      </p>
                    ) : null}
                    {stats.fanOutRightRows > 0 ? (
                      <p className="text-gold-strong">
                        {stats.fanOutRightRows.toLocaleString()} joined rows repeat — each matches
                        several fact rows.
                      </p>
                    ) : null}
                  </div>
                ) : null}

                <DataTable
                  columns={joinResult.columns}
                  rows={joinResult.rows}
                  maxRows={PREVIEW_ROWS}
                  showTypes={false}
                  className="rounded-md border border-border bg-card"
                />
                <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                  First {Math.min(PREVIEW_ROWS, joinResult.rows.length).toLocaleString()} of{" "}
                  {joinResult.rows.length.toLocaleString()} rows.
                  {clashCount > 0
                    ? ` Clashing columns arrive qualified as “Table.Column”.`
                    : ""}
                </p>
              </>
            ) : null}
          </div>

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
