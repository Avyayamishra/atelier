"use client";

import { useRef, useState } from "react";
import {
  Copy,
  Maximize2,
  Minus,
  Plus,
  Trash2,
  X,
} from "lucide-react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useDesignStore } from "@/stores/use-design-store";
import { cn } from "@/lib/utils";

/**
 * ATELIER — THE PAGES BAR
 *
 * The board's sheets, filed at the bottom edge: switch, rename in
 * place, add, duplicate, retire. The zoom glass sits at the right —
 * fit, step in, step out.
 */

export function PagesBar() {
  const doc = useDesignStore((s) => s.doc);
  const activePage = useDesignStore((s) => s.activePage);
  const zoom = useDesignStore((s) => s.zoom);
  const setZoom = useDesignStore((s) => s.setZoom);
  const zoomBy = useDesignStore((s) => s.zoomBy);
  const requestFit = useDesignStore((s) => s.requestFit);
  const setActivePage = useDesignStore((s) => s.setActivePage);
  const addPage = useDesignStore((s) => s.addPage);
  const duplicatePage = useDesignStore((s) => s.duplicatePage);
  const deletePage = useDesignStore((s) => s.deletePage);
  const renamePage = useDesignStore((s) => s.renamePage);

  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  if (!doc) return null;
  const canDelete = doc.pages.length > 1;

  const commitRename = (index: number) => {
    setEditingIndex(null);
    if (draft.trim()) renamePage(index, draft);
  };

  return (
    <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-t border-border bg-background px-3">
      {/* page tabs */}
      <div
        role="tablist"
        aria-label="Dashboard pages"
        className="flex min-w-0 items-center gap-1 overflow-x-auto"
      >
        {doc.pages.map((page, i) => {
          const active = i === activePage;
          return (
            <div key={page.id} className="relative flex items-center">
              {editingIndex === i ? (
                <input
                  autoFocus
                  value={draft}
                  maxLength={40}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={() => commitRename(i)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitRename(i);
                    if (e.key === "Escape") setEditingIndex(null);
                  }}
                  aria-label="Page name"
                  className="h-7 w-32 rounded-md border border-border bg-background px-2 text-[11.5px] outline-none focus:border-gold/60"
                />
              ) : (
                <button
                  ref={(el) => {
                    tabRefs.current[i] = el;
                  }}
                  role="tab"
                  aria-selected={active}
                  type="button"
                  onClick={() => setActivePage(i)}
                  onDoubleClick={() => {
                    setDraft(page.name);
                    setEditingIndex(i);
                  }}
                  data-page-tab={page.name}
                  className={cn(
                    "group/tab relative flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11.5px] transition-colors duration-200 ease-luxe",
                    active
                      ? "bg-accent text-accent-foreground"
                      : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                  )}
                  title={`${page.name} — ${page.nodes.length} elements · double-click to rename`}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "size-1.5 shrink-0 rounded-full transition-colors",
                      active ? "bg-gold" : "bg-muted-foreground/40",
                    )}
                  />
                  <span className="max-w-32 truncate">{page.name}</span>
                  {active && canDelete ? (
                    <span className="ml-1 hidden items-center gap-0.5 group-hover/tab:flex">
                      <span
                        role="button"
                        tabIndex={0}
                        aria-label="Duplicate page"
                        title="Duplicate page"
                        onClick={(e) => {
                          e.stopPropagation();
                          duplicatePage(i);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.stopPropagation();
                            duplicatePage(i);
                          }
                        }}
                        className="flex size-4 items-center justify-center rounded text-muted-foreground hover:text-foreground"
                      >
                        <Copy className="size-2.5" />
                      </span>
                      <span
                        role="button"
                        tabIndex={0}
                        aria-label="Delete page"
                        title="Delete page"
                        onClick={(e) => {
                          e.stopPropagation();
                          deletePage(i);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.stopPropagation();
                            deletePage(i);
                          }
                        }}
                        className="flex size-4 items-center justify-center rounded text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="size-2.5" />
                      </span>
                    </span>
                  ) : null}
                </button>
              )}
            </div>
          );
        })}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label="Add a page"
              onClick={addPage}
              className="ml-1 flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
            >
              <Plus className="size-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={6}>
            Add a page
          </TooltipContent>
        </Tooltip>
      </div>

      {/* zoom glass */}
      <div className="flex shrink-0 items-center gap-0.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => zoomBy(1 / 1.2)}
              className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
            >
              <Minus className="size-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={6}>
            Zoom out · ⌘−
          </TooltipContent>
        </Tooltip>
        <span className="w-11 text-center text-[11px] tabular text-muted-foreground">
          {Math.round(zoom * 100)}%
        </span>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => zoomBy(1.2)}
              className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
            >
              <Plus className="size-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={6}>
            Zoom in · ⌘+
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label="Fit page to viewport"
              onClick={requestFit}
              className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
            >
              <Maximize2 className="size-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={6}>
            Fit page · ⌘0
          </TooltipContent>
        </Tooltip>
        {editingIndex !== null ? (
          <button
            type="button"
            aria-label="Cancel renaming"
            onClick={() => setEditingIndex(null)}
            className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        ) : null}
      </div>
    </div>
  );
}
