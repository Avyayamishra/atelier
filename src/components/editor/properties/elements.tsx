"use client";

import { useState } from "react";
import { Upload } from "lucide-react";
import { toast } from "sonner";

import type { CanvasNode, TableBinding, FilterBinding } from "@/engines/editor/types";
import { STYLE_SWATCHES } from "@/engines/editor/types";
import type {
  DividerNodeSpec,
  FilterNodeSpec,
  ImageNodeSpec,
  InsightNodeSpec,
  ShapeNodeSpec,
  TextNodeSpec,
  TableNodeSpec,
} from "@/engines/viz/types";
import type { DatasetRecord } from "@/lib/projects/types";
import { useDesignStore } from "@/stores/use-design-store";
import {
  ChoiceSelect,
  DraftInput,
  FieldSelect,
  Row,
  Section,
  SliderRow,
  ToggleRow,
  type ColumnOption,
  type LabeledOption,
} from "./controls";
import { TypographySection } from "./common";
import { cn } from "@/lib/utils";

/**
 * ATELIER — TABLE · TEXT · INSIGHT · IMAGE · SHAPE · DIVIDER · FILTER
 *
 * The remaining kind panels — each with only the controls that matter
 * for its element, each working in place.
 */

const AGG_OPTIONS: LabeledOption[] = [
  { value: "sum", label: "Sum" },
  { value: "avg", label: "Average" },
  { value: "count", label: "Count rows" },
  { value: "count-distinct", label: "Count distinct" },
  { value: "min", label: "Minimum" },
  { value: "max", label: "Maximum" },
  { value: "median", label: "Median" },
  { value: "stddev", label: "Std deviation" },
  { value: "variance", label: "Variance" },
  { value: "percentile", label: "Percentile" },
];

/* ------------------------------------------------------------------ *
 * Table
 * ------------------------------------------------------------------ */

export function TableProperties({
  node,
  datasets,
  columnsFor,
}: {
  node: CanvasNode;
  datasets: DatasetRecord[];
  columnsFor: (ds: DatasetRecord) => ColumnOption[];
}) {
  const updateNode = useDesignStore((s) => s.updateNode);
  const binding = (node.binding as TableBinding | null) ?? null;
  const spec = node.spec as TableNodeSpec;
  const ds = datasets.find((d) => d.id === binding?.datasetId) ?? null;
  const columns = ds ? columnsFor(ds) : [];
  const measures = columns.filter((c) => c.role === "measure" || (c.calculated && c.type === "number"));

  const setBinding = (patch: Partial<TableBinding>) => {
    if (!binding) return;
    updateNode(node.id, { binding: { ...binding, ...patch } });
  };

  if (!binding || !ds) {
    return (
      <Section label="Data" hint="Bind the table to a dataset to rank its rows live.">
        <Row label="Dataset" stacked>
          <ChoiceSelect
            value=""
            options={datasets.map((d) => ({ value: d.id, label: d.name }))}
            placeholder="Choose a dataset…"
            ariaLabel="Dataset"
            onChange={(v) => {
              const target = datasets.find((d) => d.id === v) ?? null;
              if (!target) return;
              const cols = columnsFor(target);
              const dimension = cols.find((c) => c.role === "dimension" || c.role === "geography")?.name ?? "";
              const measures2 = cols.filter((c) => c.role === "measure").slice(0, 3).map((c) => c.name);
              updateNode(node.id, {
                binding: {
                  datasetId: v,
                  dimension,
                  measures: measures2,
                  agg: "sum",
                  limit: 8,
                  showShare: true,
                } satisfies TableBinding,
              });
            }}
          />
        </Row>
      </Section>
    );
  }

  return (
    <>
      <Section label="Data">
        <Row label="Dataset" stacked>
          <ChoiceSelect
            value={binding.datasetId}
            options={datasets.map((d) => ({ value: d.id, label: d.name }))}
            ariaLabel="Dataset"
            onChange={(v) => {
              const target = datasets.find((d) => d.id === v) ?? null;
              if (!target) return;
              const cols = columnsFor(target);
              setBinding({
                datasetId: v,
                dimension: cols.find((c) => c.role === "dimension" || c.role === "geography")?.name ?? binding.dimension,
                measures: cols.filter((c) => c.role === "measure").slice(0, 3).map((c) => c.name).length > 0
                  ? cols.filter((c) => c.role === "measure").slice(0, 3).map((c) => c.name)
                  : binding.measures,
              });
            }}
          />
        </Row>
        <Row label="Rows ranked by" stacked>
          <FieldSelect
            value={binding.dimension}
            columns={columns.filter((c) => c.role === "dimension" || c.role === "geography")}
            placeholder="Choose the dimension…"
            onChange={(v) => setBinding({ dimension: v })}
          />
        </Row>
        <Row label="Aggregation" stacked>
          <ChoiceSelect
            value={binding.agg}
            options={AGG_OPTIONS}
            onChange={(v) => setBinding({ agg: v as TableBinding["agg"] })}
          />
        </Row>
      </Section>

      <Section label="Columns" hint="Up to four measures beside the dimension.">
        <div className="space-y-1">
          {measures.map((c) => {
            const checked = binding.measures.includes(c.name);
            return (
              <button
                key={c.name}
                type="button"
                onClick={() => {
                  const has = binding.measures.includes(c.name);
                  if (has && binding.measures.length <= 1) return;
                  setBinding({
                    measures: has
                      ? binding.measures.filter((m) => m !== c.name)
                      : [...binding.measures, c.name].slice(0, 4),
                  });
                }}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[11px] transition-colors",
                  checked ? "border-gold/50 bg-gold-soft/60" : "border-border hover:border-gold/30",
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "size-2 shrink-0 rounded-full border",
                    checked ? "border-gold bg-gold" : "border-muted-foreground/50",
                  )}
                />
                <span className="truncate">{c.name}</span>
                <span className="ml-auto text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
                  {c.presentation ?? c.type}
                </span>
              </button>
            );
          })}
        </div>
        <ToggleRow
          label="Share-of-total column"
          checked={binding.showShare !== false}
          onChange={(v) => setBinding({ showShare: v })}
        />
      </Section>

      <Section label="Rows">
        <SliderRow
          label="Entries shown"
          value={binding.limit}
          min={3}
          max={20}
          onChange={(v) => setBinding({ limit: Math.round(v) })}
        />
      </Section>

      <Section label="Card title" defaultOpen={false}>
        <DraftInput
          value={node.title ?? ""}
          ariaLabel="Table title"
          className="w-full"
          maxLength={80}
          onChange={(v) => updateNode(node.id, { title: v })}
        />
      </Section>
      <p className="px-3.5 pb-3.5 text-[10px] text-muted-foreground">
        {(spec.rows.length ?? 0)} rows × {(spec.columns.length ?? 0)} columns in view
      </p>
    </>
  );
}

/* ------------------------------------------------------------------ *
 * Text · title · subtitle · insight
 * ------------------------------------------------------------------ */

export function TextProperties({ node }: { node: CanvasNode }) {
  const updateNode = useDesignStore((s) => s.updateNode);
  const spec = node.spec as TextNodeSpec;
  const isTitleish = node.kind === "title" || node.kind === "subtitle";
  return (
    <>
      <Section label="Content">
        <DraftInput
          value={spec.text}
          ariaLabel="Text content"
          className="w-full"
          maxLength={400}
          onChange={(v) => updateNode(node.id, { spec: { ...spec, text: v } })}
        />
        {!isTitleish ? (
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            Double-click the element on the canvas to edit it in place.
          </p>
        ) : (
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            Double-click the headline itself to rewrite it where it stands.
          </p>
        )}
      </Section>
      <TypographySection
        node={node}
        spec={spec}
        apply={(patch) => updateNode(node.id, { spec: { ...spec, ...(patch as Partial<TextNodeSpec>) } })}
      />
    </>
  );
}

export function InsightProperties({ node }: { node: CanvasNode }) {
  const updateNode = useDesignStore((s) => s.updateNode);
  const spec = node.spec as InsightNodeSpec;
  const [draftLines, setDraftLines] = useState(spec.lines.join("\n"));
  return (
    <>
      <Section label="Content">
        <Row stacked label="Heading">
          <DraftInput
            value={spec.heading}
            ariaLabel="Insight heading"
            className="w-full"
            maxLength={80}
            onChange={(v) => updateNode(node.id, { spec: { ...spec, heading: v } })}
          />
        </Row>
        <Row stacked label="Observations — one per line">
          <textarea
            value={draftLines}
            rows={5}
            maxLength={600}
            aria-label="Insight lines"
            className="w-full rounded-md border border-border bg-background px-2.5 py-2 text-[11.5px] leading-relaxed outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-gold/60"
            onChange={(e) => setDraftLines(e.target.value)}
            onBlur={() => {
              const lines = draftLines.split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
              if (lines.length > 0 && lines.join("\n") !== spec.lines.join("\n")) {
                updateNode(node.id, { spec: { ...spec, lines } });
              }
            }}
          />
        </Row>
        <p className="text-[10px] leading-relaxed text-muted-foreground">
          Double-click the card on the canvas to edit it in place.
        </p>
      </Section>
      <TypographySection
        node={node}
        spec={spec}
        apply={(patch) => updateNode(node.id, { spec: { ...spec, ...(patch as Partial<InsightNodeSpec>) } })}
      />
    </>
  );
}

/* ------------------------------------------------------------------ *
 * Image
 * ------------------------------------------------------------------ */

export function ImageProperties({ node }: { node: CanvasNode }) {
  const updateNode = useDesignStore((s) => s.updateNode);
  const spec = node.spec as ImageNodeSpec;
  const [urlDraft, setUrlDraft] = useState(spec.src?.startsWith("data:") ? "" : (spec.src ?? ""));

  const onFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 4_000_000) {
      toast.error("That image is too large", { description: "Keep uploads under 4 MB — the board stores them locally." });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      updateNode(node.id, { spec: { ...spec, src: String(reader.result), alt: file.name } });
      toast.success("Image placed", { description: `${file.name} — stored on this device only.` });
    };
    reader.readAsDataURL(file);
  };

  return (
    <Section label="Image">
      <Row stacked label="Link">
        <div className="flex items-center gap-1.5">
          <DraftInput
            value={urlDraft}
            placeholder="https://…"
            ariaLabel="Image URL"
            className="w-full"
            onChange={(v) => {
              setUrlDraft(v);
              if (v.trim()) updateNode(node.id, { spec: { ...spec, src: v.trim() } });
            }}
          />
        </div>
      </Row>
      <Row stacked label="Or upload — stays on this device">
        <label className="flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-border px-3 py-2 text-[10.5px] text-muted-foreground transition-colors hover:border-gold/50 hover:text-foreground">
          <Upload className="size-3.5" />
          Choose an image…
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => onFile(e.target.files?.[0])}
          />
        </label>
      </Row>
      <Row label="Fit" stacked>
        <div className="flex items-center gap-1.5">
          {(["cover", "contain", "fill"] as const).map((fit) => (
            <button
              key={fit}
              type="button"
              onClick={() => updateNode(node.id, { spec: { ...spec, fit } })}
              className={cn(
                "rounded-md border px-2.5 py-1 text-[10.5px] capitalize transition-colors",
                spec.fit === fit
                  ? "border-gold/60 bg-gold-soft"
                  : "border-border text-muted-foreground hover:border-gold/40",
              )}
            >
              {fit}
            </button>
          ))}
        </div>
      </Row>
      <Row stacked label="Alt text">
        <DraftInput
          value={spec.alt}
          ariaLabel="Alt text"
          className="w-full"
          maxLength={120}
          onChange={(v) => updateNode(node.id, { spec: { ...spec, alt: v } })}
        />
      </Row>
    </Section>
  );
}

/* ------------------------------------------------------------------ *
 * Shape · divider
 * ------------------------------------------------------------------ */

export function ShapeProperties({ node }: { node: CanvasNode }) {
  const updateNode = useDesignStore((s) => s.updateNode);
  const spec = node.spec as ShapeNodeSpec;
  return (
    <Section label="Shape">
      {spec.shape === "line" ? (
        <SliderRow
          label="Thickness"
          value={spec.strokeWidth || 2}
          min={1}
          max={12}
          onChange={(v) => updateNode(node.id, { spec: { ...spec, strokeWidth: Math.round(v) } })}
          suffix="px"
        />
      ) : null}
      <Row label="Fill" stacked>
        <div className="flex items-center gap-1.5">
          {STYLE_SWATCHES.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-label={`Fill ${s.label}`}
              title={s.label}
              onClick={() => updateNode(node.id, { spec: { ...spec, fill: s.id } })}
              className={cn(
                "size-6 rounded-md border border-border shadow-sm transition-transform hover:scale-110",
                spec.fill === s.id && "ring-1 ring-gold ring-offset-1",
              )}
              style={{ backgroundColor: s.value }}
            />
          ))}
          <button
            type="button"
            aria-label="No fill"
            title="No fill"
            onClick={() => updateNode(node.id, { spec: { ...spec, fill: null } })}
            className={cn(
              "flex size-6 items-center justify-center rounded-md border border-border",
              spec.fill === null && "ring-1 ring-gold ring-offset-1",
            )}
          >
            <span className="h-px w-3.5 rotate-45 bg-destructive/70" aria-hidden />
          </button>
        </div>
      </Row>
      {spec.shape !== "line" ? (
        <>
          <Row label="Outline" stacked>
            <div className="flex items-center gap-1.5">
              {STYLE_SWATCHES.slice(0, 5).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-label={`Outline ${s.label}`}
                  title={s.label}
                  onClick={() => updateNode(node.id, { spec: { ...spec, stroke: s.id, strokeWidth: 1 } })}
                  className={cn(
                    "size-6 rounded-md border border-border shadow-sm transition-transform hover:scale-110",
                    spec.stroke === s.id && "ring-1 ring-gold ring-offset-1",
                  )}
                  style={{ backgroundColor: s.value }}
                />
              ))}
              <button
                type="button"
                aria-label="No outline"
                title="No outline"
                onClick={() => updateNode(node.id, { spec: { ...spec, stroke: null, strokeWidth: 0 } })}
                className={cn(
                  "flex size-6 items-center justify-center rounded-md border border-border",
                  spec.stroke === null && "ring-1 ring-gold ring-offset-1",
                )}
              >
                <span className="h-px w-3.5 rotate-45 bg-destructive/70" aria-hidden />
              </button>
            </div>
          </Row>
          {spec.stroke ? (
            <SliderRow
              label="Outline width"
              value={spec.strokeWidth || 1}
              min={1}
              max={6}
              onChange={(v) => updateNode(node.id, { spec: { ...spec, strokeWidth: Math.round(v) } })}
              suffix="px"
            />
          ) : null}
        </>
      ) : null}
    </Section>
  );
}

export function DividerProperties({ node }: { node: CanvasNode }) {
  const updateNode = useDesignStore((s) => s.updateNode);
  const spec = node.spec as DividerNodeSpec;
  return (
    <Section label="Rule">
      <SliderRow
        label="Thickness"
        value={spec.thickness}
        min={1}
        max={8}
        onChange={(v) => updateNode(node.id, { spec: { ...spec, thickness: Math.round(v) } })}
        suffix="px"
      />
      <Row label="Colour" stacked>
        <div className="flex items-center gap-1.5">
          {STYLE_SWATCHES.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-label={`Colour ${s.label}`}
              title={s.label}
              onClick={() => updateNode(node.id, { spec: { ...spec, color: s.id } })}
              className={cn(
                "size-6 rounded-md border border-border shadow-sm transition-transform hover:scale-110",
                spec.color === s.id && "ring-1 ring-gold ring-offset-1",
              )}
              style={{ backgroundColor: s.value }}
            />
          ))}
        </div>
      </Row>
      <ToggleRow
        label="Fading gradient"
        checked={spec.gradient}
        onChange={(v) => updateNode(node.id, { spec: { ...spec, gradient: v } })}
      />
    </Section>
  );
}

/* ------------------------------------------------------------------ *
 * Filter control
 * ------------------------------------------------------------------ */

/** phase 7 — the six presentations of a filter, one per column temperament */
const FILTER_STYLE_OPTIONS: { value: FilterNodeSpec["style"]; label: string; title: string }[] = [
  { value: "pills", label: "Pills", title: "One value, as pills" },
  { value: "select", label: "Dropdown", title: "One value, from a dropdown" },
  { value: "multiselect", label: "Multi-select", title: "Many values, checked in a popover" },
  { value: "search", label: "Search", title: "Type to narrow, click to toggle" },
  { value: "daterange", label: "Date range", title: "A from/to date window" },
  { value: "range", label: "Range slider", title: "A two-thumb numeric slider" },
];

export function FilterProperties({
  node,
  datasets,
  columnsFor,
}: {
  node: CanvasNode;
  datasets: DatasetRecord[];
  columnsFor: (ds: DatasetRecord) => ColumnOption[];
}) {
  const updateNode = useDesignStore((s) => s.updateNode);
  const binding = (node.binding as FilterBinding | null) ?? null;
  const spec = node.spec as FilterNodeSpec;
  const ds = datasets.find((d) => d.id === binding?.datasetId) ?? null;
  const columns = ds ? columnsFor(ds) : [];
  /** controls authored before phase 7 carry no style — pills is the house default */
  const currentStyle: FilterNodeSpec["style"] = spec.style ?? "pills";
  const bound = Boolean(binding && binding.field);

  /** the control style that suits a column's type — dates ride a from/to
   *  window, numbers a two-thumb slider, text keeps any list style */
  const styleForColumn = (column: ColumnOption | undefined): FilterNodeSpec["style"] => {
    if (column?.type === "date") return "daterange";
    if (column?.type === "number") return "range";
    return currentStyle === "select" || currentStyle === "multiselect" || currentStyle === "search"
      ? currentStyle
      : "pills";
  };

  /** bind (or re-bind) a field, switching the control style to suit the column */
  const bindField = (datasetId: string, field: string, column: ColumnOption | undefined) => {
    updateNode(node.id, {
      binding: {
        datasetId,
        field,
        scope: binding?.scope,
      } satisfies FilterBinding,
      spec: {
        ...spec,
        label: field || spec.label,
        style: styleForColumn(column),
      },
      title: field || spec.label,
    });
  };

  return (
    <>
      <Section
        label="Data"
        hint="All-pages filters follow the reader across every sheet; page-scoped ones rest while their sheet is away."
      >
        <Row label="Dataset" stacked>
          <ChoiceSelect
            value={binding?.datasetId ?? ""}
            options={datasets.map((d) => ({ value: d.id, label: d.name }))}
            placeholder="Choose a dataset…"
            ariaLabel="Dataset"
            onChange={(v) => {
              const target = datasets.find((d) => d.id === v) ?? null;
              const cols = target ? columnsFor(target) : [];
              const field =
                cols.find((c) => c.role === "dimension" || c.role === "geography")?.name ?? "";
              bindField(v, field, cols.find((c) => c.name === field));
            }}
          />
        </Row>
        {ds ? (
          <Row label="Field" stacked>
            <FieldSelect
              value={binding?.field ?? ""}
              columns={columns}
              placeholder="Filter by…"
              onChange={(v) => {
                const field = v === "__none__" ? "" : v;
                bindField(ds.id, field, columns.find((c) => c.name === field));
              }}
            />
          </Row>
        ) : null}
        {bound ? (
          <Row label="Scope" stacked>
            <div className="flex items-center gap-1.5">
              {(["page", "all-pages"] as const).map((scope) => {
                const active = (binding?.scope ?? "all-pages") === scope;
                return (
                  <button
                    key={scope}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      if (!binding) return;
                      updateNode(node.id, { binding: { ...binding, scope } });
                    }}
                    className={cn(
                      "rounded-md border px-2.5 py-1 text-[10.5px] transition-colors",
                      active
                        ? "border-gold/60 bg-gold-soft"
                        : "border-border text-muted-foreground hover:border-gold/40",
                    )}
                  >
                    {scope === "page" ? "This page" : "All pages"}
                  </button>
                );
              })}
            </div>
          </Row>
        ) : null}
      </Section>
      <Section label="Control">
        {bound ? (
          <Row label="Style" stacked>
            <div className="flex flex-wrap items-center gap-1">
              {FILTER_STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  title={opt.title}
                  aria-pressed={currentStyle === opt.value}
                  onClick={() => updateNode(node.id, { spec: { ...spec, style: opt.value } })}
                  className={cn(
                    "rounded-md border px-2 py-1 text-[10.5px] transition-colors",
                    currentStyle === opt.value
                      ? "border-gold/60 bg-gold-soft"
                      : "border-border text-muted-foreground hover:border-gold/40",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </Row>
        ) : null}
        <Row stacked label="Label">
          <DraftInput
            value={spec.label}
            ariaLabel="Filter label"
            className="w-full"
            maxLength={40}
            onChange={(v) => updateNode(node.id, { spec: { ...spec, label: v } })}
          />
        </Row>
      </Section>
    </>
  );
}
