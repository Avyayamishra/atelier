"use client";

import { create } from "zustand";
import type { CanvasDoc, DashboardDoc } from "@/engines/editor/types";
import type { DashboardBrief, Recommendation } from "@/engines/viz/types";
import { fallbackBrief, recommendDataset } from "@/engines/viz";
import { composeDashboard } from "@/engines/viz/compose";
import { arrangeDashboard } from "@/engines/editor/arrange";
import { migrateDashboardDoc } from "@/engines/editor/types";
import {
  blendName,
  computeJoinChain,
  computeUnion,
  describeRecipe,
  invalidateResolution,
  planUnifiedWorkspace,
  registerDatasetForDuck,
  resolveDataset,
  warmUpDuck,
} from "@/engines/data";
import {
  heavyDetectRelationships,
  heavyIntelligence,
  heavyProfile,
  teardownHeavyWorker,
} from "@/lib/perf/heavy";
import type {
  CalculatedField,
  DerivationRecipe,
  IntelligenceReport,
  Relationship,
  RelationshipCandidate,
  TransformStep,
} from "@/engines/data/types";
import type { DatasetRecord, ProjectMeta } from "@/lib/projects/types";
import type { BriefElementInput, BriefRequest } from "@/lib/ai/types";
import { newId } from "@/lib/projects/store";
import {
  addDatasetToProject,
  deleteDataset as deleteDatasetPersist,
  loadProject as loadProjectPersist,
  renameProject as renameProjectPersist,
  updateDatasetRecord,
  updateProjectCanvas,
  updateProjectDashboard,
  updateProjectModel,
  updateDatasetPreparation,
} from "@/lib/projects/manager";
import { createBackup } from "@/lib/projects/backup";
import { releaseMemory } from "@/lib/perf/memory";
import { aiFetch } from "@/lib/privacy/ai-gate";
import { useProjectsStore } from "./use-projects-store";
import { toast } from "sonner";
import { resolveTheme } from "@/engines/theme/resolve";
import { restyleDoc } from "@/engines/theme/restyle";

export type EditorPanel =
  | "assistant"
  | "data"
  | "layout"
  | "insights"
  | "elements"
  | "layers"
  | "model"
  | "theme"
  | null;
export type SuggestionsState = "idle" | "loading" | "ready";
export type LoadState = "idle" | "loading" | "ready" | "missing";
export type BriefState = "idle" | "loading" | "ready";

/** The generation ceremony, stage by stage. */
const GENERATION_STAGES = [
  "Studying the columns",
  "Selecting the headline figures",
  "Discovering the comparisons",
  "Composing the charts",
  "Naming and arranging the board",
];

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The dashboard workspace state — the design editor's document and the
 * datasets feeding it. Suggestions are computed by the visualization
 * engine from the active dataset; the intelligence study comes from the
 * data engine (deterministic, recomputed for legacy phase-1 records).
 *
 * Phase 3 adds the generated dashboard: its document, the advisory
 * naming cache (with a deterministic fallback), and the generation
 * ceremony's state machine. All computation happens on-device; the
 * language model only ever names the result.
 */

interface EditorState {
  projectId: string | null;
  project: ProjectMeta | null;
  datasets: DatasetRecord[];
  activeDatasetId: string | null;
  suggestions: Recommendation[] | null;
  suggestionsState: SuggestionsState;
  insights: IntelligenceReport | null;
  insightsState: SuggestionsState;
  panel: EditorPanel;
  loadState: LoadState;
  /** Phase 3 — the project's generated dashboard (null until generated) */
  dashboard: DashboardDoc | null;
  /** advisory naming cache, keyed by dataset id */
  briefs: Record<string, DashboardBrief>;
  briefState: BriefState;
  generation: { active: boolean; stage: number; stages: string[]; detail: string | null };
  loadProject: (id: string) => Promise<boolean>;
  unload: () => void;
  setPanel: (panel: EditorPanel) => void;
  setActiveDataset: (id: string) => void;
  updateCanvas: (patch: Partial<CanvasDoc>) => void;
  addDataset: (record: DatasetRecord) => void;
  renameProject: (name: string) => Promise<void>;
  /** Fetch (or reuse) the advisory name for a dataset — falls back deterministically. */
  ensureBrief: (datasetId: string) => Promise<DashboardBrief>;
  /** Run the generation ceremony for the active dataset. */
  generateDashboard: () => Promise<void>;

  /* ---- phase 6 — calculated fields & transformations ---- */
  /** the calculated fields of a dataset (raw record + effective view). */
  calculatedFieldsOf: (datasetId: string) => CalculatedField[];
  /** author / edit one calculated field (persisted + resolution invalidated). */
  saveCalculatedField: (datasetId: string, field: CalculatedField) => Promise<boolean>;
  /** remove one calculated field. */
  removeCalculatedField: (datasetId: string, fieldId: string) => Promise<boolean>;
  /** replace a dataset's whole transformation pipeline (persisted). */
  saveTransforms: (datasetId: string, steps: TransformStep[]) => Promise<boolean>;
  /** the effective (prepared) dataset a binding should read. */
  resolvedDataset: (datasetId: string) => DatasetRecord | null;

  /* ---- phase 8 — the data model: relationships & blends ---- */
  /** the project's relationship edges (persisted on the meta). */
  relationships: Relationship[];
  /** where each dataset sits in the visual model editor. */
  modelLayout: Record<string, { x: number; y: number }>;
  /** true while the key detector is scanning the archive. */
  modelDetecting: boolean;
  /** study the archive for primary/foreign keys — pure compute, no writes. */
  detectRelationships: () => Promise<RelationshipCandidate[]>;
  /** persist a set of relationship edges as the project's data model. */
  applyRelationships: (relationships: Relationship[]) => Promise<boolean>;
  /** remember where the model editor's nodes sit (debounced persist). */
  saveModelLayout: (layout: Record<string, { x: number; y: number }>) => void;
  /** materialize a blend (join chain / union) as a new derived dataset. */
  createDerivedDataset: (
    recipe: DerivationRecipe,
    name?: string,
  ) => Promise<DatasetRecord | null>;
  /** remove a dataset (blocked while another blend feeds from it). */
  removeDataset: (id: string) => Promise<boolean>;
  /** detect keys, then blend the fact table with its dimensions. */
  createUnifiedWorkspace: () => Promise<DatasetRecord | null>;
  /** recompute every derived dataset from its parents' current data. */
  reconcileDerived: () => Promise<void>;
}

let suggestionToken = 0;
let canvasSaveTimer: ReturnType<typeof setTimeout> | null = null;
let modelLayoutSaveTimer: ReturnType<typeof setTimeout> | null = null;
/** Last-seen derivation signatures — blends whose parents did not change are skipped. */
const derivationSignatures = new Map<string, string>();

export const useEditorStore = create<EditorState>((set, get) => ({
  projectId: null,
  project: null,
  datasets: [],
  activeDatasetId: null,
  suggestions: null,
  suggestionsState: "idle",
  insights: null,
  insightsState: "idle",
  panel: "data",
  loadState: "idle" as LoadState,
  dashboard: null,
  briefs: {},
  briefState: "idle",
  generation: { active: false, stage: 0, stages: GENERATION_STAGES, detail: null },
  relationships: [],
  modelLayout: {},
  modelDetecting: false,

  loadProject: async (id) => {
    set({ loadState: "loading" });
    const loaded = await loadProjectPersist(id);
    if (!loaded) {
      set({
        projectId: null,
        project: null,
        datasets: [],
        activeDatasetId: null,
        suggestions: null,
        suggestionsState: "idle",
        insights: null,
        insightsState: "idle",
        dashboard: null,
        briefState: "idle",
        loadState: "missing",
      });
      return false;
    }

    const { meta, datasets } = loaded;
    derivationSignatures.clear();
    set({
      projectId: id,
      project: meta,
      datasets,
      activeDatasetId: datasets[0]?.id ?? null,
      suggestions: null,
      suggestionsState: datasets.length > 0 ? "loading" : "idle",
      insights: null,
      insightsState: datasets.length > 0 ? "loading" : "idle",
      dashboard: meta.dashboard ? migrateDashboardDoc(meta.dashboard) : null,
      briefState: "idle",
      relationships: meta.relationships ?? [],
      modelLayout: meta.modelLayout ?? {},
      // Once a board exists, the elements library is the natural first panel.
      panel: meta.dashboard ? "elements" : "data",
      loadState: "ready",
    });

    // Warm the SQL engine in the background — the workspace keeps working
    // with the local JS engine until it is ready. Registration carries the
    // PREPARED view (transforms folded), matching what the analysis reads.
    warmUpDuck();
    for (const ds of datasets) {
      void registerDatasetForDuck(resolveDataset(ds)).catch(() => undefined);
    }

    // Phase 8 — bring every blend back in step with its parents (transforms
    // or calculated fields may have moved since the last visit), then study
    // the first dataset.
    void get().reconcileDerived();

    if (datasets[0]) {
      void computeSuggestions(datasets[0].id, set, get);
    }
    return true;
  },

  unload: () => {
    if (canvasSaveTimer) clearTimeout(canvasSaveTimer);
    if (modelLayoutSaveTimer) clearTimeout(modelLayoutSaveTimer);
    canvasSaveTimer = null;
    modelLayoutSaveTimer = null;
    suggestionToken++;
    derivationSignatures.clear();
    // Phase 12 — leaving a project releases its derived artefacts: the
    // filtered-row views and column maps go, the analysis worker rests,
    // and the resolution cache forgets this session's datasets.
    const released = get().datasets.map((d) => d.id);
    releaseMemory(released);
    teardownHeavyWorker();
    set({
      projectId: null,
      project: null,
      datasets: [],
      activeDatasetId: null,
      suggestions: null,
      suggestionsState: "idle",
      insights: null,
      insightsState: "idle",
      dashboard: null,
      briefState: "idle",
      relationships: [],
      modelLayout: {},
      modelDetecting: false,
      panel: "data",
      loadState: "idle",
    });
  },

  setPanel: (panel) => set({ panel }),

  setActiveDataset: (id) => {
    if (get().activeDatasetId === id) return;
    const cachedBrief = get().briefs[id];
    set({
      activeDatasetId: id,
      suggestions: null,
      suggestionsState: "loading",
      insights: null,
      insightsState: "loading",
      briefState: cachedBrief ? "ready" : "idle",
    });
    void computeSuggestions(id, set, get);
  },

  updateCanvas: (patch) => {
    const project = get().project;
    if (!project) return;
    const canvas = { ...project.canvas, ...patch };
    set({ project: { ...project, canvas } });

    if (canvasSaveTimer) clearTimeout(canvasSaveTimer);
    canvasSaveTimer = setTimeout(() => {
      canvasSaveTimer = null;
      void updateProjectCanvas(project.id, canvas)
        .then(() => useProjectsStore.getState().refresh())
        .catch(() => undefined);
    }, 500);
  },

  addDataset: (record) => {
    set((s) => ({
      datasets: [...s.datasets, record],
      activeDatasetId: record.id,
      suggestions: null,
      suggestionsState: "loading",
      insights: null,
      insightsState: "loading",
    }));
    void registerDatasetForDuck(resolveDataset(record)).catch(() => undefined);
    void computeSuggestions(record.id, set, get);
  },

  renameProject: async (name) => {
    const project = get().project;
    if (!project) return;
    const trimmed = name.trim();
    if (!trimmed) return;
    set({ project: { ...project, name: trimmed } });
    await renameProjectPersist(project.id, trimmed);
    await useProjectsStore.getState().refresh();
  },

  ensureBrief: async (datasetId) => {
    const state = get();
    const ds = state.datasets.find((d) => d.id === datasetId);
    if (!ds) {
      return { title: "Overview", subtitle: "Headline figures.", aiAssisted: false };
    }
    const cached = state.briefs[datasetId];
    if (cached) return cached;

    if (get().activeDatasetId === datasetId) set({ briefState: "loading" });
    const report: IntelligenceReport =
      ds.intelligence ?? buildIntelligence(ds.profile, ds.columns, ds.rows);
    const elements: BriefElementInput[] = report.suggestions
      .slice(0, 6)
      .map((s): BriefElementInput | null => {
        switch (s.kind) {
          case "trend":
            return { kind: "trend", title: s.title };
          case "comparison":
            return { kind: "comparison", title: s.title };
          case "composition":
            return { kind: "composition", title: s.title };
          case "correlation":
            return { kind: "correlation", title: s.title };
          case "derived":
            return { kind: "kpi", title: s.title };
          default:
            return null;
        }
      })
      .filter((e): e is BriefElementInput => e !== null);
    if (elements.length === 0) {
      // Compose a minimal element list from the census so the namer has context.
      for (const m of report.measures.slice(0, 3)) {
        elements.push({ kind: "kpi", title: `Total ${m}` });
      }
    }

    const payload: BriefRequest = {
      datasetName: ds.name,
      rowCount: ds.rowCount,
      columnCount: ds.columns.length,
      measures: report.measures.slice(0, 12),
      dimensions: report.dimensions.slice(0, 12),
      geography: report.geography.slice(0, 12),
      dateColumns: report.dateColumns.slice(0, 12),
      elements,
    };

    let brief: DashboardBrief;
    try {
      // Phase 12 — the request passes the AI gate: refused before any
      // socket opens when the advisor is off, and the deterministic
      // title stands either way.
      const res = await aiFetch("/api/dashboard-brief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(`brief route returned ${res.status}`);
      const data = (await res.json()) as { brief?: { title: string; subtitle: string } };
      if (!data.brief) throw new Error("no brief in reply");
      brief = {
        title: data.brief.title,
        subtitle: data.brief.subtitle,
        aiAssisted: true,
      };
    } catch {
      // The deterministic title stands — the product never depends on AI.
      brief = fallbackBrief(ds, report, []);
    }

    set((s) => ({
      briefs: { ...s.briefs, [datasetId]: brief },
      briefState: s.activeDatasetId === datasetId ? "ready" : s.briefState,
    }));
    return brief;
  },

  generateDashboard: async () => {
    const state = get();
    const project = state.project;
    const ds = state.datasets.find((d) => d.id === state.activeDatasetId);
    if (!project || !ds || state.generation.active) return;

    set({
      generation: { active: true, stage: 0, stages: GENERATION_STAGES, detail: null },
    });

    try {
      // 0 — the safety net: freeze the board as it stands before the
      // regeneration replaces it. Best effort — a failed snapshot must never
      // stop the work, only lose the parachute.
      if (get().dashboard) {
        void createBackup(project.id, "pre-regeneration").catch(() => undefined);
      }

      // 1 — the study (already computed; a beat for the eye).
      await wait(560);
      set({ generation: { active: true, stage: 1, stages: GENERATION_STAGES, detail: null } });

      // 2 — headline figures.
      await wait(480);
      set({ generation: { active: true, stage: 2, stages: GENERATION_STAGES, detail: null } });

      // 3 — comparisons.
      await wait(440);
      set({ generation: { active: true, stage: 3, stages: GENERATION_STAGES, detail: null } });

      // 4 — the deterministic composition (real work), over the PREPARED data.
      const blueprint = await composeDashboard(resolveDataset(ds));
      if (blueprint.empty) {
        set({
          generation: { active: false, stage: 0, stages: GENERATION_STAGES, detail: null },
        });
        toast.error("Nothing to compose yet", {
          description: blueprint.emptyReason ?? "This dataset offers no elements to chart.",
        });
        return;
      }
      set({
        generation: {
          active: true,
          stage: 3,
          stages: GENERATION_STAGES,
          detail: `${blueprint.nodes.length} elements selected · ${blueprint.notes[0] ?? ""}`,
        },
      });
      await wait(620);

      // 5 — naming (advisory, cached) and arrangement.
      set({ generation: { active: true, stage: 4, stages: GENERATION_STAGES, detail: `${blueprint.nodes.length} elements selected` } });
      const brief = await get().ensureBrief(ds.id);
      const arranged = arrangeDashboard(blueprint.nodes, project.canvas.width, {
        title: brief.title,
        subtitle: brief.subtitle,
      });
      const doc: DashboardDoc = {
        title: brief.title,
        subtitle: brief.subtitle,
        pages: [
          {
            id: "page-1",
            name: "Overview",
            nodes: arranged.nodes,
          },
        ],
        sourceDatasetId: ds.id,
        sourceDatasetName: ds.name,
        generatedAt: Date.now(),
        generator: "atelier-auto-v1",
        notes: blueprint.notes,
        aiAssisted: brief.aiAssisted,
      };
      const canvas: CanvasDoc = {
        ...project.canvas,
        width: arranged.width,
        height: arranged.height,
      };

      // Phase 10 — a canvas that carries a design system dresses the new
      // board in it at birth: presentation only, never the composition.
      const dressed = resolveTheme(canvas.theme, "light");
      const themedDoc = dressed ? restyleDoc(doc, dressed) : doc;

      let updatedMeta: ProjectMeta | null = null;
      try {
        updatedMeta = await updateProjectDashboard(project.id, themedDoc, canvas);
      } catch (error) {
        console.warn("[atelier] dashboard persistence failed:", error);
        toast.error("The dashboard could not be saved", {
          description: "It is shown, but reopening the project will restore the empty board.",
        });
      }

      set((s) => ({
        project: updatedMeta ?? { ...s.project!, canvas, dashboard: themedDoc },
        dashboard: themedDoc,
        generation: {
          active: false,
          stage: GENERATION_STAGES.length,
          stages: GENERATION_STAGES,
          detail: `${blueprint.nodes.length} elements · ${blueprint.notes[0] ?? "composed"}`,
        },
      }));
      void useProjectsStore.getState().refresh();
      toast.success("Dashboard generated", {
        description: `${blueprint.nodes.length} elements composed from “${ds.name}” — every one explained on the board.`,
      });
    } catch (error) {
      console.warn("[atelier] generation failed:", error);
      set({
        generation: { active: false, stage: 0, stages: GENERATION_STAGES, detail: null },
      });
      toast.error("Generation failed", {
        description: "The composer hit an unexpected error. Nothing was saved.",
      });
    }
  },

  /* ---------------------------------------------------------------- *
   * Phase 6 — calculated fields & transformations
   * ---------------------------------------------------------------- */

  calculatedFieldsOf: (datasetId) => {
    const dataset = get().datasets.find((d) => d.id === datasetId);
    return dataset?.calculatedFields ?? [];
  },

  saveCalculatedField: async (datasetId, field) => {
    const dataset = get().datasets.find((d) => d.id === datasetId);
    if (!dataset) return false;
    const existing = dataset.calculatedFields ?? [];
    const others = existing.filter((f) => f.id !== field.id);
    const next = [...others, field];

    const updated = await updateDatasetPreparation(datasetId, { calculatedFields: next });
    if (updated === null) {
      toast.error("The field could not be saved", {
        description: "Its formula is still in the editor — retry or close.",
      });
      return false;
    }
    invalidateResolution(datasetId);
    set((s) => ({
      datasets: s.datasets.map((d) => (d.id === datasetId ? updated : d)),
    }));
    // the prepared view changed — keep the SQL mirror in step
    void registerDatasetForDuck(resolveDataset(updated)).catch(() => undefined);
    // the effective dataset changed — suggestions may too
    void computeSuggestions(datasetId, set as (partial: Partial<EditorState>) => void, get);
    // phase 8 — any blend feeding from this dataset must follow the change
    void get().reconcileDerived();
    return true;
  },

  removeCalculatedField: async (datasetId, fieldId) => {
    const dataset = get().datasets.find((d) => d.id === datasetId);
    if (!dataset) return false;
    const next = (dataset.calculatedFields ?? []).filter((f) => f.id !== fieldId);
    const updated = await updateDatasetPreparation(datasetId, { calculatedFields: next });
    if (updated === null) return false;
    invalidateResolution(datasetId);
    set((s) => ({
      datasets: s.datasets.map((d) => (d.id === datasetId ? updated : d)),
    }));
    void get().reconcileDerived();
    return true;
  },

  saveTransforms: async (datasetId, steps) => {
    const dataset = get().datasets.find((d) => d.id === datasetId);
    if (!dataset) return false;
    const updated = await updateDatasetPreparation(datasetId, { transforms: steps });
    if (updated === null) {
      toast.error("The preparation could not be saved", {
        description: "The steps remain in the studio — retry or close.",
      });
      return false;
    }
    invalidateResolution(datasetId);
    set((s) => ({
      datasets: s.datasets.map((d) => (d.id === datasetId ? updated : d)),
    }));
    void registerDatasetForDuck(resolveDataset(updated)).catch(() => undefined);
    void computeSuggestions(datasetId, set as (partial: Partial<EditorState>) => void, get);
    void get().reconcileDerived();
    return true;
  },

  resolvedDataset: (datasetId) => {
    const dataset = get().datasets.find((d) => d.id === datasetId);
    if (!dataset) return null;
    return resolveDataset(dataset);
  },

  /* ---------------------------------------------------------------- *
   * Phase 8 — the data model: relationships & blends
   * ---------------------------------------------------------------- */

  detectRelationships: async () => {
    const datasets = get().datasets;
    if (datasets.length < 2) return [];
    set({ modelDetecting: true });
    try {
      // a beat for the eye — detection itself is a synchronous scan
      await wait(140);
      const grids = datasets.map((d) => {
        const resolved = resolveDataset(d);
        return { id: resolved.id, name: resolved.name, columns: resolved.columns, rows: resolved.rows };
      });
      // Phase 12 — the archive scan runs on the analysis worker when the
      // browser offers one; the main-thread engine answers otherwise.
      return await heavyDetectRelationships(grids);
    } finally {
      set({ modelDetecting: false });
    }
  },

  applyRelationships: async (relationships) => {
    const project = get().project;
    if (!project) return false;
    const meta = await updateProjectModel(project.id, { relationships });
    if (meta === null) {
      toast.error("The relationships could not be saved", {
        description: "The edges remain in the editor — retry or close.",
      });
      return false;
    }
    set({ project: meta, relationships });
    await useProjectsStore.getState().refresh();
    return true;
  },

  saveModelLayout: (layout) => {
    const project = get().project;
    if (!project) return;
    set({ project: { ...project, modelLayout: layout }, modelLayout: layout });
    if (modelLayoutSaveTimer) clearTimeout(modelLayoutSaveTimer);
    modelLayoutSaveTimer = setTimeout(() => {
      modelLayoutSaveTimer = null;
      void updateProjectModel(project.id, { modelLayout: layout })
        .then(() => useProjectsStore.getState().refresh())
        .catch(() => undefined);
    }, 700);
  },

  createDerivedDataset: async (recipe, name) => {
    const state = get();
    const project = state.project;
    if (!project) return null;
    const nameOf = (id: string) => state.datasets.find((d) => d.id === id)?.name ?? "";

    try {
      // 1 — the parents' effective grids (prepared views honour transforms).
      const current = new Map(state.datasets.map((d) => [d.id, d]));
      const gridOf = (id: string) => {
        const parent = current.get(id);
        if (!parent) throw new Error("A dataset this blend feeds from is no longer in the project.");
        const resolved = resolveDataset(parent);
        return { id: resolved.id, name: resolved.name, columns: resolved.columns, rows: resolved.rows };
      };

      type DataColumnT = import("@/engines/data/types").DataColumn;
      type CellValueT = import("@/engines/data/types").CellValue;
      let columns: DataColumnT[];
      let rows: CellValueT[][];
      if (recipe.kind === "union") {
        const parts = recipe.datasetIds.map(gridOf);
        const result = computeUnion(parts);
        columns = result.columns;
        rows = result.rows;
      } else {
        const base = gridOf(recipe.baseDatasetId);
        const hops = recipe.hops.map((hop) => ({ ...hop, grid: gridOf(hop.datasetId) }));
        const result = computeJoinChain(base, hops);
        columns = result.columns;
        rows = result.rows;
      }
      if (rows.length === 0) {
        toast.error("This blend produced no rows", {
          description: "Every join key missed — try another join type or key pair.",
        });
        return null;
      }

      // 2 — the fresh study of the blended grid (worker off-thread when available).
      const profile = await heavyProfile(columns, rows);
      const intelligence = await heavyIntelligence(profile, columns, rows);

      // 3 — the derived record, persisted as its own dataset.
      const fallbackName = blendName(recipe, nameOf);
      const record: DatasetRecord = {
        id: newId(),
        projectId: project.id,
        name: (name ?? "").trim() !== "" ? name!.trim() : fallbackName,
        sourceName: describeRecipe(recipe, nameOf),
        kind: "derived",
        sizeBytes: Math.max(1024, rows.length * columns.length * 14),
        rowCount: rows.length,
        columns,
        profile,
        rows,
        intelligence,
        derivation: recipe,
        revision: 1,
      };
      const meta = await addDatasetToProject(record);
      if (meta === null) {
        toast.error("The blend could not be saved", {
          description: "Nothing was written — retry or close the dialog.",
        });
        return null;
      }

      derivationSignatures.set(record.id, derivationSignatureOf(recipe, current));
      set((s) => ({
        project: meta,
        datasets: [...s.datasets, record],
        relationships: s.relationships,
        activeDatasetId: record.id,
        suggestions: null,
        suggestionsState: "loading",
        insights: null,
        insightsState: "loading",
      }));
      void registerDatasetForDuck(record).catch(() => undefined);
      void computeSuggestions(record.id, set as (partial: Partial<EditorState>) => void, get);
      await useProjectsStore.getState().refresh();
      return record;
    } catch (error) {
      console.warn("[atelier] blend failed:", error);
      toast.error("The blend could not be computed", {
        description:
          error instanceof Error ? error.message : "Check the key fields and try again.",
      });
      return null;
    }
  },

  removeDataset: async (id) => {
    const state = get();
    const project = state.project;
    if (!project) return false;
    const dataset = state.datasets.find((d) => d.id === id);
    if (!dataset) return false;

    // A blend feeding from this dataset would break — block the removal.
    const dependent = state.datasets.find(
      (d) => d.id !== id && d.derivation && recipeDatasetIds(d.derivation).includes(id),
    );
    if (dependent) {
      toast.error(`“${dataset.name}” feeds the blend “${dependent.name}”`, {
        description: "Remove that blend first, then this dataset can leave the archive.",
      });
      return false;
    }

    const meta = await deleteDatasetPersist(id);
    if (meta === null) {
      toast.error("The dataset could not be removed", {
        description: "It remains in the project — nothing was deleted.",
      });
      return false;
    }
    const relationships = state.relationships.filter(
      (r) => r.leftDatasetId !== id && r.rightDatasetId !== id,
    );
    const modelLayout = { ...state.modelLayout };
    delete modelLayout[id];
    const withModel = await updateProjectModel(project.id, { relationships, modelLayout });

    const remaining = state.datasets.filter((d) => d.id !== id);
    const activeDatasetId =
      state.activeDatasetId === id ? (remaining[0]?.id ?? null) : state.activeDatasetId;
    set({
      project: withModel ?? meta,
      datasets: remaining,
      activeDatasetId,
      relationships,
      modelLayout,
      suggestions: null,
      suggestionsState: activeDatasetId ? "loading" : "idle",
      insights: null,
      insightsState: activeDatasetId ? "loading" : "idle",
    });
    if (activeDatasetId) {
      void computeSuggestions(activeDatasetId, set as (partial: Partial<EditorState>) => void, get);
    }
    await useProjectsStore.getState().refresh();
    toast.success(`“${dataset.name}” removed`, {
      description: dataset.derivation
        ? "The datasets it was blended from are untouched."
        : "Any charts bound to it now show their snapshot.",
    });
    return true;
  },

  createUnifiedWorkspace: async () => {
    const state = get();
    const project = state.project;
    if (!project) return null;
    if (state.datasets.length < 2) {
      toast.error("The unified workspace needs at least two datasets", {
        description: "Import a second table (orders, customers, products…) and try again.",
      });
      return null;
    }

    // 1 — study the archive for keys (fresh, whatever the saved model says).
    const candidates = await get().detectRelationships();
    if (candidates.length === 0) {
      toast.error("No keys between these tables were detected", {
        description:
          "Connect them by hand in the model editor — then the workspace can be built.",
      });
      return null;
    }

    // 2 — merge the detected edges into the saved model (existing edges win).
    const byKey = new Map(
      get().relationships.map((r) => [
        relationshipKey(r.leftDatasetId, r.leftField, r.rightDatasetId, r.rightField),
        r,
      ]),
    );
    let added = 0;
    for (const candidate of candidates) {
      const key = relationshipKey(
        candidate.leftDatasetId,
        candidate.leftField,
        candidate.rightDatasetId,
        candidate.rightField,
      );
      if (byKey.has(key)) continue;
      byKey.set(key, {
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
      added += 1;
    }
    const relationships = [...byKey.values()];
    if (added > 0) {
      const ok = await get().applyRelationships(relationships);
      if (!ok) return null;
    }

    // 3 — plan the blend around the fact table.
    const plan = planUnifiedWorkspace(
      state.datasets.map((d) => ({ id: d.id, name: d.name })),
      relationships,
    );
    if (plan === null) {
      toast.error("No fact table to build the workspace on", {
        description: "The detected keys do not connect one table to the others yet.",
      });
      return null;
    }

    // 4 — materialize: left joins from the fact, duplicate keys dropped.
    const recipe: DerivationRecipe = {
      kind: "join",
      baseDatasetId: plan.baseDatasetId,
      hops: plan.hops.map((hop) => ({
        datasetId: hop.datasetId,
        leftField: hop.leftField,
        rightField: hop.rightField,
        joinType: "left",
        dropRightKey: true,
      })),
    };
    const factName = state.datasets.find((d) => d.id === plan.baseDatasetId)?.name ?? "Workspace";
    const record = await get().createDerivedDataset(recipe, `Workspace · ${factName}`);
    if (record) {
      toast.success("The unified workspace is ready", {
        description:
          `${plan.hops.length} table${plan.hops.length === 1 ? "" : "s"} blended onto “${factName}” — ${record.rowCount.toLocaleString()} rows. ${plan.notes[0] ?? ""}`.slice(0, 120),
      });
    }
    return record;
  },

  reconcileDerived: async () => {
    const state = get();
    if (!state.project) return;
    const derived = state.datasets.filter((d) => d.derivation);
    if (derived.length === 0) return;

    // Topological order: a blend that feeds another blend settles first.
    const byId = new Map(state.datasets.map((d) => [d.id, d]));
    const ordered: DatasetRecord[] = [];
    const done = new Set<string>();
    const visiting = new Set<string>();
    const visit = (dataset: DatasetRecord): void => {
      if (done.has(dataset.id)) return;
      if (visiting.has(dataset.id)) return; // a cycle is left untouched
      visiting.add(dataset.id);
      for (const parentId of recipeDatasetIds(dataset.derivation!)) {
        const parent = byId.get(parentId);
        if (parent?.derivation) visit(parent);
      }
      visiting.delete(dataset.id);
      done.add(dataset.id);
      if (dataset.derivation) ordered.push(dataset);
    };
    for (const dataset of derived) visit(dataset);

    // The working set: resolved parents, updated as blends recompute.
    const current = new Map(state.datasets.map((d) => [d.id, d]));

    for (const dataset of ordered) {
      if (get().projectId !== state.projectId) return; // the project closed mid-flight
      const recipe = dataset.derivation!;
      const signature = derivationSignatureOf(recipe, current);
      if (derivationSignatures.get(dataset.id) === signature) continue;

      try {
        const gridOf = (id: string) => {
          const parent = current.get(id);
          if (!parent) throw new Error(`A parent dataset is missing (${id}).`);
          const resolved = resolveDataset(parent);
          return { id: resolved.id, name: resolved.name, columns: resolved.columns, rows: resolved.rows };
        };
        type DataColumnT = import("@/engines/data/types").DataColumn;
        type CellValueT = import("@/engines/data/types").CellValue;
        let columns: DataColumnT[];
        let rows: CellValueT[][];
        if (recipe.kind === "union") {
          const result = computeUnion(recipe.datasetIds.map(gridOf));
          columns = result.columns;
          rows = result.rows;
        } else {
          const base = gridOf(recipe.baseDatasetId);
          const hops = recipe.hops.map((hop) => ({ ...hop, grid: gridOf(hop.datasetId) }));
          const result = computeJoinChain(base, hops);
          columns = result.columns;
          rows = result.rows;
        }
        const profile = await heavyProfile(columns, rows);
        const intelligence = await heavyIntelligence(profile, columns, rows);
        const updated = await updateDatasetRecord(dataset.id, {
          columns,
          rows,
          profile,
          intelligence,
          rowCount: rows.length,
          sizeBytes: Math.max(1024, rows.length * columns.length * 14),
          revision: (dataset.revision ?? 0) + 1,
        });
        if (updated === null) continue; // persistence failed — keep the old grid

        invalidateResolution(dataset.id);
        current.set(dataset.id, updated);
        derivationSignatures.set(dataset.id, signature);
        set((s) => ({
          datasets: s.datasets.map((d) => (d.id === dataset.id ? updated : d)),
        }));
        void registerDatasetForDuck(updated).catch(() => undefined);
      } catch (error) {
        console.warn(`[atelier] Could not recompute the blend "${dataset.name}":`, error);
      }
    }

    // Any blend that changed may feed the active study — refresh it once.
    const activeId = get().activeDatasetId;
    if (activeId && get().datasets.some((d) => d.id === activeId && d.derivation)) {
      void computeSuggestions(activeId, set as (partial: Partial<EditorState>) => void, get);
    }
  },
}));

/* ------------------------------------------------------------------ *
 * Phase 8 helpers
 * ------------------------------------------------------------------ */

/** Every dataset id a recipe references. */
function recipeDatasetIds(recipe: DerivationRecipe): string[] {
  if (recipe.kind === "union") return [...recipe.datasetIds];
  return [recipe.baseDatasetId, ...recipe.hops.map((hop) => hop.datasetId)];
}

/** Identity of a relationship edge, orientation-independent. */
function relationshipKey(
  leftDatasetId: string,
  leftField: string,
  rightDatasetId: string,
  rightField: string,
): string {
  return [leftDatasetId, leftField, rightDatasetId, rightField].sort().join("\u2192");
}

/**
 * The fingerprint of a blend's inputs: the recipe plus the identity of every
 * parent's effective data. When this is unchanged, the blend is already in
 * step with its parents and the recompute is skipped.
 */
function derivationSignatureOf(
  recipe: DerivationRecipe,
  current: Map<string, DatasetRecord>,
): string {
  const describe = (id: string): string => {
    const parent = current.get(id);
    if (!parent) return `${id}:missing`;
    const resolved = resolveDataset(parent);
    return [
      resolved.id,
      resolved.rows.length,
      resolved.columns.length,
      parent.revision ?? 0,
      (parent.transforms ?? []).length,
      (parent.calculatedFields ?? []).map((f) => `${f.id}:${f.formula}`).join(";"),
    ].join("|");
  };
  if (recipe.kind === "union") {
    return `union|${recipe.datasetIds.map(describe).join("||")}`;
  }
  return `join|${describe(recipe.baseDatasetId)}||${recipe.hops
    .map(
      (hop) =>
        `${describe(hop.datasetId)}|${hop.leftField}|${hop.rightField}|${hop.joinType}|${hop.dropRightKey ?? false}`,
    )
    .join("||")}`;
}

async function computeSuggestions(
  datasetId: string,
  set: (partial: Partial<EditorState>) => void,
  get: () => EditorState
) {
  const token = ++suggestionToken;
  const dataset = get().datasets.find((d) => d.id === datasetId);
  if (!dataset) {
    set({ suggestions: null, suggestionsState: "idle", insights: null, insightsState: "idle" });
    return;
  }

  // Phase 6 — the analysis reads the PREPARED dataset: transformation
  // pipeline folded, calculated columns appended. Resolution is cached,
  // so this is cheap after the first call.
  const effective = resolveDataset(dataset);

  // The deterministic intelligence study — Phase 2. Phase 12: the scan
  // runs on the analysis worker when the browser offers one, so a
  // 100k-row study never freezes the interface.
  try {
    const intelligence =
      effective.intelligence ??
      (await heavyIntelligence(effective.profile, effective.columns, effective.rows));
    if (token !== suggestionToken) return;
    set({ insights: intelligence, insightsState: "ready" });
  } catch {
    if (token !== suggestionToken) return;
    set({ insights: null, insightsState: "ready" });
  }

  // Visual recommendations from the visualization engine.
  try {
    const recommendations = await recommendDataset(effective);
    if (token !== suggestionToken) return; // a newer request superseded this one
    set({ suggestions: recommendations, suggestionsState: "ready" });
  } catch {
    if (token !== suggestionToken) return;
    set({ suggestions: null, suggestionsState: "ready" });
  }
}
