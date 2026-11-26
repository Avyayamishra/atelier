"use client";

import { useMemo, useState } from "react";
import {
  AreaChart,
  BarChart3,
  Boxes,
  CircleDot,
  Eye,
  EyeOff,
  Hash,
  Image as ImageIcon,
  LayoutGrid,
  Lightbulb,
  LineChart,
  Lock,
  LockOpen,
  Minus,
  PieChart,
  ScatterChart,
  SlidersHorizontal,
  Square,
  Table as TableIcon,
  Type,
  type LucideIcon,
} from "lucide-react";

import type { CanvasNode } from "@/engines/editor/types";
import { activeNodes, useDesignStore } from "@/stores/use-design-store";
import { cn } from "@/lib/utils";

/**
 * ATELIER — THE LAYERS PANEL
 *
 * The board's register of elements, top-most first: select, rename in
 * place, reorder by drag (groups travel as blocks), hide from the page,
 * lock in place. Every element accounted for, like a hotel ledger.
 */

const KIND_ICONS: Record<string, LucideIcon> = {
  chart: BarChart3,
  metric: Hash,
  table: TableIcon,
  insight: Lightbulb,
  title: Type,
  subtitle: Type,
  text: Type,
  image: ImageIcon,
  shape: Square,
  divider: Minus,
  filter: SlidersHorizontal,
};

function iconFor(node: CanvasNode): LucideIcon {
  if (node.kind !== "chart") return KIND_ICONS[node.kind] ?? Square;
  const kind = (node.binding as { chartKind?: string } | null)?.chartKind;
  switch (kind) {
    case "line":
      return LineChart;
    case "area":
      return AreaChart;
    case "pie":
      return PieChart;
    case "donut":
      return CircleDot;
    case "scatter":
      return ScatterChart;
    case "heatmap":
      return LayoutGrid;
    case "treemap":
      return Boxes;
    case "hbar":
      return BarChart3;
    default:
      return BarChart3;
  }
}

function layerName(node: CanvasNode): string {
  if (node.name) return node.name;
  if (node.title) return node.title;
  const spec = node.spec as { label?: string; heading?: string; text?: string } | null;
  if (spec && typeof spec === "object") {
    if (typeof spec.label === "string" && spec.label) return spec.label;
    if (typeof spec.heading === "string" && spec.heading) return spec.heading;
    if (typeof spec.text === "string" && spec.text) return spec.text.slice(0, 28);
  }
  return node.kind;
}

export function LayersPanel() {
  const doc = useDesignStore((s) => s.doc);
  const activePage = useDesignStore((s) => s.activePage);
  const selection = useDesignStore((s) => s.selection);
  const select = useDesignStore((s) => s.select);
  const toggleSelect = useDesignStore((s) => s.toggleSelect);
  const renameNode = useDesignStore((s) => s.renameNode);
  const toggleNodeLock = useDesignStore((s) => s.toggleNodeLock);
  const toggleNodeHidden = useDesignStore((s) => s.toggleNodeHidden);
  const moveLayerUnit = useDesignStore((s) => s.moveLayerUnit);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [dragId, setDragId] = useState<string | null>(null);

  const nodes = useMemo(() => {
    const list = doc ? activeNodes({ doc, activePage }) : [];
    return [...list].reverse(); // top-most first
  }, [doc, activePage]);

  const commitRename = (node: CanvasNode) => {
    setRenamingId(null);
    if (draft.trim()) renameNode(node.id, draft);
  };

  const onItemDrop = (e: React.DragEvent, target: CanvasNode) => {
    e.preventDefault();
    const id = dragId ?? e.dataTransfer.getData("application/x-atelier-layer");
    setDragId(null);
    if (!id) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const before = e.clientY < rect.top + rect.height / 2;
    moveLayerUnit(id, target.id, before ? "before" : "after");
  };

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-border px-3.5 pb-3 pt-4">
        <p className="eyebrow">Layers</p>
        <h3 className="mt-1.5 font-display text-[15px] font-semibold leading-none">
          The register
        </h3>
        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
          {nodes.length === 0
            ? "An empty page awaits its first element."
            : `${nodes.length} element${nodes.length === 1 ? "" : "s"} · front of house first`}
        </p>
      </div>

      <ul className="min-h-0 flex-1 overflow-y-auto py-2">
        {nodes.map((node) => {
          const isSelected = selection.includes(node.id);
          const Icon = iconFor(node);
          const grouped = Boolean(node.groupId);
          return (
            <li
              key={node.id}
              data-layer-id={node.id}
              draggable={renamingId !== node.id}
              onDragStart={(e) => {
                setDragId(node.id);
                e.dataTransfer.setData("application/x-atelier-layer", node.id);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => onItemDrop(e, node)}
              className={cn(
                "group/lrow mx-1.5 flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 transition-colors duration-150",
                isSelected ? "bg-accent text-accent-foreground" : "hover:bg-accent/60",
                node.hidden && "opacity-45",
              )}
              style={{ marginLeft: grouped ? "1.25rem" : undefined }}
              onClick={(e) => {
                if (renamingId === node.id) return;
                if (e.shiftKey) toggleSelect(node.id);
                else select([node.id]);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                setDraft(layerName(node));
                setRenamingId(node.id);
              }}
              title={`${layerName(node)} — double-click to rename`}
            >
              <Icon
                className={cn("size-3.5 shrink-0", grouped ? "text-gold-strong" : "text-muted-foreground")}
                aria-hidden
              />
              {renamingId === node.id ? (
                <input
                  autoFocus
                  value={draft}
                  maxLength={60}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={() => commitRename(node)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitRename(node);
                    if (e.key === "Escape") setRenamingId(null);
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className="h-6 min-w-0 flex-1 rounded border border-border bg-background px-1.5 text-[11.5px] outline-none focus:border-gold/60"
                  aria-label="Layer name"
                />
              ) : (
                <span className="min-w-0 flex-1 truncate text-[11.5px] leading-none">
                  {layerName(node)}
                  {grouped ? <span className="ml-1.5 text-[9px] uppercase tracking-[0.1em] text-gold-strong">group</span> : null}
                </span>
              )}
              <button
                type="button"
                aria-label={node.hidden ? "Show element" : "Hide element"}
                title={node.hidden ? "Show" : "Hide"}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleNodeHidden(node.id);
                }}
                className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground/70 transition-colors hover:bg-accent hover:text-foreground"
              >
                {node.hidden ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
              </button>
              <button
                type="button"
                aria-label={node.locked ? "Unlock element" : "Lock element"}
                title={node.locked ? "Unlock" : "Lock"}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleNodeLock(node.id);
                }}
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded transition-colors hover:bg-accent",
                  node.locked ? "text-gold-strong" : "text-muted-foreground/70 hover:text-foreground",
                )}
              >
                {node.locked ? <Lock className="size-3" /> : <LockOpen className="size-3" />}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
