"use client";

import { useMemo } from "react";
import { Lock, LockOpen, Sparkles } from "lucide-react";

import type { CanvasNode } from "@/engines/editor/types";
import { CANVAS_PRESETS, type CanvasBackground } from "@/engines/editor/types";
import { activeNodes, useDesignStore } from "@/stores/use-design-store";
import { useEditorStore } from "@/stores/use-editor-store";
import { resolveDataset } from "@/engines/data";
import { MetricProperties } from "./properties/metric";
import { ChartProperties } from "./properties/chart";
import {
  DividerProperties,
  FilterProperties,
  ImageProperties,
  InsightProperties,
  ShapeProperties,
  TableProperties,
  TextProperties,
} from "./properties/elements";
import {
  FrameSection,
  LayerSection,
  PositionSection,
  WhySection,
} from "./properties/common";
import {
  ChoiceSelect,
  DraftInput,
  Row,
  Section,
  ToggleRow,
  type ColumnOption,
} from "./properties/controls";
import { CHART_LABEL } from "@/engines/editor/factory";
import { cn } from "@/lib/utils";

/**
 * ATELIER — THE PROPERTIES PANEL
 *
 * The right-hand side of the editor. Select an element and its controls
 * appear here — contextual, in place, never in a modal. Select nothing
 * and the page itself takes the seat: paper, grid, the board's title.
 */

const PAPERS = [
  { value: "ivory", label: "Ivory — warm, daytime" },
  { value: "white", label: "White — bright paper" },
  { value: "ink", label: "Ink — charcoal board" },
];

function kindLabelOf(node: CanvasNode): string {
  if (node.kind === "chart") {
    const chartKind = (node.binding as { chartKind?: string } | null)?.chartKind;
    return chartKind ? CHART_LABEL[chartKind as keyof typeof CHART_LABEL] ?? "Chart" : "Chart";
  }
  switch (node.kind) {
    case "metric":
      return "KPI card";
    case "table":
      return "Data table";
    case "insight":
      return "Insight card";
    case "title":
      return "Title";
    case "subtitle":
      return "Subtitle";
    case "text":
      return "Text block";
    case "image":
      return "Image";
    case "shape":
      return "Shape";
    case "divider":
      return "Divider";
    case "filter":
      return "Filter control";
    default:
      return "Element";
  }
}

function layerNameOf(node: CanvasNode): string {
  return node.name ?? node.title ?? kindLabelOf(node);
}

/** Column options with roles, for the field pickers — phase 6 reads the
 *  PREPARED dataset (transform pipeline folded, row-level calculated
 *  fields appended) and surfaces aggregate calculated fields as their
 *  own group of selectable measures. */
export function useColumnsFor(): (ds: import("@/lib/projects/types").DatasetRecord) => ColumnOption[] {
  return (ds) => {
    const resolved = resolveDataset(ds);
    const base: ColumnOption[] = resolved.columns.map((col) => {
      const index = ds.columns.findIndex(
        (c) => c.name.toLowerCase() === col.name.toLowerCase(),
      );
      const profile = index >= 0 ? ds.profile.columns[index] : resolved.profile.columns.find((p) => p.name === col.name);
      return {
        name: col.name,
        type: col.type,
        role:
          (ds.calculatedFields ?? []).some(
            (f) => f.context === "row" && f.name.toLowerCase() === col.name.toLowerCase(),
          )
            ? "calculated"
            : profile?.role ?? (col.type === "number" ? "measure" : "dimension"),
        presentation: profile?.presentation ?? col.presentation,
      };
    });
    const aggregates = (ds.calculatedFields ?? [])
      .filter((f) => f.context === "aggregate")
      .map((f): ColumnOption => ({
        name: f.name,
        type: "number",
        role: "calculated",
        presentation: f.presentation,
        calculated: true,
      }));
    return [...base, ...aggregates];
  };
}

export function PropertiesPanel() {
  const doc = useDesignStore((s) => s.doc);
  const canvas = useDesignStore((s) => s.canvas);
  const activePage = useDesignStore((s) => s.activePage);
  const selection = useDesignStore((s) => s.selection);
  const snapToGrid = useDesignStore((s) => s.snapToGrid);
  const setCanvas = useDesignStore((s) => s.setCanvas);
  const setDocMeta = useDesignStore((s) => s.setDocMeta);
  const setSnapToGrid = useDesignStore((s) => s.setSnapToGrid);
  const renameNode = useDesignStore((s) => s.renameNode);
  const toggleNodeLock = useDesignStore((s) => s.toggleNodeLock);
  const toggleNodeHidden = useDesignStore((s) => s.toggleNodeHidden);
  const datasets = useEditorStore((s) => s.datasets);
  const columnsFor = useColumnsFor();

  const nodes = useMemo(
    () => (doc ? activeNodes({ doc, activePage }) : []),
    [doc, activePage],
  );
  const selected = nodes.filter((n) => selection.includes(n.id));

  /* ---------------------------------------------------------------- *
   * No selection — the page and the board itself take the seat
   * ---------------------------------------------------------------- */
  if (selected.length === 0) {
    const page = doc?.pages[activePage];
    return (
      <div className="flex h-full flex-col overflow-y-auto">
        <div className="border-b border-border px-3.5 pb-3 pt-4">
          <p className="eyebrow">Properties</p>
          <h3 className="mt-1.5 font-display text-[15px] font-semibold leading-none">
            The page
          </h3>
          <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
            Select an element to shape it. Nothing selected — the board
            itself takes the seat.
          </p>
        </div>

        <Section label="Board identity">
          <Row stacked label="Title">
            <DraftInput
              value={doc?.title ?? ""}
              ariaLabel="Board title"
              className="w-full"
              maxLength={90}
              onChange={(v) => setDocMeta({ title: v })}
            />
          </Row>
          <Row stacked label="Subtitle">
            <DraftInput
              value={doc?.subtitle ?? ""}
              ariaLabel="Board subtitle"
              className="w-full"
              maxLength={200}
              onChange={(v) => setDocMeta({ subtitle: v })}
            />
          </Row>
          {doc ? (
            <p className="flex items-center gap-1.5 text-[10px] leading-relaxed text-muted-foreground">
              {doc.aiAssisted ? <Sparkles className="size-3 text-gold-strong" /> : null}
              Composed from “{doc.sourceDatasetName}” · {doc.pages.length} page
              {doc.pages.length === 1 ? "" : "s"}
            </p>
          ) : null}
        </Section>

        <Section label="Page">
          <Row stacked label="Name">
            <DraftInput
              value={page?.name ?? ""}
              ariaLabel="Page name"
              className="w-full"
              maxLength={40}
              onChange={(v) => {
                if (v.trim()) useDesignStore.getState().renamePage(activePage, v);
              }}
            />
          </Row>
          <p className="text-[10.5px] leading-relaxed text-muted-foreground">
            {nodes.length} element{nodes.length === 1 ? "" : "s"} on this sheet.
          </p>
        </Section>

        <Section label="Canvas">
          <Row label="Format" stacked>
            <ChoiceSelect
              value={
                Object.entries(CANVAS_PRESETS).find(
                  ([, p]) => p.width === canvas.width && p.height === canvas.height,
                )?.[0] ?? "custom"
              }
              options={[
                ...Object.entries(CANVAS_PRESETS).map(([key, preset]) => ({
                  value: key,
                  label: preset.label,
                })),
                { value: "custom", label: "Custom size" },
              ]}
              onChange={(v) => {
                const preset = CANVAS_PRESETS[v as keyof typeof CANVAS_PRESETS];
                if (preset) setCanvas({ width: preset.width, height: preset.height });
              }}
            />
          </Row>
          <div className="grid grid-cols-2 gap-2">
            <Row label="Width">
              <DraftInput
                value={String(canvas.width)}
                numeric
                ariaLabel="Canvas width"
                className="w-full"
                onChange={(v) => {
                  const n = Number(v);
                  if (Number.isFinite(n) && n >= 640 && n <= 3200) setCanvas({ width: Math.round(n) });
                }}
              />
            </Row>
            <Row label="Height">
              <DraftInput
                value={String(canvas.height)}
                numeric
                ariaLabel="Canvas height"
                className="w-full"
                onChange={(v) => {
                  const n = Number(v);
                  if (Number.isFinite(n) && n >= 480 && n <= 2400) setCanvas({ height: Math.round(n) });
                }}
              />
            </Row>
          </div>
          <Row label="Paper" stacked>
            <ChoiceSelect
              value={canvas.background}
              options={PAPERS}
              onChange={(v) => setCanvas({ background: v as CanvasBackground })}
            />
          </Row>
          {canvas.theme && canvas.theme.preset !== "atelier" ? (
            <p className="text-[10px] leading-relaxed text-muted-foreground">
              A design system is dressing this board — clear it from the Theme
              panel to take the paper back.
            </p>
          ) : null}
          <ToggleRow
            label="Dot grid while editing"
            checked={canvas.showGrid}
            onChange={(v) => setCanvas({ showGrid: v })}
          />
          <ToggleRow
            label="Snap elements to grid"
            checked={snapToGrid}
            onChange={setSnapToGrid}
          />
        </Section>

        {doc && doc.notes.length > 0 ? (
          <Section label="Composition notes" defaultOpen={false}>
            <ul className="space-y-1.5">
              {doc.notes.map((note, i) => (
                <li key={i} className="flex items-start gap-1.5 text-[10.5px] leading-relaxed text-muted-foreground">
                  <span aria-hidden className="mt-[5px] size-1 shrink-0 rounded-full bg-gold" />
                  {note}
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
      </div>
    );
  }

  /* ---------------------------------------------------------------- *
   * One element — its full wardrobe
   * ---------------------------------------------------------------- */
  const single = selected.length === 1 ? selected[0] : null;

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="border-b border-border px-3.5 pb-3 pt-4">
        <div className="flex items-center justify-between gap-2">
          <p className="eyebrow">{single ? kindLabelOf(single) : `${selected.length} elements`}</p>
          {single ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label={single.locked ? "Unlock" : "Lock"}
                title={single.locked ? "Unlock" : "Lock"}
                onClick={() => toggleNodeLock(single.id)}
                className={cn(
                  "flex size-5 items-center justify-center rounded transition-colors",
                  single.locked ? "text-gold-strong" : "text-muted-foreground/70 hover:text-foreground",
                )}
              >
                {single.locked ? <Lock className="size-3" /> : <LockOpen className="size-3" />}
              </button>
              <button
                type="button"
                aria-label={single.hidden ? "Show" : "Hide"}
                title={single.hidden ? "Show" : "Hide"}
                onClick={() => toggleNodeHidden(single.id)}
                className="text-[9.5px] font-medium uppercase tracking-[0.14em] text-muted-foreground/70 transition-colors hover:text-foreground"
              >
                {single.hidden ? "hidden" : "visible"}
              </button>
            </div>
          ) : null}
        </div>
        {single ? (
          <div className="mt-1.5">
            <DraftInput
              value={layerNameOf(single)}
              ariaLabel="Layer name"
              className="h-8 w-full border-transparent bg-transparent px-0 font-display text-[15px] font-semibold hover:border-border"
              maxLength={60}
              onChange={(v) => renameNode(single.id, v)}
            />
          </div>
        ) : (
          <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
            Frames and layer actions edit every selected element together.
          </p>
        )}
      </div>

      {single ? (
        <>
          {single.kind === "metric" ? (
            <MetricProperties node={single} datasets={datasets} columnsFor={columnsFor} />
          ) : null}
          {single.kind === "chart" ? (
            <ChartProperties node={single} datasets={datasets} columnsFor={columnsFor} />
          ) : null}
          {single.kind === "table" ? (
            <TableProperties node={single} datasets={datasets} columnsFor={columnsFor} />
          ) : null}
          {single.kind === "insight" ? <InsightProperties node={single} /> : null}
          {single.kind === "title" || single.kind === "subtitle" || single.kind === "text" ? (
            <TextProperties node={single} />
          ) : null}
          {single.kind === "image" ? <ImageProperties node={single} /> : null}
          {single.kind === "shape" ? <ShapeProperties node={single} /> : null}
          {single.kind === "divider" ? <DividerProperties node={single} /> : null}
          {single.kind === "filter" ? (
            <FilterProperties node={single} datasets={datasets} columnsFor={columnsFor} />
          ) : null}
          <WhySection node={single} />
        </>
      ) : null}

      <FrameSection nodes={selected} />
      <PositionSection nodes={selected} />
      <LayerSection nodes={selected} />
    </div>
  );
}
