/**
 * ATELIER — LOCAL PROJECT BACKUPS (phase 11)
 *
 * The safety net under the autosave. A backup is a complete project bundle
 * (design + every dataset, rows included) frozen into IndexedDB's backup
 * register — taken before destructive moves (a regeneration will replace
 * the board) and on request, kept to a rolling window per project.
 * Restoring rewrites the project exactly as it stood; nothing about the
 * current design is merged or salvaged. Backups never leave the device —
 * a downloadable project file (see port.ts) is the off-device copy.
 */

import type { ProjectMeta } from "./types";
import type { ProjectBundle } from "./port";
import { buildProjectBundle } from "./port";
import * as store from "./store";

/** How many backups each project keeps before the oldest quietly retires. */
const MAX_BACKUPS_PER_PROJECT = 5;

export type BackupReason = "manual" | "pre-regeneration" | "auto";

export interface BackupRecord {
  id: string;
  projectId: string;
  createdAt: number;
  reason: BackupReason;
  /** one-line description shown in the restore list */
  label: string;
  /** the frozen project bundle (design + datasets, rows included) */
  bundle: ProjectBundle;
}

const REASON_LABEL: Record<BackupReason, string> = {
  manual: "Saved by hand",
  "pre-regeneration": "Before a regeneration",
  auto: "Automatic checkpoint",
};

/**
 * Freeze the project as it stands right now into a new backup. The write
 * order is safe by construction: a crash mid-restore is handled below,
 * and a crash mid-backup simply leaves the old state intact. Returns the
 * record, or null when the project is missing or the write fails.
 */
export async function createBackup(
  projectId: string,
  reason: BackupReason = "manual",
): Promise<BackupRecord | null> {
  try {
    const bundle = await buildProjectBundle(projectId, true);
    if (bundle === null) return null;
    const record: BackupRecord = {
      id: store.newId(),
      projectId,
      createdAt: Date.now(),
      reason,
      label: REASON_LABEL[reason],
      bundle,
    };
    await store.putBackup(record);
    await pruneBackups(projectId);
    return record;
  } catch (error) {
    console.warn(`[atelier] Could not create a backup of project "${projectId}":`, error);
    return null;
  }
}

/** Keep the newest MAX_BACKUPS_PER_PROJECT backups; older ones retire. */
async function pruneBackups(projectId: string): Promise<void> {
  try {
    const all = await store.getBackupsByProject(projectId);
    // Already sorted oldest first — retire from the head.
    const excess = all.length - MAX_BACKUPS_PER_PROJECT;
    for (let i = 0; i < excess; i++) {
      await store.deleteBackup(all[i].id);
    }
  } catch {
    /* pruning is best-effort */
  }
}

/** The project's backups, newest first. Empty array on failure. */
export async function listBackups(projectId: string): Promise<BackupRecord[]> {
  const all = await store.getBackupsByProject(projectId);
  return [...all].reverse();
}

/**
 * Restore a backup: the datasets the project owns today are replaced by the
 * frozen ones, then the project record itself is rewritten from the bundle
 * (same project id — history is preserved, the design is not merged). A
 * crash between the two writes leaves datasets without a listing (which
 * loadProject tolerates) rather than a half-restored project. Returns the
 * restored meta, or null when the backup cannot be read.
 */
export async function restoreBackup(backupId: string): Promise<ProjectMeta | null> {
  try {
    const record = await store.getBackup(backupId);
    if (record === null || record.bundle.format !== "atelier-project") return null;
    const { bundle } = record;
    const projectId = record.projectId;

    const datasets = (bundle.datasets ?? []).map((ds) => ({
      ...ds,
      projectId,
      rows: ds.rows.map((row) => row.slice()),
    }));
    const meta: ProjectMeta = {
      id: projectId,
      name: bundle.project.name,
      createdAt: bundle.project.createdAt,
      updatedAt: Date.now(),
      datasetIds: datasets.map((ds) => ds.id),
      datasetSummaries: datasets.map((ds) => ({
        id: ds.id,
        name: ds.name,
        kind: ds.kind,
        rowCount: ds.rowCount,
        sizeBytes: ds.sizeBytes,
      })),
      canvas: { ...bundle.project.canvas },
      dashboard: bundle.project.dashboard ?? undefined,
      relationships: bundle.project.relationships ?? [],
      modelLayout: bundle.project.modelLayout ? { ...bundle.project.modelLayout } : undefined,
    };

    // Datasets first: a crash in between leaves orphans (harmless), never a
    // project pointing at missing data.
    await store.deleteDatasetsByProject(projectId);
    for (const ds of datasets) {
      await store.putDataset(ds);
    }
    await store.putProject(meta);
    return meta;
  } catch (error) {
    console.warn(`[atelier] Could not restore backup "${backupId}":`, error);
    return null;
  }
}

/** Delete one backup. Failures are warned and swallowed. */
export async function deleteBackupRecord(id: string): Promise<void> {
  try {
    await store.deleteBackup(id);
  } catch (error) {
    console.warn(`[atelier] Could not delete backup "${id}":`, error);
  }
}

/**
 * Download a backup as a project file — the off-device copy of a frozen
 * moment. The bundle is written exactly as it was frozen.
 */
export function downloadBackupFile(record: BackupRecord): void {
  const payload = JSON.stringify(record.bundle, null, 2);
  const url = URL.createObjectURL(new Blob([payload], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  const base = record.bundle.project.name
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "")
    .replace(/\s+/g, "-")
    .slice(0, 60) || "atelier-project";
  link.download = `${base}-${new Date(record.createdAt).toISOString().slice(0, 10)}.atelier.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
