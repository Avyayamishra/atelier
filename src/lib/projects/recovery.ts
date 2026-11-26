/**
 * ATELIER — THE RECOVERY JOURNAL (phase 12)
 *
 * Autosave's crash net. The design session already persists with a short
 * debounce — but a crash, a killed tab or a lost connection can land in
 * that gap. The journal keeps ONE snapshot per project (the newest
 * unsaved document), written on a slower cadence than the save itself
 * and mirrored synchronously to localStorage as the beforeunload escape
 * hatch, so whatever the user last arranged survives the worst ten
 * seconds of their day.
 *
 * Two homes, one contract:
 *   - IndexedDB  ("atelier-recovery" → "snapshots", keyPath "projectId")
 *   - localStorage ("atelier-recovery:{projectId}") — tiny, synchronous,
 *     survives even a hard unload; cleared on the same terms.
 *
 * Every function is SSR-safe and never throws into the caller.
 */

import type { CanvasDoc, DashboardDoc } from "@/engines/editor/types";

const DB_NAME = "atelier-recovery";
const DB_VERSION = 1;
const STORE = "snapshots";
const LS_PREFIX = "atelier-recovery:";

/** What a snapshot holds — the document and its paper, nothing else. */
export interface RecoverySnapshot {
  projectId: string;
  doc: DashboardDoc;
  canvas: CanvasDoc;
  /** when the snapshot was written */
  savedAt: number;
}

function hasIndexedDB(): boolean {
  return typeof indexedDB !== "undefined";
}

function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== "undefined";
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ *
 * IndexedDB (the durable journal)
 * ------------------------------------------------------------------ */

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise === null) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: "projectId" });
        }
      };
      request.onerror = () => {
        reject(request.error ?? new Error(`Could not open "${DB_NAME}".`));
      };
      request.onsuccess = () => resolve(request.result);
    });
    dbPromise.catch(() => {
      dbPromise = null;
    });
  }
  return dbPromise;
}

async function withStore(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest | void,
): Promise<void> {
  if (!hasIndexedDB()) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    let request: IDBRequest | void = undefined;
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error ?? new Error(`Recovery journal transaction failed.`));
    tx.onabort = () =>
      reject(tx.error ?? new Error(`Recovery journal transaction aborted.`));
    try {
      request = fn(store);
    } catch (error) {
      reject(error);
    }
    void request;
  });
}

/* ------------------------------------------------------------------ *
 * localStorage (the beforeunload mirror)
 * ------------------------------------------------------------------ */

function lsKey(projectId: string): string {
  return LS_PREFIX + projectId;
}

function writeMirror(snapshot: RecoverySnapshot): void {
  if (!hasLocalStorage()) return;
  try {
    localStorage.setItem(lsKey(snapshot.projectId), JSON.stringify(snapshot));
  } catch {
    /* quota or privacy mode — the IndexedDB journal still stands */
  }
}

function readMirror(projectId: string): RecoverySnapshot | null {
  if (!hasLocalStorage()) return null;
  try {
    const raw = localStorage.getItem(lsKey(projectId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RecoverySnapshot;
    if (
      typeof parsed?.projectId === "string" &&
      typeof parsed?.savedAt === "number" &&
      parsed?.doc &&
      typeof parsed?.doc === "object" &&
      parsed?.canvas &&
      typeof parsed?.canvas === "object"
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function clearMirror(projectId: string): void {
  if (!hasLocalStorage()) return;
  try {
    localStorage.removeItem(lsKey(projectId));
  } catch {
    /* nothing to do */
  }
}

/* ------------------------------------------------------------------ *
 * The journal's public face
 * ------------------------------------------------------------------ */

/** Write the newest unsaved document (both homes, best effort). */
export async function writeRecoverySnapshot(snapshot: RecoverySnapshot): Promise<void> {
  writeMirror(snapshot);
  if (!hasIndexedDB()) return;
  try {
    await withStore("readwrite", (store) => {
      store.put(snapshot);
    });
  } catch (error) {
    console.warn("[atelier] Could not write the recovery journal:", error);
  }
}

/**
 * The newest snapshot for a project, from whichever home holds it —
 * IndexedDB when both do and localStorage is older.
 */
export async function readRecoverySnapshot(projectId: string): Promise<RecoverySnapshot | null> {
  let durable: RecoverySnapshot | null = null;
  if (hasIndexedDB()) {
    try {
      const db = await openDb();
      durable = await new Promise<RecoverySnapshot | null>((resolve) => {
        const tx = db.transaction(STORE, "readonly");
        const request = tx.objectStore(STORE).get(projectId);
        request.onsuccess = () => {
          const value = request.result as RecoverySnapshot | undefined;
          resolve(
            value && typeof value.savedAt === "number" && value.doc && value.canvas
              ? value
              : null,
          );
        };
        request.onerror = () => resolve(null);
      });
    } catch {
      durable = null;
    }
  }
  const mirror = readMirror(projectId);
  if (durable && mirror) return durable.savedAt >= mirror.savedAt ? durable : mirror;
  return durable ?? mirror;
}

/** Forget a project's journal — called once the save itself has landed. */
export async function clearRecoverySnapshot(projectId: string): Promise<void> {
  clearMirror(projectId);
  if (!hasIndexedDB()) return;
  try {
    await withStore("readwrite", (store) => {
      store.delete(projectId);
    });
  } catch {
    /* the next save's clear will retry */
  }
}
