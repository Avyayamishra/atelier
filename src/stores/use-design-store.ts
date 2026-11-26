"use client";

import { create } from "zustand";
import { toast } from "sonner";

import type {
  CanvasDoc,
  CanvasNode,
  DashboardDoc,
  ElementStyle,
  NodeKind,
} from "@/engines/editor/types";
import { countNodes, DEFAULT_STYLE, migrateDashboardDoc } from "@/engines/editor/types";
import { createElement, newElementId } from "@/engines/editor/factory";
import type { AlignAxis } from "@/engines/editor/geometry";
import { alignNodes } from "@/engines/editor/geometry";
import type { ProjectMeta } from "@/lib/projects/types";
import { updateProjectDashboard } from "@/lib/projects/manager";
import {
  clearRecoverySnapshot,
  readRecoverySnapshot,
  writeRecoverySnapshot,
  type RecoverySnapshot,
} from "@/lib/projects/recovery";
import {
  filterKey,
  liveFilterActive,
  type DrillCrumb,
  type FilterState,
} from "@/engines/viz/filters";
import type { DesignFix } from "@/engines/theme/audit";
import type { ThemeSettings } from "@/engines/theme/types";
import { resolveTheme } from "@/engines/theme/resolve";
import { restyleDoc, restyledCanvas } from "@/engines/theme/restyle";
import { useEditorStore } from "./use-editor-store";

/**
 * ATELIER — THE DESIGN SESSION STORE
 *
 * The phase-4 editing session: the working dashboard document (pages of
 * placed elements), the selection, the clipboard, the undo/redo ledger,
 * the viewport (zoom & pan), the preview mode and the live values of the
 * filter controls. Every document mutation lands here — once, with a
 * history entry and a debounced save — so the canvas, the panels and the
 * toolbar always agree on one truth.
 */

export type SaveState = "idle" | "dirty" | "saving" | "saved";

interface Snapshot {
  doc: DashboardDoc;
  canvas: CanvasDoc;
  activePage: number;
}

const HISTORY_LIMIT = 60;
const ZOOM_MIN = 0.1;
const ZOOM_MAX = 4;

/** Phase 12 — the recovery journal's debounce (unsaved work, guarded). */
let recoveryTimer: ReturnType<typeof setTimeout> | null = null;

/** New ids for pasted/duplicated nodes (groups keep their togetherness). */
function reId(nodes: CanvasNode[], groupIdMap: Map<string, string>): CanvasNode[] {
  return nodes.map((n) => {
    const id = newElementId();
    if (n.groupId) {
      if (!groupIdMap.has(n.groupId)) groupIdMap.set(n.groupId, newElementId());
    }
    return { ...n, id, groupId: n.groupId ? (groupIdMap.get(n.groupId) ?? null) : null };
  });
}

interface DesignState {
  /* ---- session ---- */
  projectId: string | null;
  doc: DashboardDoc | null;
  canvas: CanvasDoc;
  activePage: number;
  saveState: SaveState;
  savedAt: number | null;

  /* ---- phase 12 — autosave recovery ---- */
  /** unsaved work recovered from a previous session, when any was found */
  recovery: RecoverySnapshot | null;
  /** Restore the recovered document into the live session (unsaved until saved). */
  restoreRecovery: () => void;
  /** dismiss the offer and clear the journal for this project */
  dismissRecovery: () => void;
  /** write the recovery journal NOW (the beforeunload escape hatch) */
  flushRecoveryNow: () => void;

  /* ---- interaction ---- */
  selection: string[];
  clipboard: CanvasNode[] | null;
  editingTextId: string | null;
  zoom: number;
  pan: { x: number; y: number };
  preview: boolean;
  snapToGrid: boolean;
  /** increments whenever the viewport should re-fit the page */
  fitSignal: number;
  /** the keyboard shortcuts reference card */
  shortcutsOpen: boolean;
  /** mobile: the properties overlay */
  mobilePropertiesOpen: boolean;

  /* ---- phase 7 — the living filter & drill state ---- */
  /** one truth per field: datasetId::field → its live filter (synced across pages) */
  filterState: FilterState;
  /** one chart's drill path, by node id (year → quarter → month → day) */
  drillState: Record<string, DrillCrumb[]>;

  /* ---- history ---- */
  past: Snapshot[];
  future: Snapshot[];

  /* ---- actions: session ---- */
  openSession: (project: ProjectMeta, doc: DashboardDoc, canvas: CanvasDoc) => void;
  syncFromGeneration: (doc: DashboardDoc, canvas: CanvasDoc) => void;
  closeSession: () => void;
  persistNow: () => Promise<void>;

  /* ---- actions: pages ---- */
  addPage: () => void;
  duplicatePage: (index: number) => void;
  deletePage: (index: number) => void;
  renamePage: (index: number, name: string) => void;
  setActivePage: (index: number) => void;

  /* ---- actions: selection ---- */
  select: (ids: string[]) => void;
  toggleSelect: (id: string) => void;
  selectAll: () => void;
  clearSelection: () => void;
  selectDeep: (id: string) => void;

  /* ---- actions: elements ---- */
  addElementAt: (kind: NodeKind, variant: string | undefined, at?: { x: number; y: number }) => CanvasNode | null;
  updateNode: (id: string, patch: Partial<CanvasNode>) => void;
  updateNodes: (ids: string[], patch: Partial<CanvasNode>) => void;
  /** patch the frame style of many elements in one history entry */
  patchStyles: (ids: string[], patch: Partial<ElementStyle>) => void;
  moveNodes: (patches: { id: string; x: number; y: number }[]) => void;
  geometryNodes: (patches: { id: string; x: number; y: number; width: number; height: number }[]) => void;
  deleteSelection: () => void;
  copySelection: () => void;
  cutSelection: () => void;
  paste: () => void;
  duplicateSelection: () => void;
  groupSelection: () => void;
  ungroupSelection: () => void;
  reorderSelection: (dir: "front" | "back" | "forward" | "backward") => void;
  moveLayerUnit: (dragId: string, targetId: string, position: "before" | "after") => void;
  alignSelection: (axis: AlignAxis) => void;
  renameNode: (id: string, name: string) => void;
  toggleNodeLock: (id: string) => void;
  toggleNodeHidden: (id: string) => void;

  /* ---- actions: document ---- */
  setCanvas: (patch: Partial<CanvasDoc>) => void;
  setDocMeta: (patch: { title?: string; subtitle?: string | null }) => void;

  /* ---- actions: theme (phase 10) ---- */
  /** dress the board in a design system — restyle presentation, touch nothing else */
  setTheme: (theme: ThemeSettings, options?: { announce?: boolean }) => void;
  /** apply the design review's patches in one history entry */
  applyDesignFixes: (fixes: DesignFix[]) => void;

  /* ---- actions: viewport / modes ---- */
  setZoom: (zoom: number) => void;
  zoomBy: (factor: number) => void;
  setPan: (x: number, y: number) => void;
  resetViewport: () => void;
  setPreview: (v: boolean) => void;
  setSnapToGrid: (v: boolean) => void;
  requestFit: () => void;
  setShortcutsOpen: (v: boolean) => void;
  setMobilePropertiesOpen: (v: boolean) => void;

  /* ---- actions: filters (phase 7) ---- */
  /** set a field's chosen values ([] clears it) */
  setFilterValues: (datasetId: string, field: string, values: string[], scope?: "page" | "all-pages") => void;
  /** toggle one value in a field's multi-select */
  toggleFilterValue: (datasetId: string, field: string, value: string, scope?: "page" | "all-pages") => void;
  /** set a field's inclusive numeric window (null clears an end) */
  setFilterRange: (datasetId: string, field: string, min: number | null, max: number | null, scope?: "page" | "all-pages") => void;
  /** set a field's inclusive date window (null clears an end) */
  setFilterDateRange: (datasetId: string, field: string, from: string | null, to: string | null, scope?: "page" | "all-pages") => void;
  /** clear one field's filter */
  clearFilter: (datasetId: string, field: string) => void;
  /** clear every filter and drill on the board */
  resetAllFilters: () => void;
  /** a reader clicked a value — toggle it into the field's cross-filter */
  applyCrossFilter: (datasetId: string, field: string, value: string) => void;
  /** a reader clicked a period — cross-filter its inclusive date window */
  applyCrossRangeFilter: (datasetId: string, field: string, from: string, to: string) => void;

  /* ---- actions: drill (phase 7) ---- */
  drillDown: (nodeId: string, crumb: DrillCrumb) => void;
  /** walk the breadcrumb back to `level` (0 = the whole span) */
  drillTo: (nodeId: string, level: number) => void;

  setEditingText: (id: string | null) => void;

  /* ---- actions: history ---- */
  undo: () => void;
  redo: () => void;
}

/* ------------------------------------------------------------------ *
 * Node helpers on the current page
 * ------------------------------------------------------------------ */

function nodesOf(doc: DashboardDoc | null, page: number): CanvasNode[] {
  if (!doc || !doc.pages[page]) return [];
  return doc.pages[page].nodes;
}

/** Expand ids to include whole groups (clicking a member selects the group). */
export function expandToGroups(nodes: CanvasNode[], ids: string[]): string[] {
  const wanted = new Set(ids);
  const out = new Set<string>();
  for (const n of nodes) {
    if (wanted.has(n.id) || (n.groupId && nodes.some((o) => o.groupId === n.groupId && wanted.has(o.id)))) {
      out.add(n.id);
    }
  }
  return [...out];
}

/* ------------------------------------------------------------------ *
 * The store
 * ------------------------------------------------------------------ */

let persistTimer: ReturnType<typeof setTimeout> | null = null;

export const useDesignStore = create<DesignState>()((set, get) => {
  /** Push the current document onto the history ledger (call BEFORE mutating). */
  function ledger(): boolean {
    const { doc, canvas, activePage, past } = get();
    if (!doc) return false;
    const snapshot: Snapshot = {
      doc: structuredClone(doc),
      canvas: structuredClone(canvas),
      activePage,
    };
    const nextPast = [...past, snapshot];
    if (nextPast.length > HISTORY_LIMIT) nextPast.shift();
    set({ past: nextPast, future: [] });
    return true;
  }

  /** Debounced persistence to the project record; mirrors into the editor store. */
  function schedulePersist() {
    const { projectId, doc, canvas, saveState } = get();
    if (!projectId || !doc) return;
    set({ saveState: saveState === "saved" ? "dirty" : "dirty" });
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      persistTimer = null;
      void get()
        .persistNow()
        .catch(() => undefined);
    }, 700);
    scheduleRecovery();
  }

  /**
   * Phase 12 — the recovery journal's own, slower debounce: unsaved work
   * is copied to the journal a few seconds after it is made, so a crash
   * never loses more than a moment. The save itself clears the journal.
   */
  function scheduleRecovery() {
    const { projectId, doc, canvas } = get();
    if (!projectId || !doc) return;
    if (recoveryTimer) clearTimeout(recoveryTimer);
    recoveryTimer = setTimeout(() => {
      recoveryTimer = null;
      const state = get();
      if (!state.projectId || !state.doc) return;
      void writeRecoverySnapshot({
        projectId: state.projectId,
        doc: state.doc,
        canvas: state.canvas,
        savedAt: Date.now(),
      });
    }, 3500);
  }

  /** Write the journal NOW — the beforeunload escape hatch. */
  function flushRecovery(): void {
    const { projectId, doc, canvas } = get();
    if (!projectId || !doc) return;
    if (recoveryTimer) {
      clearTimeout(recoveryTimer);
      recoveryTimer = null;
    }
    void writeRecoverySnapshot({ projectId, doc, canvas, savedAt: Date.now() });
  }

  function commitNewDoc(doc: DashboardDoc, extra: Partial<DesignState> = {}) {
    set({ doc, ...extra });
    schedulePersist();
  }

  function mapPage(
    doc: DashboardDoc,
    page: number,
    fn: (nodes: CanvasNode[]) => CanvasNode[],
  ): DashboardDoc {
    const pages = doc.pages.map((p, i) => (i === page ? { ...p, nodes: fn(p.nodes) } : p));
    return { ...doc, pages };
  }

  return {
    projectId: null,
    doc: null,
    canvas: { width: 1600, height: 900, background: "ivory", showGrid: true, title: null },
    activePage: 0,
    saveState: "idle",
    savedAt: null,

    selection: [],
    clipboard: null,
    editingTextId: null,
    zoom: 1,
    pan: { x: 0, y: 0 },
    preview: false,
    snapToGrid: true,
    fitSignal: 0,
    shortcutsOpen: false,
    mobilePropertiesOpen: false,
    filterState: {},
    drillState: {},
    recovery: null,

    past: [],
    future: [],

    /* ---- session ---- */

    openSession: (project, doc, canvas) => {
      if (persistTimer) clearTimeout(persistTimer);
      persistTimer = null;
      set({
        projectId: project.id,
        doc: migrateDashboardDoc(doc),
        canvas: { ...canvas },
        activePage: 0,
        selection: [],
        clipboard: null,
        editingTextId: null,
        filterState: {},
        drillState: {},
        past: [],
        future: [],
        saveState: "saved",
        savedAt: project.updatedAt,
        preview: false,
        recovery: null,
      });
      // Phase 12 — does the crash journal hold work NEWER than the saved
      // board? Then offer it back, quietly, before anything else happens.
      void readRecoverySnapshot(project.id)
        .then((snapshot) => {
          const stillOpen = useDesignStore.getState().projectId === project.id;
          if (!snapshot || !stillOpen) return;
          if (snapshot.savedAt > (project.updatedAt ?? 0) + 1500) {
            useDesignStore.setState({ recovery: snapshot });
          } else {
            // the journal is stale — nothing unsaved remains
            void clearRecoverySnapshot(project.id);
          }
        })
        .catch(() => undefined);
    },

    syncFromGeneration: (doc, canvas) => {
      set({
        doc: migrateDashboardDoc(doc),
        canvas: { ...canvas },
        activePage: 0,
        selection: [],
        filterState: {},
        drillState: {},
        past: [],
        future: [],
        saveState: "saved",
        preview: false,
      });
    },

    /** Restore the recovered document into the live session (unsaved until saved). */
    restoreRecovery: () => {
      const { recovery } = get();
      if (!recovery) return;
      set({
        doc: migrateDashboardDoc(recovery.doc),
        canvas: { ...recovery.canvas },
        activePage: 0,
        selection: [],
        recovery: null,
        past: [],
        future: [],
        saveState: "dirty",
        preview: false,
      });
      schedulePersist();
      toast.success("The recovered board is on the canvas", {
        description: "It is unsaved — the studio will save it in a moment, or ⌘S now.",
      });
    },

    dismissRecovery: () => {
      const { projectId, recovery } = get();
      if (recovery?.projectId) void clearRecoverySnapshot(recovery.projectId);
      set({ recovery: null });
    },

    flushRecoveryNow: flushRecovery,

    closeSession: () => {
      if (persistTimer) clearTimeout(persistTimer);
      persistTimer = null;
      if (recoveryTimer) clearTimeout(recoveryTimer);
      recoveryTimer = null;
      set({
        projectId: null,
        doc: null,
        selection: [],
        clipboard: null,
        editingTextId: null,
        filterState: {},
        drillState: {},
        past: [],
        future: [],
        preview: false,
        saveState: "idle",
        recovery: null,
      });
    },

    persistNow: async () => {
      const { projectId, doc, canvas } = get();
      if (!projectId || !doc) return;
      set({ saveState: "saving" });
      try {
        const meta = await updateProjectDashboard(projectId, doc, canvas);
        // Phase 12 — the save has landed; the crash journal for this
        // project has nothing left to guard.
        if (recoveryTimer) {
          clearTimeout(recoveryTimer);
          recoveryTimer = null;
        }
        void clearRecoverySnapshot(projectId);
        const now = Date.now();
        // Mirror into the editor store so panels and the status line agree.
        useEditorStore.setState((s) => ({
          dashboard: doc,
          project: s.project
            ? {
                ...s.project,
                dashboard: doc,
                canvas,
                ...(meta ? { updatedAt: meta.updatedAt } : {}),
              }
            : s.project,
        }));
        set({ saveState: "saved", savedAt: now });
      } catch (error) {
        console.warn("[atelier] design persistence failed:", error);
        set({ saveState: "dirty" });
        toast.error("The board could not be saved", {
          description: "Your edits remain in this session — try saving again.",
        });
      }
    },

    /* ---- pages ---- */

    addPage: () => {
      const { doc, activePage } = get();
      if (!doc) return;
      if (!ledger()) return;
      const page = {
        id: `page-${newElementId()}`,
        name: `Page ${doc.pages.length + 1}`,
        nodes: [],
      };
      const pages = [...doc.pages.slice(0, activePage + 1), page, ...doc.pages.slice(activePage + 1)];
      commitNewDoc({ ...doc, pages }, { activePage: activePage + 1, selection: [] });
    },

    duplicatePage: (index) => {
      const { doc } = get();
      if (!doc || !doc.pages[index]) return;
      if (!ledger()) return;
      const source = doc.pages[index];
      const groupIdMap = new Map<string, string>();
      const copy = {
        id: `page-${newElementId()}`,
        name: source.name === "" ? `Page ${doc.pages.length + 1}` : `${source.name} copy`,
        nodes: reId(source.nodes, groupIdMap),
      };
      const pages = [...doc.pages.slice(0, index + 1), copy, ...doc.pages.slice(index + 1)];
      commitNewDoc({ ...doc, pages }, { activePage: index + 1, selection: [] });
    },

    deletePage: (index) => {
      const { doc, activePage } = get();
      if (!doc || doc.pages.length <= 1 || !doc.pages[index]) return;
      if (!ledger()) return;
      const pages = doc.pages.filter((_, i) => i !== index);
      const next = Math.max(0, Math.min(activePage > index ? activePage - 1 : activePage, pages.length - 1));
      commitNewDoc({ ...doc, pages }, { activePage: next, selection: [] });
    },

    renamePage: (index, name) => {
      const { doc } = get();
      if (!doc || !doc.pages[index]) return;
      const trimmed = name.trim();
      if (!trimmed || trimmed === doc.pages[index].name) return;
      if (!ledger()) return;
      const pages = doc.pages.map((p, i) => (i === index ? { ...p, name: trimmed } : p));
      commitNewDoc({ ...doc, pages });
    },

    setActivePage: (index) => {
      const { doc } = get();
      if (!doc || index < 0 || index >= doc.pages.length) return;
      if (index === get().activePage) return;
      set({ activePage: index, selection: [], editingTextId: null });
    },

    /* ---- selection ---- */

    select: (ids) => {
      const { doc, activePage } = get();
      const expanded = expandToGroups(nodesOf(doc, activePage), ids);
      if (
        expanded.length === get().selection.length &&
        expanded.every((id, i) => get().selection[i] === id)
      ) {
        return;
      }
      set({ selection: expanded, editingTextId: null });
    },

    toggleSelect: (id) => {
      const { doc, activePage, selection } = get();
      const nodes = nodesOf(doc, activePage);
      const expanded = expandToGroups(nodes, [id]);
      const isSelected = expanded.every((nid) => selection.includes(nid));
      let next: string[];
      if (isSelected) {
        next = selection.filter((nid) => !expanded.includes(nid));
      } else {
        next = expandToGroups(nodes, [...selection, ...expanded]);
      }
      set({ selection: next, editingTextId: null });
    },

    selectAll: () => {
      const { doc, activePage } = get();
      const visible = nodesOf(doc, activePage).filter((n) => !n.hidden);
      set({ selection: visible.map((n) => n.id), editingTextId: null });
    },

    clearSelection: () => set({ selection: [], editingTextId: null }),

    selectDeep: (id) => {
      // Double-click enters a group — the single element is selected alone.
      set({ selection: [id] });
    },

    /* ---- elements ---- */

    addElementAt: (kind, variant, at) => {
      const { doc, activePage, canvas } = get();
      if (!doc) return null;
      const editor = useEditorStore.getState();
      const dataset =
        editor.datasets.find((d) => d.id === editor.activeDatasetId) ?? editor.datasets[0] ?? null;
      const node = createElement(kind, { dataset, at, pageSize: canvas }, variant);
      if (!ledger()) return null;
      const nodes = [...nodesOf(doc, activePage), node];
      const next = mapPage(doc, activePage, () => nodes);
      commitNewDoc(next, { selection: [node.id] });
      return node;
    },

    updateNode: (id, patch) => {
      const { doc, activePage } = get();
      if (!doc) return;
      if (!ledger()) return;
      const nodes = nodesOf(doc, activePage).map((n) => (n.id === id ? { ...n, ...patch } : n));
      commitNewDoc(mapPage(doc, activePage, () => nodes));
    },

    updateNodes: (ids, patch) => {
      const { doc, activePage } = get();
      if (!doc || ids.length === 0) return;
      if (!ledger()) return;
      const wanted = new Set(ids);
      const nodes = nodesOf(doc, activePage).map((n) => (wanted.has(n.id) ? { ...n, ...patch } : n));
      commitNewDoc(mapPage(doc, activePage, () => nodes));
    },

    patchStyles: (ids, patch) => {
      const { doc, activePage } = get();
      if (!doc || ids.length === 0) return;
      if (!ledger()) return;
      const wanted = new Set(ids);
      const nodes = nodesOf(doc, activePage).map((n) =>
        wanted.has(n.id)
          ? { ...n, style: { ...DEFAULT_STYLE, ...n.style, ...patch } }
          : n,
      );
      commitNewDoc(mapPage(doc, activePage, () => nodes));
    },

    moveNodes: (patches) => {
      const { doc, activePage } = get();
      if (!doc || patches.length === 0) return;
      if (!ledger()) return;
      const byId = new Map(patches.map((p) => [p.id, p]));
      const nodes = nodesOf(doc, activePage).map((n) => {
        const p = byId.get(n.id);
        if (!p) return n;
        return { ...n, x: Math.round(p.x), y: Math.round(p.y) };
      });
      commitNewDoc(mapPage(doc, activePage, () => nodes));
    },

    geometryNodes: (patches) => {
      const { doc, activePage } = get();
      if (!doc || patches.length === 0) return;
      if (!ledger()) return;
      const byId = new Map(patches.map((p) => [p.id, p]));
      const nodes = nodesOf(doc, activePage).map((n) => {
        const p = byId.get(n.id);
        if (!p) return n;
        return {
          ...n,
          x: Math.round(p.x),
          y: Math.round(p.y),
          width: Math.round(p.width),
          height: Math.round(p.height),
        };
      });
      commitNewDoc(mapPage(doc, activePage, () => nodes));
    },

    deleteSelection: () => {
      const { doc, activePage, selection } = get();
      if (!doc || selection.length === 0) return;
      const nodes = nodesOf(doc, activePage);
      const locked = nodes.filter((n) => selection.includes(n.id) && n.locked);
      if (locked.length === selection.length) return; // nothing deletable
      if (!ledger()) return;
      const nextNodes = nodes.filter((n) => !selection.includes(n.id) || n.locked);
      commitNewDoc(mapPage(doc, activePage, () => nextNodes), { selection: [], editingTextId: null });
    },

    copySelection: () => {
      const { doc, activePage, selection } = get();
      if (selection.length === 0) return;
      const nodes = nodesOf(doc, activePage).filter((n) => selection.includes(n.id));
      set({ clipboard: structuredClone(nodes) });
    },

    cutSelection: () => {
      get().copySelection();
      get().deleteSelection();
    },

    paste: () => {
      const { doc, activePage, clipboard } = get();
      if (!doc || !clipboard || clipboard.length === 0) return;
      if (!ledger()) return;
      const groupIdMap = new Map<string, string>();
      const pasted = reId(clipboard, groupIdMap).map((n) => ({
        ...n,
        x: n.x + 32,
        y: n.y + 32,
      }));
      const nodes = [...nodesOf(doc, activePage), ...pasted];
      commitNewDoc(mapPage(doc, activePage, () => nodes), {
        selection: pasted.map((n) => n.id),
      });
    },

    duplicateSelection: () => {
      const { selection } = get();
      if (selection.length === 0) return;
      get().copySelection();
      get().paste();
    },

    groupSelection: () => {
      const { doc, activePage, selection } = get();
      if (!doc || selection.length < 2) return;
      const nodes = nodesOf(doc, activePage);
      const members = nodes.filter((n) => selection.includes(n.id) && !n.locked);
      if (members.length < 2) return;
      if (!ledger()) return;
      const groupId = newElementId();
      const nextNodes = nodes.map((n) => (selection.includes(n.id) ? { ...n, groupId } : n));
      commitNewDoc(mapPage(doc, activePage, () => nextNodes), { selection: [...selection] });
    },

    ungroupSelection: () => {
      const { doc, activePage, selection } = get();
      if (!doc || selection.length === 0) return;
      const nodes = nodesOf(doc, activePage);
      const hasGroups = nodes.some((n) => selection.includes(n.id) && n.groupId);
      if (!hasGroups) return;
      if (!ledger()) return;
      const nextNodes = nodes.map((n) =>
        selection.includes(n.id) && n.groupId ? { ...n, groupId: null } : n,
      );
      commitNewDoc(mapPage(doc, activePage, () => nextNodes));
    },

    reorderSelection: (dir) => {
      const { doc, activePage, selection } = get();
      if (!doc || selection.length === 0) return;
      const nodes = nodesOf(doc, activePage);
      if (nodes.length <= 1) return;
      if (!ledger()) return;

      // Units: groups act as one; lone elements act as one.
      const units: CanvasNode[][] = [];
      const byGroup = new Map<string, CanvasNode[]>();
      for (const n of nodes) {
        if (n.groupId) {
          const g = byGroup.get(n.groupId) ?? [];
          g.push(n);
          byGroup.set(n.groupId, g);
        }
      }
      const emittedGroups = new Set<string>();
      for (const n of nodes) {
        if (n.groupId) {
          if (emittedGroups.has(n.groupId)) continue;
          emittedGroups.add(n.groupId);
          units.push(byGroup.get(n.groupId) ?? [n]);
        } else {
          units.push([n]);
        }
      }
      const selectedUnits = units
        .map((unit, i) => ({ unit, i }))
        .filter(({ unit }) => unit.some((n) => selection.includes(n.id)));

      let order = units.slice();
      if (dir === "front") {
        const rest = order.filter((_, i) => !selectedUnits.some((s) => s.i === i));
        const moved = selectedUnits.map((s) => s.unit);
        order = [...rest, ...moved];
      } else if (dir === "back") {
        const rest = order.filter((_, i) => !selectedUnits.some((s) => s.i === i));
        const moved = selectedUnits.map((s) => s.unit);
        order = [...moved, ...rest];
      } else {
        // one step, unit by unit, first-selected-first-moved
        const delta = dir === "forward" ? 1 : -1;
        const indices = selectedUnits.map((s) => s.i);
        if (dir === "forward") indices.reverse();
        for (const i of indices) {
          const j = i + delta;
          if (j < 0 || j >= order.length) continue;
          const moving = order[i];
          order[i] = order[j];
          order[j] = moving;
        }
      }

      commitNewDoc(mapPage(doc, activePage, () => order.flat()));
    },

    moveLayerUnit: (dragId, targetId, position) => {
      const { doc, activePage } = get();
      if (!doc) return;
      const nodes = nodesOf(doc, activePage);
      if (nodes.length < 2) return;
      const dragNode = nodes.find((n) => n.id === dragId);
      const targetNode = nodes.find((n) => n.id === targetId);
      if (!dragNode || !targetNode || dragId === targetId) return;
      if (dragNode.groupId && dragNode.groupId === targetNode.groupId) return; // same group

      // Units again — groups move as blocks.
      const unitOf = (id: string): string => {
        const n = nodes.find((m) => m.id === id);
        return n?.groupId ?? `solo-${id}`;
      };
      const unitOrder: string[] = [];
      const unitMembers = new Map<string, CanvasNode[]>();
      for (const n of nodes) {
        const unit = unitOf(n.id);
        if (!unitMembers.has(unit)) {
          unitMembers.set(unit, []);
          unitOrder.push(unit);
        }
        unitMembers.get(unit)!.push(n);
      }
      const dragUnit = unitOf(dragId);
      const targetUnit = unitOf(targetId);
      const members = unitMembers.get(dragUnit)!;
      const without = unitOrder.filter((u) => u !== dragUnit);
      const at = without.indexOf(targetUnit);
      if (at < 0) return;
      const insertAt = position === "before" ? at : at + 1;
      const nextOrder = [...without.slice(0, insertAt), dragUnit, ...without.slice(insertAt)];
      const nextNodes = nextOrder.flatMap((u) => unitMembers.get(u)!);
      if (nextNodes.every((n, i) => nodes[i]?.id === n.id)) return;
      if (!ledger()) return;
      commitNewDoc(mapPage(doc, activePage, () => nextNodes));
    },

    alignSelection: (axis) => {
      const { doc, activePage, selection } = get();
      if (!doc || selection.length < 2) return;
      const nodes = nodesOf(doc, activePage);
      const members = nodes.filter((n) => selection.includes(n.id));
      const patches = alignNodes(members, axis);
      if (patches.length === 0) return;
      if (!ledger()) return;
      const byId = new Map(patches.map((p) => [p.id, p]));
      const nextNodes = nodes.map((n) => {
        const p = byId.get(n.id);
        return p ? { ...n, x: p.x, y: p.y } : n;
      });
      commitNewDoc(mapPage(doc, activePage, () => nextNodes));
    },

    renameNode: (id, name) => {
      const { doc, activePage } = get();
      if (!doc) return;
      const trimmed = name.trim();
      const node = nodesOf(doc, activePage).find((n) => n.id === id);
      if (!node) return;
      const current = node.name ?? node.title ?? "";
      if (!trimmed || trimmed === current) return;
      if (!ledger()) return;
      const nodes = nodesOf(doc, activePage).map((n) => (n.id === id ? { ...n, name: trimmed } : n));
      commitNewDoc(mapPage(doc, activePage, () => nodes));
    },

    toggleNodeLock: (id) => {
      const { doc, activePage } = get();
      if (!doc) return;
      if (!ledger()) return;
      const nodes = nodesOf(doc, activePage).map((n) => (n.id === id ? { ...n, locked: !n.locked } : n));
      commitNewDoc(mapPage(doc, activePage, () => nodes));
    },

    toggleNodeHidden: (id) => {
      const { doc, activePage } = get();
      if (!doc) return;
      if (!ledger()) return;
      const nodes = nodesOf(doc, activePage).map((n) => (n.id === id ? { ...n, hidden: !n.hidden } : n));
      commitNewDoc(mapPage(doc, activePage, () => nodes), {
        selection: get().selection.filter((sid) => sid !== id || !nodes.find((n) => n.id === id)?.hidden),
      });
    },

    /* ---- document ---- */

    setCanvas: (patch) => {
      const { doc, canvas } = get();
      if (!doc) return;
      if (!ledger()) return;
      const next = { ...canvas, ...patch };
      set({ canvas: next });
      schedulePersist();
    },

    setDocMeta: (patch) => {
      const { doc } = get();
      if (!doc) return;
      if (!ledger()) return;
      commitNewDoc({ ...doc, ...patch });
    },

    /* ---- theme (phase 10) ---- */

    /**
     * Dress the board in a design system. One history entry holds the
     * whole decision: the canvas carries the settings, the paper and
     * the chart palettes follow them live, and the restyle pass
     * re-dresses every frame, typeface and chart wardrobe. Bindings,
     * measures, filters and calculations are carried across untouched.
     */
    setTheme: (theme, options) => {
      const { doc, canvas } = get();
      const resolved = resolveTheme(theme, "light");

      if (!doc) {
        // No board yet — the settings travel with the project's canvas
        // (persisted by the editor store) and dress the next board.
        useEditorStore.getState().updateCanvas({ theme });
        if (options?.announce !== false) {
          toast.success(resolved ? `Dressed for ${resolved.label}` : "Back to the house style", {
            description: "The theme travels with this canvas — the next board is born dressed in it.",
          });
        }
        return;
      }

      const nextCanvas: CanvasDoc = resolved
        ? { ...restyledCanvas(canvas, resolved), theme }
        : { ...canvas, theme: null };
      if (!ledger()) return;
      const nextDoc = resolved ? restyleDoc(doc, resolved) : doc;
      set({ canvas: nextCanvas });
      commitNewDoc(nextDoc);
      if (options?.announce !== false) {
        toast.success(resolved ? `Redesigned as ${resolved.label}` : "Back to the house style", {
          description: resolved
            ? "Every frame, typeface and colour re-dressed — the data and calculations untouched. Undo returns the old look."
            : "The house papers return. Undo brings the theme back.",
        });
      }
    },

    /**
     * Apply the design review's patches in one undoable step: series
     * colours return to the palette, paddings and radii agree, labels
     * reach reading size, long-named bars turn horizontal, the masthead
     * grows a spine, the left rail aligns.
     */
    applyDesignFixes: (fixes) => {
      const { doc } = get();
      if (!doc || fixes.length === 0) return;
      if (!ledger()) return;

      const idSet = new Set(fixes.flatMap((f) => f.nodeIds ?? []));

      const nextDoc: DashboardDoc = {
        ...doc,
        pages: doc.pages.map((page) => ({
          ...page,
          nodes: page.nodes.map((node) => {
            if (!idSet.has(node.id)) return node;
            let next: CanvasNode = { ...node };

            for (const fix of fixes) {
              if (!fix.nodeIds?.includes(node.id)) continue;
              switch (fix.kind) {
                case "reset-series-colors": {
                  if (next.kind !== "chart") break;
                  const spec = next.spec as { chart?: unknown; config?: Record<string, unknown> };
                  next = {
                    ...next,
                    spec: { ...spec, config: { ...(spec.config ?? {}), seriesColors: [] } },
                  };
                  break;
                }
                case "unify-padding": {
                  next = { ...next, style: { ...(next.style ?? {}), padding: fix.padding } };
                  break;
                }
                case "unify-radius": {
                  next = { ...next, style: { ...(next.style ?? {}), radius: fix.radius } };
                  break;
                }
                case "unify-shadow": {
                  next = { ...next, style: { ...(next.style ?? {}), shadow: fix.shadow } };
                  break;
                }
                case "raise-label-size": {
                  if (next.kind !== "chart") break;
                  const spec = next.spec as { chart?: unknown; config?: Record<string, unknown> };
                  next = {
                    ...next,
                    spec: { ...spec, config: { ...(spec.config ?? {}), labelFontSize: fix.size } },
                  };
                  break;
                }
                case "to-horizontal-bars": {
                  const binding = next.binding as
                    | { chartKind?: string; sort?: string; limit?: number | null }
                    | null;
                  if (!binding || binding.chartKind !== "bar") break;
                  next = {
                    ...next,
                    binding: {
                      ...binding,
                      chartKind: "hbar",
                      sort: "value-desc",
                      limit: binding.limit ?? 10,
                    } as CanvasNode["binding"],
                  };
                  break;
                }
                case "raise-title": {
                  const spec = next.spec as
                    | { text?: string; style?: Record<string, unknown> }
                    | undefined;
                  next = {
                    ...next,
                    spec: {
                      ...(spec ?? {}),
                      style: { ...(spec?.style ?? {}), fontSize: fix.size },
                    },
                  };
                  break;
                }
                case "align-left": {
                  // geometry patches run below (they need the page's own x)
                  break;
                }
              }
            }
            return next;
          }).map((node) => {
            // alignment happens in page space — the rail every node joins
            const alignFix = fixes.find(
              (f) => f.kind === "align-left" && f.nodeIds?.includes(node.id),
            );
            if (!alignFix || alignFix.kind !== "align-left") return node;
            const dx = alignFix.x - node.x;
            return dx === 0 ? node : { ...node, x: alignFix.x };
          }),
        })),
      };

      commitNewDoc(nextDoc);
      toast.success("The board tidied itself", {
        description: `${fixes.length} design note${fixes.length === 1 ? "" : "s"} resolved — undo returns the previous composition.`,
      });
    },

    /* ---- viewport / modes ---- */

    setZoom: (zoom) => {
      const z = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, zoom));
      if (z === get().zoom) return;
      set({ zoom: z });
    },

    zoomBy: (factor) => get().setZoom(get().zoom * factor),

    setPan: (x, y) => set({ pan: { x, y } }),

    resetViewport: () => set({ zoom: 1, pan: { x: 0, y: 0 } }),

    setPreview: (v) => set({ preview: v, editingTextId: null }),

    setSnapToGrid: (v) => set({ snapToGrid: v }),

    requestFit: () => set((s) => ({ fitSignal: s.fitSignal + 1 })),

    setShortcutsOpen: (v) => set({ shortcutsOpen: v }),

    setMobilePropertiesOpen: (v) => set({ mobilePropertiesOpen: v }),

    /* ---- filters: one truth per field, written by controls and clicks ---- */

    setFilterValues: (datasetId, field, values, scope = "all-pages") => {
      const key = filterKey(datasetId, field);
      const { filterState } = get();
      if (values.length === 0) {
        if (!(key in filterState)) return;
        const { [key]: _removed, ...rest } = filterState;
        set({ filterState: rest });
        return;
      }
      const existing = filterState[key];
      if (
        existing &&
        existing.scope === scope &&
        existing.origin !== "cross" &&
        (existing.values?.length ?? 0) === values.length &&
        values.every((v, i) => existing.values?.[i] === v)
      ) {
        return;
      }
      set({
        filterState: {
          ...filterState,
          [key]: { datasetId, field, scope, origin: "control", values },
        },
      });
    },

    toggleFilterValue: (datasetId, field, value, scope = "all-pages") => {
      const key = filterKey(datasetId, field);
      const existing = get().filterState[key];
      const current = existing?.origin === "cross" ? [] : (existing?.values ?? []);
      const values = current.includes(value)
        ? current.filter((v) => v !== value)
        : [...current, value];
      get().setFilterValues(datasetId, field, values, scope);
    },

    setFilterRange: (datasetId, field, min, max, scope = "all-pages") => {
      const key = filterKey(datasetId, field);
      const { filterState } = get();
      if (min === null && max === null) {
        if (!(key in filterState)) return;
        const { [key]: _removed, ...rest } = filterState;
        set({ filterState: rest });
        return;
      }
      set({
        filterState: {
          ...filterState,
          [key]: {
            datasetId,
            field,
            scope,
            origin: "control",
            ...(min !== null ? { min } : {}),
            ...(max !== null ? { max } : {}),
          },
        },
      });
    },

    setFilterDateRange: (datasetId, field, from, to, scope = "all-pages") => {
      const key = filterKey(datasetId, field);
      const { filterState } = get();
      if (from === null && to === null) {
        if (!(key in filterState)) return;
        const { [key]: _removed, ...rest } = filterState;
        set({ filterState: rest });
        return;
      }
      set({
        filterState: {
          ...filterState,
          [key]: {
            datasetId,
            field,
            scope,
            origin: "control",
            ...(from !== null ? { from } : {}),
            ...(to !== null ? { to } : {}),
          },
        },
      });
    },

    clearFilter: (datasetId, field) => {
      const key = filterKey(datasetId, field);
      const { filterState } = get();
      if (!(key in filterState)) return;
      const { [key]: _removed, ...rest } = filterState;
      set({ filterState: rest });
    },

    resetAllFilters: () => {
      const { filterState, drillState } = get();
      if (
        Object.keys(filterState).every((k) => !liveFilterActive(filterState[k])) &&
        Object.keys(drillState).length === 0
      ) {
        return;
      }
      set({ filterState: {}, drillState: {} });
    },

    applyCrossFilter: (datasetId, field, value) => {
      const key = filterKey(datasetId, field);
      const { filterState } = get();
      const existing = filterState[key];
      const current = existing?.values ?? [];
      const values = current.includes(value)
        ? current.filter((v) => v !== value)
        : [...current, value];
      if (values.length === 0) {
        if (key in filterState) {
          const { [key]: _removed, ...rest } = filterState;
          set({ filterState: rest });
        }
        return;
      }
      set({
        filterState: {
          ...filterState,
          [key]: { datasetId, field, scope: "all-pages", origin: "cross", values },
        },
      });
    },

    applyCrossRangeFilter: (datasetId, field, from, to) => {
      const key = filterKey(datasetId, field);
      const { filterState } = get();
      const existing = filterState[key];
      // Toggling the same window removes it.
      if (existing?.origin === "cross" && existing.from === from && existing.to === to) {
        const { [key]: _removed, ...rest } = filterState;
        set({ filterState: rest });
        return;
      }
      set({
        filterState: {
          ...filterState,
          [key]: { datasetId, field, scope: "all-pages", origin: "cross", from, to },
        },
      });
    },

    /* ---- drill: one chart's walk down the grain ladder ---- */

    drillDown: (nodeId, crumb) => {
      const { drillState } = get();
      const path = drillState[nodeId] ?? [];
      set({ drillState: { ...drillState, [nodeId]: [...path, crumb] } });
    },

    drillTo: (nodeId, level) => {
      const { drillState } = get();
      const path = drillState[nodeId] ?? [];
      if (level >= path.length) return;
      if (level <= 0) {
        const { [nodeId]: _removed, ...rest } = drillState;
        set({ drillState: rest });
        return;
      }
      set({ drillState: { ...drillState, [nodeId]: path.slice(0, level) } });
    },

    setEditingText: (id) => set({ editingTextId: id }),

    /* ---- history ---- */

    undo: () => {
      const { past, doc, canvas, activePage } = get();
      if (past.length === 0 || !doc) return;
      if (persistTimer) clearTimeout(persistTimer);
      const previous = past[past.length - 1];
      const current: Snapshot = { doc: structuredClone(doc), canvas: structuredClone(canvas), activePage };
      set({
        doc: previous.doc,
        canvas: previous.canvas,
        activePage: Math.min(previous.activePage, previous.doc.pages.length - 1),
        past: past.slice(0, -1),
        future: [current, ...get().future],
        selection: [],
        editingTextId: null,
      });
      schedulePersist();
    },

    redo: () => {
      const { future, doc, canvas, activePage } = get();
      if (future.length === 0 || !doc) return;
      if (persistTimer) clearTimeout(persistTimer);
      const next = future[0];
      const current: Snapshot = { doc: structuredClone(doc), canvas: structuredClone(canvas), activePage };
      set({
        doc: next.doc,
        canvas: next.canvas,
        activePage: Math.min(next.activePage, next.doc.pages.length - 1),
        past: [...get().past, current],
        future: future.slice(1),
        selection: [],
        editingTextId: null,
      });
      schedulePersist();
    },
  };
});

/* ------------------------------------------------------------------ *
 * Derived helpers (selectors)
 * ------------------------------------------------------------------ */

export function activeNodes(state: { doc: DashboardDoc | null; activePage: number }): CanvasNode[] {
  return nodesOf(state.doc, state.activePage);
}

/** Human summary of the working document, for the status line. */
export function documentStats(state: { doc: DashboardDoc | null }): { elements: number; pages: number } {
  return { elements: countNodes(state.doc), pages: state.doc?.pages.length ?? 0 };
}
