/**
 * ATELIER — PROJECT MANAGEMENT LAYER
 *
 * The project management layer connects the data / visualization / editor
 * layers and owns local persistence. A project is a named dashboard canvas
 * plus the datasets attached to it; everything lives in IndexedDB on the
 * user's device (privacy-first — nothing ever leaves the browser).
 *
 * Error policy: reads degrade to safe values (empty lists / null) so the UI
 * never hard-crashes on a missing or corrupted record; mutations log a
 * warning and return null (or void) on failure. The one exception is
 * `createProject`, which rejects when persistence fails — that is truly
 * unrecoverable, since there is no honest ProjectMeta to return.
 */

import { DEFAULT_CANVAS, type CanvasDoc, type DashboardDoc } from "@/engines/editor/types";
import type {
  CalculatedField,
  DatasetRecord,
  DatasetSummary,
  DerivationRecipe,
  ProjectMeta,
  Relationship,
  TransformStep,
} from "./types";
import * as store from "./store";

/** Lightweight descriptor of a dataset, kept on the project record. */
function summarize(dataset: DatasetRecord): DatasetSummary {
  return {
    id: dataset.id,
    name: dataset.name,
    kind: dataset.kind,
    rowCount: dataset.rowCount,
    sizeBytes: dataset.sizeBytes,
  };
}

/**
 * Read-modify-write a project record with a patch; always bumps updatedAt.
 * Returns the updated meta, or null when the project is missing or the write
 * fails.
 */
async function patchProject(
  id: string,
  patch: Partial<ProjectMeta>,
): Promise<ProjectMeta | null> {
  try {
    const meta = await store.getProject(id);
    if (meta === null) return null;
    const updated: ProjectMeta = { ...meta, ...patch, updatedAt: Date.now() };
    await store.putProject(updated);
    return updated;
  } catch (error) {
    console.warn(`[atelier] Could not update project "${id}":`, error);
    return null;
  }
}

/** List every project, most recently updated first. Empty array on failure. */
export async function listProjects(): Promise<ProjectMeta[]> {
  try {
    const projects = await store.getAllProjects();
    return [...projects].sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (error) {
    console.warn("[atelier] Could not list projects:", error);
    return [];
  }
}

/**
 * Load a project together with all of its datasets. Datasets are returned
 * in the order recorded in `datasetIds`; dangling ids are skipped and
 * orphaned-but-owned records are appended. Null when the project is missing.
 */
export async function loadProject(
  id: string,
): Promise<{ meta: ProjectMeta; datasets: DatasetRecord[] } | null> {
  try {
    const meta = await store.getProject(id);
    if (meta === null) return null;
    const records = await store.getDatasetsByProject(id);
    const byId = new Map(records.map((record) => [record.id, record]));
    const datasets: DatasetRecord[] = [];
    for (const datasetId of meta.datasetIds) {
      const record = byId.get(datasetId);
      if (record !== undefined) {
        datasets.push(record);
        byId.delete(datasetId);
      }
    }
    for (const record of byId.values()) {
      datasets.push(record);
    }
    return { meta, datasets };
  } catch (error) {
    console.warn(`[atelier] Could not load project "${id}":`, error);
    return null;
  }
}

/**
 * Create a project from an imported dataset. The name is trimmed and falls
 * back to "Untitled project" when empty; the project starts with the default
 * canvas. The dataset's `projectId` is re-assigned to the new project (the
 * caller's value is not trusted). Rejects if persistence fails — the only
 * truly unrecoverable case.
 */
export async function createProject(name: string, dataset: DatasetRecord): Promise<ProjectMeta> {
  const projectId = store.newId();
  const datasetId = dataset.id || store.newId();
  const now = Date.now();
  const trimmed = name.trim();
  const meta: ProjectMeta = {
    id: projectId,
    name: trimmed.length > 0 ? trimmed : "Untitled project",
    createdAt: now,
    updatedAt: now,
    datasetIds: [datasetId],
    datasetSummaries: [summarize({ ...dataset, id: datasetId })],
    canvas: { ...DEFAULT_CANVAS },
  };
  const record: DatasetRecord = { ...dataset, id: datasetId, projectId };
  try {
    // Store the dataset first: a crash in between leaves an orphan dataset
    // (harmless) instead of a project pointing at a missing dataset.
    await store.putDataset(record);
    await store.putProject(meta);
    return meta;
  } catch (error) {
    console.warn("[atelier] Could not create project:", error);
    throw error;
  }
}

/**
 * Create a project from one or more imported datasets (phase 2 multi-file
 * import). Same guarantees as createProject: rejects only when persistence
 * fails. Dataset ids are kept when already set, otherwise generated; every
 * record is re-bound to the new project.
 */
export async function createProjectFromDatasets(
  name: string,
  datasets: DatasetRecord[],
): Promise<ProjectMeta> {
  const projectId = store.newId();
  const now = Date.now();
  const trimmed = name.trim();
  const bound = datasets.map((dataset) => ({
    ...dataset,
    id: dataset.id || store.newId(),
    projectId,
  }));
  const meta: ProjectMeta = {
    id: projectId,
    name: trimmed.length > 0 ? trimmed : "Untitled project",
    createdAt: now,
    updatedAt: now,
    datasetIds: bound.map((dataset) => dataset.id),
    datasetSummaries: bound.map(summarize),
    canvas: { ...DEFAULT_CANVAS },
  };
  try {
    // Datasets first: a crash in between leaves orphan datasets (harmless)
    // instead of a project pointing at missing datasets.
    for (const record of bound) {
      await store.putDataset(record);
    }
    await store.putProject(meta);
    return meta;
  } catch (error) {
    console.warn("[atelier] Could not create project:", error);
    throw error;
  }
}

/**
 * Rename a project. The name is trimmed; an empty name is a no-op returning
 * null. Bumps updatedAt and returns the updated meta.
 */
export async function renameProject(id: string, name: string): Promise<ProjectMeta | null> {
  const trimmed = name.trim();
  if (trimmed.length === 0) return null;
  return patchProject(id, { name: trimmed });
}

/** Delete a project and every dataset it owns. Failures are warned and swallowed. */
export async function deleteProject(id: string): Promise<void> {
  try {
    // Datasets first: a crash in between leaves orphaned dataset records
    // (invisible to the UI) rather than a project referencing missing data.
    await store.deleteDatasetsByProject(id);
    await store.deleteProject(id);
  } catch (error) {
    console.warn(`[atelier] Could not delete project "${id}":`, error);
  }
}

/**
 * Duplicate a project: loads it, deep-copies the meta and every dataset with
 * fresh ids (rows are copied per-row via slice for safety), keeps a fresh
 * createdAt and the name "<original> (copy)". Phase 8: relationship edges
 * and derivation recipes are remapped onto the copied dataset ids. Null
 * when the source is missing.
 */
export async function duplicateProject(id: string): Promise<ProjectMeta | null> {
  try {
    const loaded = await loadProject(id);
    if (loaded === null) return null;
    const { meta, datasets } = loaded;
    const projectId = store.newId();
    const now = Date.now();
    // Pass 1: assign every copy's id so forward references remap correctly.
    const idMap = new Map<string, string>();
    for (const dataset of datasets) {
      idMap.set(dataset.id, store.newId());
    }
    const copies: DatasetRecord[] = datasets.map((dataset) => ({
      ...dataset,
      id: idMap.get(dataset.id)!,
      projectId,
      rows: dataset.rows.map((row) => row.slice()),
      derivation: dataset.derivation ? remapRecipe(dataset.derivation, idMap) : undefined,
    }));
    const relationships = (meta.relationships ?? []).map((rel) => ({
      ...rel,
      id: store.newId(),
      leftDatasetId: idMap.get(rel.leftDatasetId) ?? rel.leftDatasetId,
      rightDatasetId: idMap.get(rel.rightDatasetId) ?? rel.rightDatasetId,
    }));
    const modelLayout = meta.modelLayout ? { ...meta.modelLayout } : undefined;
    const copy: ProjectMeta = {
      ...meta,
      id: projectId,
      name: `${meta.name} (copy)`,
      createdAt: now,
      updatedAt: now,
      datasetIds: copies.map((dataset) => dataset.id),
      datasetSummaries: copies.map(summarize),
      canvas: { ...meta.canvas },
      relationships,
      ...(modelLayout !== undefined ? { modelLayout } : {}),
    };
    for (const dataset of copies) {
      await store.putDataset(dataset);
    }
    await store.putProject(copy);
    return copy;
  } catch (error) {
    console.warn(`[atelier] Could not duplicate project "${id}":`, error);
    return null;
  }
}

/** Replace a project's canvas document (bumps updatedAt). Null when missing. */
export async function updateProjectCanvas(
  id: string,
  canvas: CanvasDoc,
): Promise<ProjectMeta | null> {
  return patchProject(id, { canvas: { ...canvas } });
}

/**
 * Phase 3 / 4 — persist the dashboard document (pages of placed elements)
 * together with the (possibly re-sized) canvas it was arranged on. Null
 * when the project is missing.
 */
export async function updateProjectDashboard(
  id: string,
  dashboard: DashboardDoc,
  canvas: CanvasDoc,
): Promise<ProjectMeta | null> {
  const doc: DashboardDoc = {
    ...dashboard,
    pages: (dashboard.pages ?? []).map((page) => ({ ...page, nodes: [...page.nodes] })),
  };
  return patchProject(id, {
    dashboard: doc,
    canvas: { ...canvas },
  });
}

/** Bump a project's updatedAt without other changes. Null when missing. */
export async function touchProject(id: string): Promise<ProjectMeta | null> {
  return patchProject(id, {});
}

/* ------------------------------------------------------------------ *
 * PHASE 8 — the data model (relationships) & derived datasets
 * ------------------------------------------------------------------ */

/**
 * Phase 8 — persist the project's data model: its relationship edges and
 * the dataset positions of the visual model editor. Null when missing.
 */
export async function updateProjectModel(
  id: string,
  patch: { relationships?: Relationship[]; modelLayout?: Record<string, { x: number; y: number }> },
): Promise<ProjectMeta | null> {
  const next: Partial<ProjectMeta> = {};
  if (patch.relationships !== undefined) next.relationships = patch.relationships.map((r) => ({ ...r }));
  if (patch.modelLayout !== undefined) next.modelLayout = { ...patch.modelLayout };
  return patchProject(id, next);
}

/**
 * Phase 8 — patch one dataset record in place (used to refresh derived
 * grids and to rename datasets). Null when the dataset is missing.
 */
export async function updateDatasetRecord(
  id: string,
  patch: Partial<Pick<DatasetRecord, "name" | "columns" | "rows" | "profile" | "rowCount" | "sizeBytes" | "intelligence" | "revision">>,
): Promise<DatasetRecord | null> {
  try {
    const dataset = await store.getDataset(id);
    if (dataset === null) return null;
    const updated: DatasetRecord = { ...dataset, ...patch };
    await store.putDataset(updated);
    return updated;
  } catch (error) {
    console.warn(`[atelier] Could not update dataset "${id}":`, error);
    return null;
  }
}

/** Remap a recipe's dataset ids through a copy's id map. */
function remapRecipe(recipe: DerivationRecipe, idMap: Map<string, string>): DerivationRecipe {
  if (recipe.kind === "union") {
    return { kind: "union", datasetIds: recipe.datasetIds.map((id) => idMap.get(id) ?? id) };
  }
  return {
    kind: "join",
    baseDatasetId: idMap.get(recipe.baseDatasetId) ?? recipe.baseDatasetId,
    hops: recipe.hops.map((hop) => ({ ...hop, datasetId: idMap.get(hop.datasetId) ?? hop.datasetId })),
  };
}

/**
 * Attach a dataset to its project: persists the record (its `projectId`
 * selects the project) and appends its id to `datasetIds` — duplicates are
 * avoided. Bumps updatedAt and returns the updated meta, or null when the
 * project is missing or the write fails.
 */
export async function addDatasetToProject(dataset: DatasetRecord): Promise<ProjectMeta | null> {
  try {
    const meta = await store.getProject(dataset.projectId);
    if (meta === null) return null;
    // Dataset first: loadProject tolerates a stored-but-unlisted dataset,
    // so a crash in between cannot break the project.
    await store.putDataset(dataset);
    const datasetIds = meta.datasetIds.includes(dataset.id)
      ? meta.datasetIds
      : [...meta.datasetIds, dataset.id];
    const datasetSummaries = meta.datasetSummaries.some((s) => s.id === dataset.id)
      ? meta.datasetSummaries
      : [...(meta.datasetSummaries ?? []), summarize(dataset)];
    const updated: ProjectMeta = { ...meta, datasetIds, datasetSummaries, updatedAt: Date.now() };
    await store.putProject(updated);
    return updated;
  } catch (error) {
    console.warn(
      `[atelier] Could not add dataset "${dataset.id}" to project "${dataset.projectId}":`,
      error,
    );
    return null;
  }
}

/** One dataset record by id, or null when missing, corrupted or unavailable. */
export async function getDataset(id: string): Promise<DatasetRecord | null> {
  return store.getDataset(id);
}

/**
 * Phase 6 — persist a dataset's analytical preparation: its calculated
 * fields and transformation pipeline (the raw rows are untouched; the
 * pipeline is recomputed from them on load). Null when the dataset is
 * missing or the write fails.
 */
export async function updateDatasetPreparation(
  id: string,
  patch: { calculatedFields?: CalculatedField[]; transforms?: TransformStep[] },
): Promise<DatasetRecord | null> {
  try {
    const dataset = await store.getDataset(id);
    if (dataset === null) return null;
    const updated: DatasetRecord = { ...dataset };
    if (patch.calculatedFields !== undefined) updated.calculatedFields = patch.calculatedFields;
    if (patch.transforms !== undefined) updated.transforms = patch.transforms;
    await store.putDataset(updated);
    return updated;
  } catch (error) {
    console.warn(`[atelier] Could not save the preparation of dataset "${id}":`, error);
    return null;
  }
}

/**
 * Remove a dataset: deletes the record, drops its id from the project's
 * `datasetIds` and bumps updatedAt. Returns the updated meta, or null when
 * the dataset (or its project) is missing.
 */
export async function deleteDataset(id: string): Promise<ProjectMeta | null> {
  try {
    const dataset = await store.getDataset(id);
    if (dataset === null) return null;
    await store.deleteDataset(id);
    const meta = await store.getProject(dataset.projectId);
    if (meta === null) return null;
    const datasetIds = meta.datasetIds.filter((datasetId) => datasetId !== id);
    const datasetSummaries = (meta.datasetSummaries ?? []).filter((s) => s.id !== id);
    const updated: ProjectMeta = { ...meta, datasetIds, datasetSummaries, updatedAt: Date.now() };
    await store.putProject(updated);
    return updated;
  } catch (error) {
    console.warn(`[atelier] Could not delete dataset "${id}":`, error);
    return null;
  }
}
