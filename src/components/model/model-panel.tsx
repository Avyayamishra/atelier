"use client";

/**
 * ATELIER — THE MODEL PANEL
 *
 * Phase 8's map room: the project's datasets as a hand-arrangeable
 * diagram — table chips on a quiet canvas, gold bezier threads for
 * relationship edges, blends traced with dashed borders. "Detect keys"
 * studies the archive and offers its candidates for review; "Workspace"
 * composes the whole fact-and-dimensions blend in one ceremony. Nodes
 * drag with the pointer and persist where they were left.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Combine,
  FileSpreadsheet,
  KeyRound,
  Layers,
  Link2,
  Loader2,
  Pencil,
  X,
} from "lucide-react";

import { JoinDialog } from "@/components/model/join-dialog";
import { RelationshipDialog } from "@/components/model/relationship-dialog";
import { UnionDialog } from "@/components/model/union-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type {
  Relationship,
  RelationshipCardinality,
  RelationshipCandidate,
} from "@/engines/data/types";
import { pluralize } from "@/lib/format";
import { newId } from "@/lib/projects/store";
import { cn } from "@/lib/utils";
import { useEditorStore } from "@/stores/use-editor-store";

/* ------------------------------------------------------------------ *
 * Geometry & helpers
 * ------------------------------------------------------------------ */

/** The node chip's fixed footprint — edges aim at its centre. */
const NODE_W = 140;
const NODE_H = 48;

/** The cardinality glyph drawn at an edge's midpoint (left side first). */
const CARDINALITY_GLYPH: Record<RelationshipCardinality, string> = {
  "one-to-one": "1—1",
  "one-to-many": "1—*",
  "many-to-one": "*—1",
  "many-to-many": "*—*",
};

/** Identity of a key pair between two tables, orientation-independent. */
function pairKeyOf(
  leftDatasetId: string,
  leftField: string,
  rightDatasetId: string,
  rightField: string,
): string {
  return [leftDatasetId, leftField, rightDatasetId, rightField].sort().join("→");
}

const relationshipKeyOf = (rel: Relationship): string =>
  pairKeyOf(rel.leftDatasetId, rel.leftField, rel.rightDatasetId, rel.rightField);

/** The default resting place of a node never positioned by hand. */
function autoPosition(index: number): { x: number; y: number } {
  const col = index % 2;
  const row = Math.floor(index / 2);
  return { x: col * 150 + 12, y: row * 84 + 12 };
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

/** A cubic thread between two node centres — the midpoint sits exactly
 *  at the average of the endpoints. */
function edgeGeometry(
  a: { x: number; y: number },
  b: { x: number; y: number },
): { path: string; mid: { x: number; y: number } } {
  const dir = b.x >= a.x ? 1 : -1;
  const spread = Math.max(36, Math.min(Math.abs(b.x - a.x) * 0.5, 90));
  const path = `M ${a.x} ${a.y} C ${a.x + spread * dir} ${a.y}, ${b.x - spread * dir} ${b.y}, ${b.x} ${b.y}`;
  return { path, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
}

/* ------------------------------------------------------------------ *
 * The panel
 * ------------------------------------------------------------------ */

interface CandidateReview {
  candidates: RelationshipCandidate[];
  checked: Record<string, boolean>;
  /** the quiet line shown when the study had nothing new to offer */
  notice: string | null;
}

type NodeLayout = Record<string, { x: number; y: number }>;

export function ModelPanel() {
  const datasets = useEditorStore((s) => s.datasets);
  const activeDatasetId = useEditorStore((s) => s.activeDatasetId);
  const relationships = useEditorStore((s) => s.relationships);
  const modelLayout = useEditorStore((s) => s.modelLayout);
  const modelDetecting = useEditorStore((s) => s.modelDetecting);
  const setActiveDataset = useEditorStore((s) => s.setActiveDataset);
  const detectRelationships = useEditorStore((s) => s.detectRelationships);
  const applyRelationships = useEditorStore((s) => s.applyRelationships);
  const saveModelLayout = useEditorStore((s) => s.saveModelLayout);
  const createUnifiedWorkspace = useEditorStore((s) => s.createUnifiedWorkspace);
  const removeDataset = useEditorStore((s) => s.removeDataset);

  /* Dialogs and ceremony state. */
  const [relDialog, setRelDialog] = useState<{ open: boolean; relationship: Relationship | null }>({
    open: false,
    relationship: null,
  });
  const [joinDialog, setJoinDialog] = useState<{
    open: boolean;
    baseDatasetId: string | null;
    leftField: string | null;
    rightDatasetId: string | null;
    rightField: string | null;
  }>({ open: false, baseDatasetId: null, leftField: null, rightDatasetId: null, rightField: null });
  const [unionOpen, setUnionOpen] = useState(false);
  const [unifying, setUnifying] = useState(false);
  const [applying, setApplying] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);

  /* The candidate review — what the last detection offered. */
  const [review, setReview] = useState<CandidateReview | null>(null);

  /* Base tables flow first; blends settle after them. */
  const orderedDatasets = useMemo(
    () => [
      ...datasets.filter((d) => d.kind !== "derived"),
      ...datasets.filter((d) => d.kind === "derived"),
    ],
    [datasets],
  );
  const derivedDatasets = useMemo(
    () => datasets.filter((d) => d.kind === "derived"),
    [datasets],
  );
  const nameById = useMemo(() => new Map(datasets.map((d) => [d.id, d.name])), [datasets]);

  /* ---- node positions: saved placement → local drag state → auto grid.
   * Re-merged whenever the archive or the saved layout changes —
   * render-phase adjustment (React docs), the same guarded pattern the
   * app's DraftInput uses. */
  const [layout, setLayout] = useState<NodeLayout>({});
  const [layoutSeed, setLayoutSeed] = useState<string | null>(null);
  const layoutKey = useMemo(
    () => `${orderedDatasets.map((d) => d.id).join(",")}|${JSON.stringify(modelLayout)}`,
    [orderedDatasets, modelLayout],
  );
  if (layoutKey !== layoutSeed) {
    setLayoutSeed(layoutKey);
    setLayout((prev) => {
      const next: NodeLayout = {};
      orderedDatasets.forEach((ds, index) => {
        next[ds.id] = prev[ds.id] ?? modelLayout[ds.id] ?? autoPosition(index);
      });
      return next;
    });
  }
  /* The drag handlers read the latest layout through a ref (event-handler
   * context); the effect below re-syncs it after non-drag changes. */
  const layoutRef = useRef<NodeLayout>({});
  useEffect(() => {
    layoutRef.current = layout;
  }, [layout]);

  /* ---- dragging: pointer-only, window listeners, clamped to the canvas. */
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const beginNodeDrag = (
    e: React.PointerEvent<HTMLButtonElement>,
    id: string,
  ): void => {
    if (e.button !== 0) return;
    const canvas = canvasRef.current;
    const pos = layoutRef.current[id];
    if (!canvas || !pos) return;
    const bounds = canvas.getBoundingClientRect();
    dragRef.current = {
      id,
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
    };
    const onMove = (ev: PointerEvent): void => {
      const drag = dragRef.current;
      if (!drag) return;
      const x = clamp(drag.origX + (ev.clientX - drag.startX), 0, Math.max(0, bounds.width - NODE_W));
      const y = clamp(drag.origY + (ev.clientY - drag.startY), 0, Math.max(0, bounds.height - NODE_H));
      const next: NodeLayout = { ...layoutRef.current, [drag.id]: { x, y } };
      layoutRef.current = next;
      setLayout(next);
    };
    const onUp = (): void => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      dragRef.current = null;
      // persist every node's resting place — saved and dragged alike
      saveModelLayout({ ...layoutRef.current });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  /* ---- the edges, drawn between node centres. */
  const drawableEdges = useMemo(() => {
    return relationships
      .filter((rel) => rel.leftDatasetId !== rel.rightDatasetId)
      .map((rel) => {
        const p1 = layout[rel.leftDatasetId];
        const p2 = layout[rel.rightDatasetId];
        if (!p1 || !p2) return null;
        const a = { x: p1.x + NODE_W / 2, y: p1.y + NODE_H / 2 };
        const b = { x: p2.x + NODE_W / 2, y: p2.y + NODE_H / 2 };
        return {
          rel,
          ends: [a, b] as const,
          ...edgeGeometry(a, b),
          leftName: nameById.get(rel.leftDatasetId) ?? "a removed table",
          rightName: nameById.get(rel.rightDatasetId) ?? "a removed table",
        };
      })
      .filter((edge): edge is NonNullable<typeof edge> => edge !== null);
  }, [relationships, layout, nameById]);

  /* ---- actions ---- */

  const runDetect = (): void => {
    void detectRelationships().then((found) => {
      if (found.length === 0) {
        setReview({
          candidates: [],
          checked: {},
          notice: "No keys between these tables were detected — connect a pair by hand.",
        });
        return;
      }
      const existing = new Set(relationships.map(relationshipKeyOf));
      const fresh = found.filter(
        (c) => !existing.has(pairKeyOf(c.leftDatasetId, c.leftField, c.rightDatasetId, c.rightField)),
      );
      if (fresh.length === 0) {
        setReview({
          candidates: [],
          checked: {},
          notice: "Every key the study found is already on the model.",
        });
        return;
      }
      const checked: Record<string, boolean> = {};
      for (const candidate of fresh) {
        checked[pairKeyOf(candidate.leftDatasetId, candidate.leftField, candidate.rightDatasetId, candidate.rightField)] = true;
      }
      setReview({ candidates: fresh, checked, notice: null });
    });
  };

  const checkedCount =
    review?.candidates.filter((c) =>
      review.checked[pairKeyOf(c.leftDatasetId, c.leftField, c.rightDatasetId, c.rightField)] === true
    ) ?? [];

  const applyReview = (): void => {
    if (review === null || applying) return;
    const existing = new Set(relationships.map(relationshipKeyOf));
    const additions: Relationship[] = [];
    for (const candidate of review.candidates) {
      if (
        review.checked[pairKeyOf(candidate.leftDatasetId, candidate.leftField, candidate.rightDatasetId, candidate.rightField)] !== true
      ) {
        continue;
      }
      const key = pairKeyOf(
        candidate.leftDatasetId,
        candidate.leftField,
        candidate.rightDatasetId,
        candidate.rightField,
      );
      if (existing.has(key)) continue;
      existing.add(key);
      additions.push({
        id: newId(),
        leftDatasetId: candidate.leftDatasetId,
        leftField: candidate.leftField,
        rightDatasetId: candidate.rightDatasetId,
        rightField: candidate.rightField,
        cardinality: candidate.cardinality,
        detected: true,
        matchRate: candidate.matchRate,
        createdAt: Date.now(),
      });
    }
    if (additions.length === 0) {
      setReview(null);
      return;
    }
    setApplying(true);
    void applyRelationships([...relationships, ...additions]).then((ok) => {
      setApplying(false);
      if (ok) setReview(null);
    });
  };

  const runUnified = (): void => {
    setUnifying(true);
    void createUnifiedWorkspace().finally(() => setUnifying(false)); // toasts included
  };

  const openJoinFromEdge = (rel: Relationship): void => {
    setJoinDialog({
      open: true,
      baseDatasetId: rel.leftDatasetId,
      leftField: rel.leftField,
      rightDatasetId: rel.rightDatasetId,
      rightField: rel.rightField,
    });
  };

  const hasTwoTables = datasets.length >= 2;

  /* ---- render ---- */

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-border px-4 py-3.5">
        <p className="eyebrow">Model</p>
        <h3 className="mt-1 font-display text-lg font-semibold leading-none">The model room</h3>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {/* The instruments */}
        <div className="flex flex-wrap items-center gap-1.5 px-2 py-2.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={modelDetecting || !hasTwoTables}
            onClick={runDetect}
            className="h-7 gap-1 rounded-md px-2.5 text-[11px] text-muted-foreground transition-colors duration-200 ease-luxe hover:border-gold/40 hover:text-foreground"
            aria-label="Study the archive for primary and foreign keys"
          >
            {modelDetecting ? (
              <Loader2 className="size-3 animate-spin" aria-hidden />
            ) : (
              <KeyRound className="size-3" aria-hidden />
            )}
            {modelDetecting ? "Detecting…" : "Detect keys"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!hasTwoTables}
            onClick={() => setRelDialog({ open: true, relationship: null })}
            className="h-7 gap-1 rounded-md px-2.5 text-[11px] text-muted-foreground transition-colors duration-200 ease-luxe hover:border-gold/40 hover:text-foreground"
            aria-label="Connect two tables with a relationship"
          >
            <Link2 className="size-3" aria-hidden />
            Connect…
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!hasTwoTables}
            onClick={() => setUnionOpen(true)}
            className="h-7 gap-1 rounded-md px-2.5 text-[11px] text-muted-foreground transition-colors duration-200 ease-luxe hover:border-gold/40 hover:text-foreground"
            aria-label="Union tables into one blended dataset"
          >
            <Layers className="size-3" aria-hidden />
            Union…
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!hasTwoTables || unifying}
            onClick={runUnified}
            className="h-7 gap-1 rounded-md px-2.5 text-[11px]"
            aria-label="Blend the fact table with its dimensions into one workspace"
            title="Detect keys, then blend the fact table with its dimensions"
          >
            {unifying ? <Loader2 className="size-3 animate-spin" aria-hidden /> : <Combine className="size-3" aria-hidden />}
            Workspace
          </Button>
        </div>

        {/* The diagram */}
        {datasets.length < 2 ? (
          <div className="px-4 py-10 text-center">
            <p className="text-xs leading-relaxed text-muted-foreground">
              Add another table to begin relating them.
            </p>
          </div>
        ) : (
          <div className="px-2">
            <div
              ref={canvasRef}
              className="relative h-[320px] overflow-hidden rounded-md border border-border bg-card/40 lg:h-[380px]"
              role="group"
              aria-label="Relationship diagram — drag nodes to arrange them"
            >
              {/* the threads, beneath the chips */}
              <svg
                className="pointer-events-none absolute inset-0 z-0 h-full w-full"
                aria-hidden="true"
              >
                {drawableEdges.map((edge) => (
                  <g key={edge.rel.id}>
                    <path
                      d={edge.path}
                      fill="none"
                      strokeWidth={1.5}
                      className="text-gold/60"
                      stroke="currentColor"
                    />
                    <circle
                      cx={edge.ends[0].x}
                      cy={edge.ends[0].y}
                      r={3}
                      className="fill-gold/70"
                    />
                    <circle
                      cx={edge.ends[1].x}
                      cy={edge.ends[1].y}
                      r={3}
                      className="fill-gold/70"
                    />
                    {/* a wide, invisible thread for the pointer */}
                    <path
                      d={edge.path}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={12}
                      className="cursor-pointer"
                      style={{ pointerEvents: "stroke" }}
                      onClick={() => setRelDialog({ open: true, relationship: edge.rel })}
                    />
                  </g>
                ))}
              </svg>

              {/* the cardinality marks, clickable */}
              {drawableEdges.map((edge) => (
                <button
                  key={edge.rel.id}
                  type="button"
                  onClick={() => setRelDialog({ open: true, relationship: edge.rel })}
                  title={`${edge.leftName}.${edge.rel.leftField} → ${edge.rightName}.${edge.rel.rightField}`}
                  aria-label={`Edit relationship from ${edge.leftName} ${edge.rel.leftField} to ${edge.rightName} ${edge.rel.rightField}`}
                  className="absolute z-10 -translate-x-1/2 -translate-y-1/2 rounded-full border border-gold/50 bg-card px-1.5 py-px text-[9px] font-medium leading-4 tabular text-gold-strong shadow-sm transition-colors duration-200 ease-luxe hover:border-gold hover:bg-gold-soft/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/40"
                  style={{ left: edge.mid.x, top: edge.mid.y }}
                >
                  {CARDINALITY_GLYPH[edge.rel.cardinality]}
                </button>
              ))}

              {/* the table chips */}
              {orderedDatasets.map((ds) => {
                const pos = layout[ds.id];
                if (!pos) return null;
                const isActive = ds.id === activeDatasetId;
                const isDerived = ds.kind === "derived";
                return (
                  <button
                    key={ds.id}
                    type="button"
                    aria-pressed={isActive}
                    aria-label={`${ds.name} — ${pluralize(ds.rowCount, "row")} — select as the active dataset`}
                    title="Drag to arrange — click to study"
                    style={{ left: pos.x, top: pos.y, width: NODE_W, height: NODE_H }}
                    onPointerDown={(e) => beginNodeDrag(e, ds.id)}
                    onClick={() => setActiveDataset(ds.id)}
                    className={cn(
                      "absolute z-20 flex cursor-grab select-none touch-none flex-col justify-center rounded-md border bg-card px-2.5 py-2 text-left shadow-sm transition-[border-color,box-shadow] duration-200 ease-luxe focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/40 active:cursor-grabbing",
                      isDerived
                        ? "border-dashed border-gold/50"
                        : "border-border hover:border-gold/40",
                      isActive && "border-gold/70 ring-1 ring-gold/30",
                    )}
                  >
                    {isActive ? (
                      <span
                        aria-hidden
                        className="absolute left-0 top-2 bottom-2 w-[2px] rounded-full bg-gold"
                      />
                    ) : null}
                    <span className="flex min-w-0 items-center gap-1.5">
                      {isDerived ? (
                        <Combine
                          className={cn(
                            "size-3.5 shrink-0",
                            isActive ? "text-gold-strong" : "text-gold-strong/80",
                          )}
                          aria-hidden
                        />
                      ) : (
                        <FileSpreadsheet
                          className={cn(
                            "size-3.5 shrink-0",
                            isActive ? "text-gold-strong" : "text-muted-foreground",
                          )}
                          aria-hidden
                        />
                      )}
                      <span className="min-w-0 truncate text-[11.5px] font-medium text-foreground/90">
                        {ds.name}
                      </span>
                    </span>
                    <span className="mt-0.5 block truncate text-[9.5px] tabular text-muted-foreground">
                      {pluralize(ds.rowCount, "row")} · {ds.columns.length} cols
                    </span>
                  </button>
                );
              })}
            </div>

            {relationships.length === 0 && review === null ? (
              <p className="px-2.5 pt-2 text-[10.5px] leading-relaxed text-muted-foreground">
                No relationships yet — detect the keys between the tables, or connect a pair by hand.
              </p>
            ) : null}
          </div>
        )}

        {/* The candidates review */}
        {review !== null ? (
          <div className="border-t border-border px-4 pb-3 pt-3.5">
            <p className="eyebrow">
              Candidates{review.candidates.length > 0 ? ` · ${review.candidates.length}` : ""}
            </p>
            {review.notice !== null ? (
              <p className="pt-2 text-[11px] leading-relaxed text-muted-foreground">
                {review.notice}
              </p>
            ) : (
              <>
                <ul className="space-y-1.5 pt-2">
                  {review.candidates.map((candidate, i) => {
                    const key = pairKeyOf(
                      candidate.leftDatasetId,
                      candidate.leftField,
                      candidate.rightDatasetId,
                      candidate.rightField,
                    );
                    const leftName =
                      nameById.get(candidate.leftDatasetId) ?? "a removed table";
                    const rightName =
                      nameById.get(candidate.rightDatasetId) ?? "a removed table";
                    return (
                      <li
                        key={key}
                        className="flex items-start gap-2 rounded-md border border-border/70 bg-card/50 px-2.5 py-2 transition-colors duration-200 ease-luxe hover:border-gold/40"
                      >
                        <Checkbox
                          id={`candidate-${i}`}
                          checked={review.checked[key] === true}
                          onCheckedChange={(v) =>
                            setReview((r) =>
                              r ? { ...r, checked: { ...r.checked, [key]: v === true } } : r,
                            )
                          }
                          className="mt-0.5"
                          aria-label={`Include ${leftName}.${candidate.leftField} to ${rightName}.${candidate.rightField}`}
                        />
                        <label htmlFor={`candidate-${i}`} className="min-w-0 flex-1 cursor-pointer">
                          <span className="block truncate text-[11px] leading-relaxed">
                            <span className="text-muted-foreground">{leftName}.</span>
                            <span className="font-medium text-foreground/90">
                              {candidate.leftField}
                            </span>
                            <span className="mx-1 text-gold-strong" aria-hidden>
                              →
                            </span>
                            <span className="text-muted-foreground">{rightName}.</span>
                            <span className="font-medium text-foreground/90">
                              {candidate.rightField}
                            </span>
                          </span>
                          <span className="mt-0.5 block truncate text-[9.5px] tabular text-muted-foreground">
                            {candidate.cardinality} · {Math.round(candidate.matchRate * 100)}% match
                            · {candidate.leftDistinct} of {candidate.rightDistinct} values
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
                <div className="flex items-center justify-between gap-2 pt-2.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={applying}
                    onClick={() => setReview(null)}
                    className="h-7 px-2.5 text-[11px] text-muted-foreground transition-colors duration-200 ease-luxe hover:text-foreground"
                  >
                    Dismiss
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={checkedCount.length === 0 || applying}
                    onClick={applyReview}
                    className="h-7 gap-1.5 px-2.5 text-[11px]"
                  >
                    {applying ? (
                      <Loader2 className="size-3 animate-spin" aria-hidden />
                    ) : null}
                    Apply {checkedCount.length}{" "}
                    {checkedCount.length === 1 ? "relationship" : "relationships"}
                  </Button>
                </div>
              </>
            )}
          </div>
        ) : null}

        {/* The relationships ledger */}
        {relationships.length > 0 ? (
          <div className="border-t border-border px-4 pb-2 pt-3.5">
            <p className="eyebrow">Relationships · {relationships.length}</p>
          </div>
        ) : null}
        {relationships.length > 0 ? (
          <ul className="space-y-1.5 px-4 pb-4 pt-1.5">
            {relationships.map((rel) => {
              const leftName = nameById.get(rel.leftDatasetId) ?? "a removed table";
              const rightName = nameById.get(rel.rightDatasetId) ?? "a removed table";
              return (
                <li
                  key={rel.id}
                  className="group/rel flex items-center gap-1 rounded-md border border-border/70 bg-card/50 px-2 py-1.5 transition-colors duration-200 ease-luxe hover:border-gold/40"
                >
                  <button
                    type="button"
                    onClick={() => setRelDialog({ open: true, relationship: rel })}
                    className="min-w-0 flex-1 rounded-sm px-1 py-px text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/40"
                    aria-label={`Edit relationship ${leftName} ${rel.leftField} to ${rightName} ${rel.rightField}`}
                  >
                    <span className="block truncate text-[11px]">
                      <span className="text-muted-foreground">{leftName}.</span>
                      <span className="font-medium text-foreground/90">{rel.leftField}</span>
                      <span className="mx-1 text-gold-strong" aria-hidden>
                        →
                      </span>
                      <span className="text-muted-foreground">{rightName}.</span>
                      <span className="font-medium text-foreground/90">{rel.rightField}</span>
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-[9.5px] tabular text-muted-foreground">
                      <span className="rounded-full border border-border/70 bg-muted px-1.5 py-px text-[9px] leading-4">
                        {rel.cardinality}
                      </span>
                      {rel.matchRate !== undefined
                        ? `${Math.round(rel.matchRate * 100)}% match`
                        : rel.detected
                          ? "detected"
                          : "by hand"}
                    </span>
                  </button>
                  <span className="flex shrink-0 items-center gap-0.5 pr-0.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => openJoinFromEdge(rel)}
                      aria-label={`Blend ${leftName} with ${rightName}`}
                      title="Blend these tables"
                      className="size-6 rounded-md text-muted-foreground transition-colors duration-200 ease-luxe hover:text-foreground"
                    >
                      <Combine className="size-3.5" aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setRelDialog({ open: true, relationship: rel })}
                      aria-label={`Edit relationship ${leftName} ${rel.leftField} to ${rightName} ${rel.rightField}`}
                      title="Edit relationship"
                      className="size-6 rounded-md text-muted-foreground transition-colors duration-200 ease-luxe hover:text-foreground"
                    >
                      <Pencil className="size-3.5" aria-hidden />
                    </Button>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : null}

        {/* The blends */}
        {derivedDatasets.length > 0 ? (
          <div className="border-t border-border px-4 pb-2 pt-3.5">
            <p className="eyebrow">Blends · {derivedDatasets.length}</p>
          </div>
        ) : null}
        {derivedDatasets.length > 0 ? (
          <ul className="space-y-1.5 px-4 pb-4 pt-1.5">
            {derivedDatasets.map((ds) => (
              <li
                key={ds.id}
                className="group/blend relative rounded-md border border-dashed border-gold/40 bg-gold-soft/20 px-2.5 py-2"
              >
                <button
                  type="button"
                  onClick={() => setActiveDataset(ds.id)}
                  aria-pressed={ds.id === activeDatasetId}
                  className="flex w-full items-start gap-2 rounded-sm text-left"
                  aria-label={`${ds.name} — ${pluralize(ds.rowCount, "row")} — select as the active dataset`}
                >
                  <Combine className="mt-px size-3.5 shrink-0 text-gold-strong" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-medium text-foreground/90">
                      {ds.name}
                    </span>
                    <span className="mt-0.5 block truncate text-[10px] tabular text-muted-foreground">
                      {pluralize(ds.rowCount, "row")} · {ds.columns.length} columns
                    </span>
                    {ds.sourceName ? (
                      <span
                        className="mt-0.5 block truncate text-[9.5px] leading-relaxed text-muted-foreground/70"
                        title={ds.sourceName}
                      >
                        {ds.sourceName}
                      </span>
                    ) : null}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`Remove the blend ${ds.name}`}
                  title="Remove blend"
                  disabled={removingId !== null}
                  onClick={(e) => {
                    e.stopPropagation();
                    setRemovingId(ds.id);
                    void removeDataset(ds.id).finally(() => setRemovingId(null));
                  }}
                  className={cn(
                    "absolute right-1.5 top-1/2 hidden -translate-y-1/2 items-center justify-center rounded-full p-1 text-muted-foreground/70 transition-all duration-150 group-hover/blend:flex hover:bg-foreground/10 hover:text-foreground",
                    removingId === ds.id ? "flex opacity-60" : "",
                  )}
                >
                  {removingId === ds.id ? (
                    <Loader2 className="size-3 animate-spin" aria-hidden />
                  ) : (
                    <X className="size-3" aria-hidden />
                  )}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {/* The quiet footnote */}
      <p className="border-t border-border px-4 py-2.5 text-[10px] leading-relaxed text-muted-foreground/70">
        Blends recompute when their tables change.
      </p>

      <RelationshipDialog
        open={relDialog.open}
        onOpenChange={(o) => {
          if (!o) setRelDialog((d) => ({ ...d, open: false }));
        }}
        relationship={relDialog.relationship}
      />
      <JoinDialog
        open={joinDialog.open}
        onOpenChange={(o) => {
          if (!o) setJoinDialog((d) => ({ ...d, open: false }));
        }}
        baseDatasetId={joinDialog.baseDatasetId}
        leftField={joinDialog.leftField}
        rightDatasetId={joinDialog.rightDatasetId}
        rightField={joinDialog.rightField}
      />
      <UnionDialog open={unionOpen} onOpenChange={setUnionOpen} />
    </div>
  );
}
