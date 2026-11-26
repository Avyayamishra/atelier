"use client";

/**
 * ATELIER — CALCULATED FIELDS SECTION
 *
 * The data panel's ledger of authored fields: every formula the studio
 * has saved for this dataset, each rendered as a quiet study card — the
 * ƒ marker, the name, whether it reads as a measure or a column, the
 * formula itself in mono, and the value it currently folds to. "New
 * field" opens the formula dialog; pencil and bin edit or retire one.
 */

import { useMemo, useState } from "react";
import { FunctionSquare, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { FormulaDialog } from "@/components/analytics/formula-dialog";
import { TinyIconButton } from "@/components/editor/properties/controls";
import { Button } from "@/components/ui/button";
import { runAggregateFormula } from "@/engines/data";
import type { CalculatedField } from "@/engines/data/types";
import { formatMetricValue } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { DatasetRecord } from "@/lib/projects/types";
import { useEditorStore } from "@/stores/use-editor-store";

/* Stable empty snapshot — zustand selectors must return the same
 * reference across reads, or React loops on useSyncExternalStore. */
const NO_FIELDS: CalculatedField[] = [];

/* ------------------------------------------------------------------ *
 * One study card
 * ------------------------------------------------------------------ */

function FieldCard({
  field,
  resolved,
  onEdit,
  onRemove,
}: {
  field: CalculatedField;
  resolved: DatasetRecord | null;
  onEdit: (field: CalculatedField) => void;
  onRemove: (field: CalculatedField) => void;
}) {
  /** The value an aggregate field folds to, over the effective dataset. */
  const value = useMemo<number | null>(() => {
    if (field.context !== "aggregate" || resolved === null || resolved.rows.length === 0) {
      return null;
    }
    try {
      return runAggregateFormula(field.formula, resolved.columns, resolved.rows);
    } catch {
      // the evaluator is total by contract; this is quiet insurance
      return null;
    }
  }, [field, resolved]);

  return (
    <li className="rounded-md border border-border/70 bg-card/50 px-3 py-2.5 transition-colors duration-200 ease-luxe hover:border-gold/40">
      <div className="flex items-center gap-2">
        <FunctionSquare className="size-3 shrink-0 text-gold-strong" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-foreground/90" title={field.name}>
          {field.name}
        </span>
        {field.context === "aggregate" ? (
          <span className="shrink-0 rounded-full bg-gold-soft px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.08em] text-gold-strong">
            measure
          </span>
        ) : (
          <span className="shrink-0 rounded-full border border-border/70 bg-muted px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
            column
          </span>
        )}
        <span className="flex shrink-0 items-center gap-0.5">
          <TinyIconButton onClick={() => onEdit(field)} label={`Edit ${field.name}`}>
            <Pencil className="size-3.5" />
          </TinyIconButton>
          <TinyIconButton onClick={() => onRemove(field)} label={`Remove ${field.name}`}>
            <Trash2 className="size-3.5" />
          </TinyIconButton>
        </span>
      </div>
      <p
        className="mt-1 truncate font-mono text-[10.5px] leading-relaxed text-muted-foreground"
        title={field.formula}
      >
        {field.formula}
      </p>
      <p className="mt-0.5 text-[10.5px] tabular leading-relaxed text-muted-foreground">
        {field.context === "aggregate"
          ? value === null
            ? "reads no value on this data yet"
            : `= ${formatMetricValue(value)}`
          : "per-row values"}
      </p>
    </li>
  );
}

/* ------------------------------------------------------------------ *
 * The section
 * ------------------------------------------------------------------ */

export function CalculatedFieldsSection({ datasetId }: { datasetId: string | null }) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<CalculatedField | null>(null);

  /* Read the record's array directly (a stable reference) — calling the
   * store method here would mint a fresh empty array per read and loop
   * useSyncExternalStore. */
  const fields = useEditorStore((s) => {
    if (datasetId === null) return NO_FIELDS;
    const dataset = s.datasets.find((d) => d.id === datasetId);
    return dataset?.calculatedFields ?? NO_FIELDS;
  });
  const resolved = useEditorStore((s) => (datasetId ? s.resolvedDataset(datasetId) : null));
  const removeCalculatedField = useEditorStore((s) => s.removeCalculatedField);

  const openNew = (): void => {
    setEditing(null);
    setDialogOpen(true);
  };

  const openEdit = (field: CalculatedField): void => {
    setEditing(field);
    setDialogOpen(true);
  };

  const handleRemove = (field: CalculatedField): void => {
    if (datasetId === null) return;
    void removeCalculatedField(datasetId, field.id).then((ok) => {
      if (ok) {
        toast.success("Field removed", {
          description: `“${field.name}” no longer reads on this dataset.`,
        });
      } else {
        toast.error("The field could not be removed", {
          description: "It is still listed — try again in a moment.",
        });
      }
    });
  };

  if (datasetId === null) return null;

  const newFieldButton = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={openNew}
      className={cn(
        "h-7 gap-1.5 rounded-md px-2.5 text-[11px] text-muted-foreground",
        "transition-colors duration-200 ease-luxe hover:border-gold/60 hover:text-foreground",
      )}
    >
      <Plus className="size-3" aria-hidden />
      New field
    </Button>
  );

  return (
    <section className="border-t border-border">
      <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-3.5">
        <p className="eyebrow">
          Calculated fields{fields.length > 0 ? ` · ${fields.length}` : ""}
        </p>
        {newFieldButton}
      </div>

      {fields.length === 0 ? (
        <div className="mx-4 mb-6 rounded-md border border-dashed border-border px-3.5 py-4 text-center">
          <p className="mx-auto max-w-[26rem] text-[11px] leading-relaxed text-muted-foreground">
            No calculated fields yet — author a formula and it becomes a reusable measure.
          </p>
          <div className="mt-3">{newFieldButton}</div>
        </div>
      ) : (
        <ul className="space-y-2 px-4 pb-6 pt-0.5">
          {fields.map((field) => (
            <FieldCard
              key={field.id}
              field={field}
              resolved={resolved}
              onEdit={openEdit}
              onRemove={handleRemove}
            />
          ))}
        </ul>
      )}

      <FormulaDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        datasetId={datasetId}
        field={editing}
      />
    </section>
  );
}
