"use client";

import { useEffect } from "react";
import { Keyboard } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { activeNodes, useDesignStore } from "@/stores/use-design-store";
import { useEditorStore } from "@/stores/use-editor-store";

/**
 * ATELIER — KEYBOARD SHORTCUTS
 *
 * The fluent hand: every move a professional editor expects — select,
 * nudge, duplicate, group, order, lock, zoom, undo — plus "?" for the
 * reference card, which is only polite.
 */

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    el.isContentEditable
  );
}

/** The shortcuts reference card — opened with "?" and from the toolbar. */
export function ShortcutsHelp() {
  const open = useDesignStore((s) => s.shortcutsOpen);
  const setOpen = useDesignStore((s) => s.setShortcutsOpen);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">The fluent hand</DialogTitle>
          <DialogDescription>
            Every gesture the board answers to — a reference card, kept polite.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[56vh] overflow-y-auto pr-1">
          <dl className="grid grid-cols-[1fr_auto] items-baseline gap-x-6 gap-y-2.5">
            {SHORTCUTS.map((s) => (
              <div key={s.keys} className="contents">
                <dt className="text-[12px] text-foreground/85">{s.action}</dt>
                <dd className="text-right">
                  <kbd className="rounded-md border border-border bg-muted px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground">
                    {s.keys}
                  </kbd>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const SHORTCUTS: { action: string; keys: string }[] = [
  { action: "Undo", keys: "⌘ / Ctrl Z" },
  { action: "Redo", keys: "⇧⌘Z / Ctrl Y" },
  { action: "Copy · cut · paste", keys: "⌘C · ⌘X · ⌘V" },
  { action: "Duplicate", keys: "⌘ / Ctrl D" },
  { action: "Delete selection", keys: "Delete / ⌫" },
  { action: "Select all", keys: "⌘ / Ctrl A" },
  { action: "Deselect", keys: "Esc" },
  { action: "Nudge (large with ⇧)", keys: "Arrows" },
  { action: "Group · ungroup", keys: "⌘G · ⇧⌘G" },
  { action: "Bring forward · send back", keys: "] · [" },
  { action: "Bring to front · send to back", keys: "⇧] · ⇧[" },
  { action: "Lock selection", keys: "⇧⌘L" },
  { action: "Hide · show selection", keys: "H" },
  { action: "Zoom in · out", keys: "⌘+ · ⌘−" },
  { action: "Fit page · 100%", keys: "⌘0 · ⌘1" },
  { action: "Zoom toward cursor · pan", keys: "⌘scroll · scroll" },
  { action: "Pan the canvas", keys: "Space-drag" },
  { action: "Preview mode", keys: "⌘ / Ctrl P" },
  { action: "Save now", keys: "⌘ / Ctrl S" },
  { action: "Edit text in place", keys: "Double-click" },
  { action: "Reach inside a group", keys: "Double-click" },
  { action: "Multi-select", keys: "⇧-click · drag marquee" },
  { action: "This reference card", keys: "?" },
];

/** Mount anywhere the editor lives. */
export function useDesignShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const design = useDesignStore.getState();
      const hasSession = design.doc !== null;
      const mod = e.metaKey || e.ctrlKey;

      // The reference card opens anywhere.
      if (e.key === "?" || (e.shiftKey && e.key === "/")) {
        e.preventDefault();
        design.setShortcutsOpen(true);
        return;
      }

      if (design.preview) {
        if (e.key === "Escape" || (mod && e.key.toLowerCase() === "p")) {
          e.preventDefault();
          design.setPreview(false);
        }
        return;
      }

      if (e.code === "Escape") {
        if (design.editingTextId) design.setEditingText(null);
        else design.clearSelection();
        return;
      }

      if (!hasSession) return;

      const selection = design.selection;
      const nodes = activeNodes(design);

      // Clipboard & history
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) design.redo();
        else design.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        design.redo();
        return;
      }
      if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void design.persistNow();
        return;
      }
      if (mod && e.key.toLowerCase() === "a") {
        e.preventDefault();
        design.selectAll();
        return;
      }
      if (mod && e.key.toLowerCase() === "c" && selection.length > 0) {
        design.copySelection();
        return;
      }
      if (mod && e.key.toLowerCase() === "x" && selection.length > 0) {
        e.preventDefault();
        design.cutSelection();
        return;
      }
      if (mod && e.key.toLowerCase() === "v") {
        e.preventDefault();
        design.paste();
        return;
      }
      if (mod && e.key.toLowerCase() === "d" && selection.length > 0) {
        e.preventDefault();
        design.duplicateSelection();
        return;
      }
      if (mod && e.key.toLowerCase() === "g") {
        e.preventDefault();
        if (e.shiftKey) design.ungroupSelection();
        else design.groupSelection();
        return;
      }
      if (mod && e.key.toLowerCase() === "p") {
        e.preventDefault();
        design.setPreview(true);
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === "l" && selection.length > 0) {
        e.preventDefault();
        selection.forEach((id) => design.toggleNodeLock(id));
        return;
      }
      if (mod && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        design.zoomBy(1.2);
        return;
      }
      if (mod && e.key === "-") {
        e.preventDefault();
        design.zoomBy(1 / 1.2);
        return;
      }
      if (mod && e.key === "0") {
        e.preventDefault();
        design.requestFit();
        return;
      }
      if (mod && e.key === "1") {
        e.preventDefault();
        design.resetViewport();
        return;
      }
      if (mod && (e.key === "]" || e.key === "[")) {
        if (selection.length === 0) return;
        e.preventDefault();
        design.reorderSelection(e.shiftKey ? "front" : "forward");
        return;
      }

      // Bare keys
      if (e.key === "]" || e.key === "[") {
        if (selection.length === 0) return;
        e.preventDefault();
        if (e.key === "]") design.reorderSelection(e.shiftKey ? "front" : "forward");
        else design.reorderSelection(e.shiftKey ? "back" : "backward");
        return;
      }
      if (e.key.toLowerCase() === "h" && selection.length > 0) {
        selection.forEach((id) => design.toggleNodeHidden(id));
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selection.length > 0) {
        e.preventDefault();
        design.deleteSelection();
        return;
      }

      // Nudging
      if (e.key.startsWith("Arrow") && selection.length > 0) {
        e.preventDefault();
        const stride = e.shiftKey ? 8 : 1;
        const dx = e.key === "ArrowLeft" ? -stride : e.key === "ArrowRight" ? stride : 0;
        const dy = e.key === "ArrowUp" ? -stride : e.key === "ArrowDown" ? stride : 0;
        const patches = nodes
          .filter((n) => selection.includes(n.id) && !n.locked)
          .map((n) => ({ id: n.id, x: n.x + dx, y: n.y + dy }));
        if (patches.length > 0) design.moveNodes(patches);
        return;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

/** Toolbar affordance for the same card. */
export { Keyboard as ShortcutsIcon };
