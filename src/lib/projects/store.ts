/**
 * ATELIER — LOCAL PERSISTENCE STORE (IndexedDB)
 *
 * Low-level IndexedDB wrapper for the project management layer. Owns exactly
 * one database ("atelier-db") with three object stores:
 *   - "projects" (keyPath "id") with an "updatedAt" index
 *   - "datasets" (keyPath "id") with a "projectId" index
 *   - "backups" (keyPath "id") with a "projectId" index (phase 11)
 *
 * Everything runs in the browser on the user's device — no network, no
 * server, no UI dependencies. Every function is SSR-safe: when IndexedDB is
 * unavailable (server-side rendering / prerender), reads resolve to safe
 * empty results (or null) and writes resolve as no-ops, so importing this
 * module can never crash a prerender pass.
 *
 * Robustness: records that fail a basic shape check are treated as missing
 * instead of being handed to callers, and read failures degrade to empty
 * results rather than throwing into the UI.
 */

import type { DatasetRecord, ProjectMeta } from "./types";
import type { BackupRecord } from "./backup";

/** Database name — the single app-local database. */
const DB_NAME = "atelier-db";

/** Schema version — bump only when stores/indexes change. */
const DB_VERSION = 2;

const PROJECTS_STORE = "projects";
const DATASETS_STORE = "datasets";
const BACKUPS_STORE = "backups";

/** Cached open-database promise (singleton). Reset on failure/close to allow retries. */
let dbPromise: Promise<IDBDatabase> | null = null;

/** True when running in a browser context where IndexedDB exists. */
function isBrowserStorageAvailable(): boolean {
  return typeof indexedDB !== "undefined";
}

/** Basic shape check so corrupted records are treated as missing, never thrown. */
function isProjectMeta(value: unknown): value is ProjectMeta {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    typeof v.name === "string" &&
    typeof v.createdAt === "number" &&
    typeof v.updatedAt === "number" &&
    Array.isArray(v.datasetIds) &&
    typeof v.canvas === "object" &&
    v.canvas !== null
  );
}

/** Basic shape check so corrupted records are treated as missing, never thrown. */
function isDatasetRecord(value: unknown): value is DatasetRecord {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    typeof v.projectId === "string" &&
    typeof v.name === "string" &&
    typeof v.sourceName === "string" &&
    (v.kind === "csv" || v.kind === "xlsx" || v.kind === "derived") &&
    typeof v.sizeBytes === "number" &&
    typeof v.rowCount === "number" &&
    Array.isArray(v.columns) &&
    typeof v.profile === "object" &&
    v.profile !== null &&
    Array.isArray(v.rows)
  );
}

/** Generate a unique id: crypto.randomUUID with a time+random fallback. */
export function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "id-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

/**
 * Open (and lazily create/upgrade) the database, caching the connection as a
 * promise singleton. Handles `onupgradeneeded` (store/index creation),
 * `onblocked` and `onerror` by rejecting gracefully. A failed open resets
 * the cache so the next call can retry, and an unexpected connection close
 * (`onclose`, e.g. the database was deleted by the user) also resets it.
 */
function openDb(): Promise<IDBDatabase> {
  if (dbPromise === null) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
          const projects = db.createObjectStore(PROJECTS_STORE, { keyPath: "id" });
          projects.createIndex("updatedAt", "updatedAt", { unique: false });
        }
        if (!db.objectStoreNames.contains(DATASETS_STORE)) {
          const datasets = db.createObjectStore(DATASETS_STORE, { keyPath: "id" });
          datasets.createIndex("projectId", "projectId", { unique: false });
        }
        // Phase 11 — the local backup register. Created alongside existing
        // databases by the upgrade pass; existing rows keep loading untouched.
        if (!db.objectStoreNames.contains(BACKUPS_STORE)) {
          const backups = db.createObjectStore(BACKUPS_STORE, { keyPath: "id" });
          backups.createIndex("projectId", "projectId", { unique: false });
        }
      };
      request.onblocked = () => {
        reject(
          new Error(`IndexedDB "${DB_NAME}" upgrade blocked by another tab/connection.`),
        );
      };
      request.onerror = () => {
        reject(request.error ?? new Error(`Failed to open IndexedDB "${DB_NAME}".`));
      };
      request.onsuccess = () => {
        const db = request.result;
        const opened = dbPromise;
        db.onclose = () => {
          // Reset only if this connection is still the cached one.
          if (dbPromise === opened && opened !== null) {
            dbPromise = null;
          }
        };
        resolve(db);
      };
    });
    // A failed open must not poison the cache forever — allow a retry.
    dbPromise.catch(() => {
      dbPromise = null;
    });
  }
  return dbPromise;
}

/**
 * Run `fn` inside a single-store transaction and resolve with the request's
 * result (MDN-style promise wrapper). The transaction resolves when it
 * completes; request/transaction errors (and synchronous errors thrown by
 * `fn` itself) reject. When `fn` returns no request, the promise resolves
 * with undefined once the transaction commits.
 */
async function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let request: IDBRequest<T> | void = undefined;
    tx.oncomplete = () => {
      if (request) {
        resolve(request.result);
      } else {
        resolve(undefined as T);
      }
    };
    tx.onerror = () =>
      reject(tx.error ?? new Error(`IndexedDB transaction on "${storeName}" failed.`));
    tx.onabort = () =>
      reject(tx.error ?? new Error(`IndexedDB transaction on "${storeName}" was aborted.`));
    try {
      request = fn(store);
    } catch (error) {
      reject(error);
    }
  });
}

/** Persist (insert or replace) a project record. No-op without IndexedDB. */
export async function putProject(project: ProjectMeta): Promise<void> {
  if (!isBrowserStorageAvailable()) return;
  await withStore<void>(PROJECTS_STORE, "readwrite", (store) => {
    store.put(project);
  });
}

/** All project records. Empty array when IndexedDB is unavailable or fails. */
export async function getAllProjects(): Promise<ProjectMeta[]> {
  if (!isBrowserStorageAvailable()) return [];
  try {
    const records = await withStore<ProjectMeta[]>(PROJECTS_STORE, "readonly", (store) =>
      store.getAll(),
    );
    return records.filter(isProjectMeta);
  } catch (error) {
    console.warn("[atelier] Could not list projects from IndexedDB:", error);
    return [];
  }
}

/** One project record, or null when missing, corrupted or unavailable. */
export async function getProject(id: string): Promise<ProjectMeta | null> {
  if (!isBrowserStorageAvailable()) return null;
  try {
    const record = await withStore<ProjectMeta | undefined>(PROJECTS_STORE, "readonly", (store) =>
      store.get(id),
    );
    if (record === undefined || !isProjectMeta(record)) {
      if (record !== undefined) {
        console.warn(`[atelier] Corrupted project record "${id}" — treating as missing.`);
      }
      return null;
    }
    return record;
  } catch (error) {
    console.warn(`[atelier] Could not read project "${id}" from IndexedDB:`, error);
    return null;
  }
}

/** Delete one project record. Its datasets are untouched (see deleteDatasetsByProject). */
export async function deleteProject(id: string): Promise<void> {
  if (!isBrowserStorageAvailable()) return;
  await withStore<void>(PROJECTS_STORE, "readwrite", (store) => {
    store.delete(id);
  });
}

/** Persist (insert or replace) a full dataset record including rows. */
export async function putDataset(dataset: DatasetRecord): Promise<void> {
  if (!isBrowserStorageAvailable()) return;
  await withStore<void>(DATASETS_STORE, "readwrite", (store) => {
    store.put(dataset);
  });
}

/** One dataset record, or null when missing, corrupted or unavailable. */
export async function getDataset(id: string): Promise<DatasetRecord | null> {
  if (!isBrowserStorageAvailable()) return null;
  try {
    const record = await withStore<DatasetRecord | undefined>(DATASETS_STORE, "readonly", (store) =>
      store.get(id),
    );
    if (record === undefined || !isDatasetRecord(record)) {
      if (record !== undefined) {
        console.warn(`[atelier] Corrupted dataset record "${id}" — treating as missing.`);
      }
      return null;
    }
    return record;
  } catch (error) {
    console.warn(`[atelier] Could not read dataset "${id}" from IndexedDB:`, error);
    return null;
  }
}

/** All dataset records owned by a project, via the "projectId" index. */
export async function getDatasetsByProject(projectId: string): Promise<DatasetRecord[]> {
  if (!isBrowserStorageAvailable()) return [];
  try {
    const records = await withStore<DatasetRecord[]>(DATASETS_STORE, "readonly", (store) =>
      store.index("projectId").getAll(projectId),
    );
    return records.filter(isDatasetRecord);
  } catch (error) {
    console.warn(`[atelier] Could not list datasets for project "${projectId}":`, error);
    return [];
  }
}

/** Delete one dataset record. */
export async function deleteDataset(id: string): Promise<void> {
  if (!isBrowserStorageAvailable()) return;
  await withStore<void>(DATASETS_STORE, "readwrite", (store) => {
    store.delete(id);
  });
}

/** Delete every dataset owned by a project, in one transaction via the index. */
export async function deleteDatasetsByProject(projectId: string): Promise<void> {
  if (!isBrowserStorageAvailable()) return;
  await withStore<void>(DATASETS_STORE, "readwrite", (store) => {
    const keysRequest = store.index("projectId").getAllKeys(projectId);
    keysRequest.onsuccess = () => {
      for (const key of keysRequest.result) {
        store.delete(key);
      }
    };
  });
}

/* ------------------------------------------------------------------ *
 * Phase 11 — the local backup register
 * ------------------------------------------------------------------ */

/** Basic shape check so corrupted records are treated as missing, never thrown. */
function isBackupRecord(value: unknown): value is BackupRecord {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    typeof v.projectId === "string" &&
    typeof v.createdAt === "number" &&
    (v.reason === "manual" || v.reason === "pre-regeneration" || v.reason === "auto") &&
    typeof v.label === "string" &&
    typeof v.bundle === "object" &&
    v.bundle !== null
  );
}

/** Persist (insert or replace) a backup record. No-op without IndexedDB. */
export async function putBackup(record: BackupRecord): Promise<void> {
  if (!isBrowserStorageAvailable()) return;
  await withStore<void>(BACKUPS_STORE, "readwrite", (store) => {
    store.put(record);
  });
}

/** All backup records owned by a project, oldest first. Empty on failure. */
export async function getBackupsByProject(projectId: string): Promise<BackupRecord[]> {
  if (!isBrowserStorageAvailable()) return [];
  try {
    const records = await withStore<BackupRecord[]>(BACKUPS_STORE, "readonly", (store) =>
      store.index("projectId").getAll(projectId),
    );
    return records.filter(isBackupRecord).sort((a, b) => a.createdAt - b.createdAt);
  } catch (error) {
    console.warn(`[atelier] Could not list backups for project "${projectId}":`, error);
    return [];
  }
}

/** One backup record, or null when missing, corrupted or unavailable. */
export async function getBackup(id: string): Promise<BackupRecord | null> {
  if (!isBrowserStorageAvailable()) return null;
  try {
    const record = await withStore<BackupRecord | undefined>(BACKUPS_STORE, "readonly", (store) =>
      store.get(id),
    );
    if (record === undefined || !isBackupRecord(record)) return null;
    return record;
  } catch (error) {
    console.warn(`[atelier] Could not read backup "${id}":`, error);
    return null;
  }
}

/** Delete one backup record. */
export async function deleteBackup(id: string): Promise<void> {
  if (!isBrowserStorageAvailable()) return;
  await withStore<void>(BACKUPS_STORE, "readwrite", (store) => {
    store.delete(id);
  });
}
