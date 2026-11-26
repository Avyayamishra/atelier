/**
 * ATELIER — PROJECT PORT LAYER (phase 11)
 *
 * Taking a project out of the browser — and bringing it back. A project
 * file is a single self-contained JSON document carrying everything the
 * project is: the design (dashboard pages, canvas, theme), the data model
 * (relationships, layout), and — for full project files — the datasets
 * themselves, rows included. A configuration file carries the design alone,
 * so a layout can be lifted onto fresh data.
 *
 * Everything happens on the device: the file is written to the user's
 * downloads and read back from a file they explicitly selected. Atelier
 * never uploads or fetches project files behind the user's back — the
 * browser cannot browse a disk uninvited, and this layer never pretends
 * otherwise.
 */

import { migrateDashboardDoc, type CanvasDoc, type CanvasNode, type DashboardDoc } from "@/engines/editor/types";
import type { DatasetRecord, ProjectMeta } from "./types";
import * as store from "./store";
import { loadProject, updateProjectDashboard } from "./manager";

/* ------------------------------------------------------------------ *
 * The portable document
 * ------------------------------------------------------------------ */

export const PORT_FORMAT_PROJECT = "atelier-project" as const;
export const PORT_FORMAT_CONFIG = "atelier-config" as const;
export const PORT_VERSION = 1;

/** The design half of a project — shared by both file kinds. */
export interface PortedDesign {
  name: string;
  createdAt: number;
  canvas: CanvasDoc;
  dashboard?: DashboardDoc | null;
  relationships?: ProjectMeta["relationships"];
  modelLayout?: ProjectMeta["modelLayout"];
  /** the datasets the design was authored against (names + shapes) */
  datasetSummaries: ProjectMeta["datasetSummaries"];
}

/** A project file (with data) or a configuration file (design only). */
export interface ProjectBundle {
  format: typeof PORT_FORMAT_PROJECT | typeof PORT_FORMAT_CONFIG;
  version: number;
  exportedAt: number;
  project: PortedDesign;
  /** full dataset records, rows included — project files only */
  datasets?: DatasetRecord[];
}

/* ------------------------------------------------------------------ *
 * Small shared helpers
 * ------------------------------------------------------------------ */

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** A filename polite to every filesystem the file might land on. */
export function portFileName(name: string, kind: "project" | "config"): string {
  const cleaned = name
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "")
    .replace(/\s+/g, "-")
    .slice(0, 60);
  const base = cleaned.length > 0 ? cleaned : "atelier-project";
  return kind === "project" ? `${base}.atelier.json` : `${base}.atelier.config.json`;
}

/* ------------------------------------------------------------------ *
 * Export — bundling a live project into a portable document
 * ------------------------------------------------------------------ */

/**
 * Bundle a project into a portable document. `withData` selects the file
 * kind: a full project file (datasets, rows included) or a configuration
 * file (design only — lift a layout onto fresh data). Null when the
 * project is missing.
 */
export async function buildProjectBundle(
  projectId: string,
  withData: boolean,
): Promise<ProjectBundle | null> {
  const loaded = await loadProject(projectId);
  if (loaded === null) return null;
  const { meta, datasets } = loaded;

  const design: PortedDesign = {
    name: meta.name,
    createdAt: meta.createdAt,
    canvas: { ...meta.canvas },
    dashboard: meta.dashboard ? migrateDashboardDoc(meta.dashboard) : null,
    relationships: meta.relationships ?? [],
    modelLayout: meta.modelLayout ? { ...meta.modelLayout } : undefined,
    datasetSummaries: meta.datasetSummaries ?? [],
  };

  const bundle: ProjectBundle = {
    format: withData ? PORT_FORMAT_PROJECT : PORT_FORMAT_CONFIG,
    version: PORT_VERSION,
    exportedAt: Date.now(),
    project: design,
  };
  if (withData) {
    bundle.datasets = datasets.map((ds) => ({
      ...ds,
      rows: ds.rows.map((row) => row.slice()),
    }));
  }
  return bundle;
}

/** Download a full project file (design + datasets, rows included). */
export async function exportProjectFile(projectId: string): Promise<boolean> {
  const bundle = await buildProjectBundle(projectId, true);
  if (bundle === null) return false;
  const payload = JSON.stringify(bundle, null, 2);
  downloadBlob(new Blob([payload], { type: "application/json" }), portFileName(bundle.project.name, "project"));
  return true;
}

/** Download a configuration file — the design alone, no row data. */
export async function exportConfigFile(projectId: string): Promise<boolean> {
  const bundle = await buildProjectBundle(projectId, false);
  if (bundle === null) return false;
  const payload = JSON.stringify(bundle, null, 2);
  downloadBlob(new Blob([payload], { type: "application/json" }), portFileName(bundle.project.name, "config"));
  return true;
}

/* ------------------------------------------------------------------ *
 * Parsing — a file the user selected, read and checked before use
 * ------------------------------------------------------------------ */

function isPortedDesign(value: unknown): value is PortedDesign {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.name === "string" &&
    typeof v.createdAt === "number" &&
    typeof v.canvas === "object" &&
    v.canvas !== null &&
    Array.isArray(v.datasetSummaries)
  );
}

function isProjectBundle(value: unknown): value is ProjectBundle {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  if (v.format !== PORT_FORMAT_PROJECT && v.format !== PORT_FORMAT_CONFIG) return false;
  if (typeof v.version !== "number" || typeof v.exportedAt !== "number") return false;
  if (!isPortedDesign(v.project)) return false;
  if (v.format === PORT_FORMAT_PROJECT && !Array.isArray(v.datasets)) return false;
  return true;
}

export class PortFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PortFileError";
  }
}

/**
 * Read a file the user explicitly selected and parse it as a project
 * bundle. Throws a `PortFileError` with a human sentence when the file
 * is not one of ours — never a raw JSON crash.
 */
export async function parseProjectFile(file: File): Promise<ProjectBundle> {
  let raw: unknown;
  try {
    raw = JSON.parse(await file.text());
  } catch {
    throw new PortFileError("That file is not valid JSON — it cannot be an Atelier project.");
  }
  if (!isProjectBundle(raw)) {
    throw new PortFileError("That file is not an Atelier project or configuration file.");
  }
  // A configuration file may not pretend to carry data.
  if (raw.format === PORT_FORMAT_CONFIG && raw.datasets !== undefined) {
    raw.datasets = undefined;
  }
  return raw;
}

/* ------------------------------------------------------------------ *
 * Import — a full project file becomes a new, independent project
 * ------------------------------------------------------------------ */

/** Remap dataset ids through a copy's id map — recipes reference parents. */
function remapRecipe(recipe: DatasetRecord["derivation"], idMap: Map<string, string>) {
  if (!recipe) return undefined;
  if (recipe.kind === "union") {
    return { kind: "union" as const, datasetIds: recipe.datasetIds.map((id) => idMap.get(id) ?? id) };
  }
  return {
    kind: "join" as const,
    baseDatasetId: idMap.get(recipe.baseDatasetId) ?? recipe.baseDatasetId,
    hops: recipe.hops.map((hop) => ({ ...hop, datasetId: idMap.get(hop.datasetId) ?? hop.datasetId })),
  };
}

/** Rewrite every dataset reference inside a dashboard document. */
function remapDashboard(doc: DashboardDoc | null | undefined, idMap: Map<string, string>): DashboardDoc | null {
  if (!doc) return doc ?? null;
  const mapped = migrateDashboardDoc(doc);
  return {
    ...mapped,
    sourceDatasetId: idMap.get(doc.sourceDatasetId) ?? doc.sourceDatasetId,
    pages: mapped.pages.map((page) => ({
      ...page,
      nodes: page.nodes.map((node): CanvasNode => {
        const binding = node.binding as Record<string, unknown> | null | undefined;
        if (!binding || typeof binding !== "object" || typeof binding.datasetId !== "string") {
          return node;
        }
        return {
          ...node,
          binding: { ...binding, datasetId: idMap.get(binding.datasetId) ?? binding.datasetId },
        } as CanvasNode;
      }),
    })),
  };
}

/**
 * Import a full project file as a brand-new project: fresh ids everywhere,
 * datasets persisted first (a crash leaves orphans, never a broken
 * project), the design remapped onto the new ids. Rejects when persistence
 * fails — the only unrecoverable case.
 */
export async function importProjectFile(bundle: ProjectBundle): Promise<ProjectMeta> {
  if (bundle.format !== PORT_FORMAT_PROJECT || !bundle.datasets) {
    throw new PortFileError("This file carries no data — import it as a configuration instead.");
  }
  const projectId = store.newId();
  const now = Date.now();
  const idMap = new Map<string, string>();
  for (const ds of bundle.datasets) {
    idMap.set(ds.id, store.newId());
  }

  const datasets: DatasetRecord[] = bundle.datasets.map((ds) => ({
    ...ds,
    id: idMap.get(ds.id)!,
    projectId,
    rows: ds.rows.map((row) => row.slice()),
    derivation: remapRecipe(ds.derivation, idMap),
  }));

  const relationships = (bundle.project.relationships ?? []).map((rel) => ({
    ...rel,
    id: store.newId(),
    leftDatasetId: idMap.get(rel.leftDatasetId) ?? rel.leftDatasetId,
    rightDatasetId: idMap.get(rel.rightDatasetId) ?? rel.rightDatasetId,
  }));
  const modelLayout: ProjectMeta["modelLayout"] = {};
  for (const [id, pos] of Object.entries(bundle.project.modelLayout ?? {})) {
    modelLayout[idMap.get(id) ?? id] = { ...pos };
  }

  const meta: ProjectMeta = {
    id: projectId,
    name: bundle.project.name.trim() || "Imported project",
    createdAt: bundle.project.createdAt,
    updatedAt: now,
    datasetIds: datasets.map((ds) => ds.id),
    datasetSummaries: datasets.map((ds) => ({
      id: ds.id,
      name: ds.name,
      kind: ds.kind,
      rowCount: ds.rowCount,
      sizeBytes: ds.sizeBytes,
    })),
    canvas: { ...bundle.project.canvas },
    dashboard: remapDashboard(bundle.project.dashboard, idMap) ?? undefined,
    relationships,
    modelLayout,
  };

  try {
    for (const ds of datasets) {
      await store.putDataset(ds);
    }
    await store.putProject(meta);
    return meta;
  } catch (error) {
    console.warn("[atelier] Could not import project file:", error);
    throw error;
  }
}

/**
 * Import a configuration file onto an EXISTING project — the design
 * (dashboard pages, canvas, theme) is lifted onto this project's data.
 * Bindings are remapped by dataset name where the ids do not line up;
 * a binding that finds no namesake is left as-authored (the element
 * falls back to its stored snapshot until re-bound by hand). Returns
 * the updated meta, or null when the target project is missing.
 */
export async function applyConfigToProject(
  bundle: ProjectBundle,
  projectId: string,
): Promise<ProjectMeta | null> {
  if (bundle.format !== PORT_FORMAT_CONFIG) {
    throw new PortFileError("That file carries data — import it as a new project instead.");
  }
  const loaded = await loadProject(projectId);
  if (loaded === null) return null;
  const { meta, datasets } = loaded;

  // Remap by name: the design's dataset names → this project's dataset ids.
  const byName = new Map<string, string>();
  for (const summary of bundle.project.datasetSummaries) {
    const match = datasets.find((ds) => ds.name === summary.name);
    if (match) byName.set(summary.id, match.id);
  }
  const targetIds = new Set(datasets.map((ds) => ds.id));
  const remap = (id: string): string => {
    if (targetIds.has(id)) return id; // same id — nothing to do
    return byName.get(id) ?? id; // namesake — re-bind; else leave as-authored
  };

  if (!bundle.project.dashboard) {
    throw new PortFileError("That configuration file carries no board to apply.");
  }
  const doc = remapDashboard(bundle.project.dashboard, new Map());
  const dashboard: DashboardDoc | null = doc
    ? {
        ...doc,
        sourceDatasetId: remap(doc.sourceDatasetId),
        pages: doc.pages.map((page) => ({
          ...page,
          nodes: page.nodes.map((node): CanvasNode => {
            const binding = node.binding as Record<string, unknown> | null | undefined;
            if (!binding || typeof binding !== "object" || typeof binding.datasetId !== "string") {
              return node;
            }
            return { ...node, binding: { ...binding, datasetId: remap(binding.datasetId) } } as CanvasNode;
          }),
        })),
      }
    : null;

  return updateProjectDashboard(
    projectId,
    dashboard!,
    { ...bundle.project.canvas },
  );
}
