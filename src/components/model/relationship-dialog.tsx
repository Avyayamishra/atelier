"use client";

/**
 * ATELIER — RELATIONSHIP DIALOG
 *
 * Where an edge of the data model is authored: two tables, two key
 * fields, and the study's live evidence — the key pairs the detector
 * verifies between the chosen tables, offered as one-click drafts with
 * their match rate, cardinality and distinct counts. A pair picked by
 * hand is accepted as many-to-one, quietly marked unverified.
 */

import { useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { ChoiceSelect } from "@/components/editor/properties/controls";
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
import { detectRelationshipCandidates } from "@/engines/data";
import type {
  Relationship,
  RelationshipCandidate,
} from "@/engines/data/types";
import { newId } from "@/lib/projects/store";
import type { DatasetRecord } from "@/lib/projects/types";
import { cn } from "@/lib/utils";
import { useEditorStore } from "@/stores/use-editor-store";

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

/** Identity of a key pair between two tables, orientation-independent. */
function pairKeyOf(
  leftDatasetId: string,
  leftField: string,
  rightDatasetId: string,
  rightField: string,
): string {
  return [leftDatasetId, leftField, rightDatasetId, rightField].sort().join("→");
}

interface RelationshipForm {
  leftId: string;
  rightId: string;
  leftField: string;
  rightField: string;
}

const EMPTY_FORM: RelationshipForm = {
  leftId: "",
  rightId: "",
  leftField: "",
  rightField: "",
};

/** The form's opening state — the edge being edited, or a fresh pair. */
function seedForm(
  relationship: Relationship | null,
  datasets: DatasetRecord[],
): RelationshipForm {
  if (relationship) {
    return {
      leftId: relationship.leftDatasetId,
      rightId: relationship.rightDatasetId,
      leftField: relationship.leftField,
      rightField: relationship.rightField,
    };
  }
  const bases = datasets.filter((d) => d.kind !== "derived");
  const left = bases[0] ?? datasets[0] ?? null;
  const right =
    bases.find((d) => d.id !== left?.id) ??
    datasets.find((d) => d.id !== left?.id) ??
    null;
  return {
    leftId: left?.id ?? "",
    rightId: right?.id ?? "",
    leftField: "",
    rightField: "",
  };
}

/* ------------------------------------------------------------------ *
 * The dialog
 * ------------------------------------------------------------------ */

export function RelationshipDialog({
  open,
  onOpenChange,
  relationship = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** present = edit that edge; absent = author a new one */
  relationship?: Relationship | null;
}) {
  const datasets = useEditorStore((s) => s.datasets);
  const relationships = useEditorStore((s) => s.relationships);
  const applyRelationships = useEditorStore((s) => s.applyRelationships);

  const [form, setForm] = useState<RelationshipForm>(EMPTY_FORM);
  const [seeded, setSeeded] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  /* Re-seed the draft whenever the dialog opens (or retargets an edge).
   * Render-phase adjustment (React docs) — the lint config rejects the
   * set-state-in-effect variant. */
  const seedKey = open ? `open:${relationship?.id ?? "new"}` : null;
  if (seedKey !== seeded) {
    setSeeded(seedKey);
    if (seedKey !== null) setForm(seedForm(relationship, datasets));
  }

  /* The effective (prepared) views — field lists and detection both
   * read the grids the blends would actually join. */
  const leftResolved = useEditorStore((s) =>
    form.leftId ? s.resolvedDataset(form.leftId) : null,
  );
  const rightResolved = useEditorStore((s) =>
    form.rightId ? s.resolvedDataset(form.rightId) : null,
  );

  const datasetOptions = useMemo(
    () => datasets.map((d) => ({ value: d.id, label: d.name })),
    [datasets],
  );
  const leftColumnOptions = useMemo(
    () => (leftResolved?.columns ?? []).map((c) => ({ value: c.name, label: c.name })),
    [leftResolved],
  );
  const rightColumnOptions = useMemo(
    () => (rightResolved?.columns ?? []).map((c) => ({ value: c.name, label: c.name })),
    [rightResolved],
  );

  const distinctTables =
    form.leftId !== "" && form.rightId !== "" && form.leftId !== form.rightId;

  /* Live hints — the pair-specific key study over the two resolved grids. */
  const hints = useMemo<RelationshipCandidate[]>(() => {
    if (!leftResolved || !rightResolved || !distinctTables) return [];
    const grids = [
      {
        id: leftResolved.id,
        name: leftResolved.name,
        columns: leftResolved.columns,
        rows: leftResolved.rows,
      },
      {
        id: rightResolved.id,
        name: rightResolved.name,
        columns: rightResolved.columns,
        rows: rightResolved.rows,
      },
    ];
    return detectRelationshipCandidates(grids).slice(0, 6);
  }, [leftResolved, rightResolved, distinctTables]);

  /* The hint that describes the currently chosen pair, if any. */
  const activeHint = useMemo<RelationshipCandidate | null>(() => {
    if (form.leftField === "" || form.rightField === "") return null;
    const key = pairKeyOf(form.leftId, form.leftField, form.rightId, form.rightField);
    return (
      hints.find(
        (h) => pairKeyOf(h.leftDatasetId, h.leftField, h.rightDatasetId, h.rightField) === key,
      ) ?? null
    );
  }, [form.leftId, form.leftField, form.rightId, form.rightField, hints]);

  const leftName = datasets.find((d) => d.id === form.leftId)?.name ?? "the left table";
  const rightName = datasets.find((d) => d.id === form.rightId)?.name ?? "the right table";

  const canSave = Boolean(
    distinctTables && form.leftField !== "" && form.rightField !== "" && !saving,
  );

  /** Map a hint's orientation onto the dialog's current left/right tables. */
  const pickHint = (hint: RelationshipCandidate): void => {
    setForm((f) => {
      const leftField = hint.leftDatasetId === f.leftId ? hint.leftField : hint.rightField;
      const rightField = hint.leftDatasetId === f.leftId ? hint.rightField : hint.leftField;
      return { ...f, leftField, rightField };
    });
  };

  const handleSave = (): void => {
    if (!canSave) return;
    const pairKey = pairKeyOf(form.leftId, form.leftField, form.rightId, form.rightField);
    const saved: Relationship = {
      id: relationship?.id ?? newId(),
      leftDatasetId: form.leftId,
      leftField: form.leftField,
      rightDatasetId: form.rightId,
      rightField: form.rightField,
      cardinality: activeHint?.cardinality ?? relationship?.cardinality ?? "many-to-one",
      detected: relationship ? relationship.detected : false,
      matchRate: activeHint?.matchRate ?? relationship?.matchRate,
      createdAt: relationship?.createdAt ?? Date.now(),
    };
    const next = [
      ...relationships.filter(
        (r) =>
          r.id !== relationship?.id &&
          pairKeyOf(r.leftDatasetId, r.leftField, r.rightDatasetId, r.rightField) !== pairKey,
      ),
      saved,
    ];
    setSaving(true);
    void applyRelationships(next).then((ok) => {
      setSaving(false);
      if (!ok) return; // the store explains the failure
      toast.success(relationship ? "Relationship updated" : "Relationship added", {
        description: `${leftName}.${form.leftField} → ${rightName}.${form.rightField} now threads the model.`,
      });
      onOpenChange(false);
    });
  };

  const handleRemove = (): void => {
    if (!relationship || saving) return;
    setSaving(true);
    void applyRelationships(relationships.filter((r) => r.id !== relationship.id)).then((ok) => {
      setSaving(false);
      if (!ok) return;
      toast.success("Relationship removed", {
        description: "The edge is gone — blends already made keep their rows.",
      });
      onOpenChange(false);
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-0 overflow-y-auto p-0 sm:max-w-md">
        <DialogHeader className="px-6 pb-3 pt-6 text-left">
          <p className="eyebrow">Relationship</p>
          <DialogTitle className="font-display text-lg font-semibold leading-tight">
            {relationship ? "An edge, re-drawn" : "Connect tables"}
          </DialogTitle>
          <DialogDescription className="text-[11.5px] leading-relaxed">
            Declare which field of one table identifies rows of another — blends follow these threads.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 px-6 pb-6">
          {/* the two tables */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-[10.5px] font-medium text-muted-foreground">Left table</Label>
              <ChoiceSelect
                value={form.leftId}
                options={datasetOptions}
                onChange={(v) =>
                  setForm((f) => ({
                    ...f,
                    leftId: v,
                    leftField: f.leftId === v ? f.leftField : "",
                  }))
                }
                placeholder="Choose a table…"
                ariaLabel="Left table"
                className="h-7 w-full max-w-none"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[10.5px] font-medium text-muted-foreground">Right table</Label>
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
                ariaLabel="Right table"
                className="h-7 w-full max-w-none"
              />
            </div>
          </div>

          {form.leftId !== "" && form.rightId !== "" && !distinctTables ? (
            <p className="text-[10.5px] leading-relaxed text-muted-foreground">
              Choose two different tables — an edge needs both ends.
            </p>
          ) : null}

          {/* the two key fields */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-[10.5px] font-medium text-muted-foreground">
                Key on {leftName}
              </Label>
              <ChoiceSelect
                value={form.leftField}
                options={leftColumnOptions}
                onChange={(v) => setForm((f) => ({ ...f, leftField: v }))}
                placeholder="Choose a field…"
                ariaLabel="Key field on the left table"
                className="h-7 w-full max-w-none"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[10.5px] font-medium text-muted-foreground">
                Key on {rightName}
              </Label>
              <ChoiceSelect
                value={form.rightField}
                options={rightColumnOptions}
                onChange={(v) => setForm((f) => ({ ...f, rightField: v }))}
                placeholder="Choose a field…"
                ariaLabel="Key field on the right table"
                className="h-7 w-full max-w-none"
              />
            </div>
          </div>

          {/* cardinality of the chosen pair */}
          <div className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-card/50 px-2.5 py-2">
            <span className="text-[10.5px] font-medium text-muted-foreground">Cardinality</span>
            {activeHint ? (
              <span className="text-[11px] tabular text-foreground">
                {activeHint.cardinality}
                <span className="text-muted-foreground">
                  {" "}
                  · {Math.round(activeHint.matchRate * 100)}% match
                </span>
              </span>
            ) : (
              <span className="text-[11px] text-muted-foreground/70">
                unverified — read as many-to-one
              </span>
            )}
          </div>

          {/* the study's live key pairs */}
          {hints.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Verified key pairs
              </p>
              <ul className="space-y-1.5">
                {hints.map((hint) => {
                  const isActive = activeHint === hint;
                  const isBest = hint === hints[0];
                  return (
                    <li
                      key={pairKeyOf(
                        hint.leftDatasetId,
                        hint.leftField,
                        hint.rightDatasetId,
                        hint.rightField,
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => pickHint(hint)}
                        aria-pressed={isActive}
                        aria-label={`Use ${hint.leftField} and ${hint.rightField} as the key pair`}
                        className={cn(
                          "flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left transition-colors duration-200 ease-luxe",
                          isActive
                            ? "border-gold bg-gold-soft/40"
                            : isBest
                              ? "border-gold/60 hover:bg-gold-soft/30"
                              : "border-border hover:border-gold/40",
                        )}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[11px] text-foreground/90">
                            {hint.leftField}
                            <span className="mx-1 text-gold-strong" aria-hidden>
                              ↔
                            </span>
                            {hint.rightField}
                          </span>
                          <span className="mt-0.5 block truncate text-[9.5px] tabular text-muted-foreground">
                            {Math.round(hint.matchRate * 100)}% match · {hint.cardinality} ·{" "}
                            {hint.leftDistinct} of {hint.rightDistinct} values
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : distinctTables ? (
            <p className="text-[10.5px] leading-relaxed text-muted-foreground">
              No key pair between these tables was detected — pick the fields by hand above.
            </p>
          ) : null}
        </div>

        <DialogFooter className="border-t border-border px-6 py-4">
          {relationship ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={handleRemove}
              className="border-destructive/40 text-destructive transition-colors duration-200 ease-luxe hover:bg-destructive/10 hover:text-destructive sm:mr-auto"
            >
              Remove edge
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={saving}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button type="button" size="sm" disabled={!canSave} onClick={handleSave}>
            {saving ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : null}
            {relationship ? "Save changes" : "Add relationship"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
