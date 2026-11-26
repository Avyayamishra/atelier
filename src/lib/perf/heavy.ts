/**
 * ATELIER — HEAVY CALCULATIONS OFFLOADER (phase 12)
 *
 * The polite bridge to the analysis worker. When this browser offers
 * Web Workers, key detection / intelligence studies / profiling run on
 * a background thread and the interface stays responsive while a
 * 100k-row archive is scanned. When it does not — or when the worker
 * errors, times out or is torn down — every call degrades to the
 * synchronous engine on the main thread, yielding the identical
 * deterministic result. Callers never branch; they ask for the answer.
 */

import { buildIntelligence } from "@/engines/data/intelligence";
import { profileDataset, type ColumnInference } from "@/engines/data/infer";
import {
  detectRelationshipCandidates,
  type GridLike,
} from "@/engines/data/relationships";
import type {
  CellValue,
  DataColumn,
  DatasetProfile,
  IntelligenceReport,
  RelationshipCandidate,
} from "@/engines/data/types";
import { compatReport } from "./compat";

/* ------------------------------------------------------------------ *
 * Worker lifecycle
 * ------------------------------------------------------------------ */

let worker: Worker | null = null;
let workerBroken = false;
let nextCallId = 1;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
const statusListeners = new Set<() => void>();

/** Notify the status line that the offloader's state moved. */
function announceStatus(): void {
  for (const fn of statusListeners) {
    try {
      fn();
    } catch {
      /* a broken listener must never break the offloader */
    }
  }
}

/** Subscribe to heavy-status changes; returns the unsubscribe function. */
export function subscribeHeavyStatus(fn: () => void): () => void {
  statusListeners.add(fn);
  return () => {
    statusListeners.delete(fn);
  };
}

/** How the UI knows the offloader is alive (for the status line). */
export function heavyStatus(): "off-thread" | "main-thread" {
  return worker !== null && !workerBroken ? "off-thread" : "main-thread";
}

/** The compiled analysis worker — same source, bundled by bun (build:worker). */
const WORKER_URL = "/workers/analysis-worker.js";

function ensureWorker(): Worker | null {
  if (workerBroken) return null;
  if (worker) return worker;
  if (!compatReport().workers) return null;
  try {
    const w = new Worker(WORKER_URL, { type: "module" });
    w.addEventListener("message", (event: MessageEvent) => {
      const data = event.data as { id: number; ok: boolean; value?: unknown; error?: string };
      const entry = pending.get(data.id);
      if (!entry) return;
      pending.delete(data.id);
      if (data.ok) entry.resolve(data.value);
      else entry.reject(new Error(data.error ?? "The worker calculation failed."));
    });
    w.addEventListener("error", () => {
      // The worker died — every in-flight call falls back, and future
      // calls skip it (broken until an explicit teardown retry).
      workerBroken = true;
      failPending();
      w.terminate();
      if (worker === w) worker = null;
      announceStatus();
    });
    worker = w;
    announceStatus();
    return w;
  } catch {
    workerBroken = true;
    return null;
  }
}

function failPending(): void {
  for (const entry of pending.values()) {
    entry.reject(new Error("The analysis worker is unavailable."));
  }
  pending.clear();
}

/** Ask the worker; resolves null when this answer must come from the main thread. */
function askWorker<T>(message: Record<string, unknown>, timeoutMs = 45_000): Promise<T | null> {
  const w = ensureWorker();
  if (!w) return Promise.resolve(null);
  return new Promise<T | null>((resolve) => {
    const id = nextCallId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve(null); // timeout → the caller falls back synchronously
    }, timeoutMs);
    pending.set(id, {
      resolve: (value) => {
        clearTimeout(timer);
        resolve(value as T);
      },
      reject: () => {
        clearTimeout(timer);
        resolve(null); // an error inside the worker → fallback as well
      },
    });
    try {
      w.postMessage({ id, ...message });
    } catch {
      clearTimeout(timer);
      pending.delete(id);
      resolve(null);
    }
  });
}

/** Tear the worker down (project close / diagnostics) — safe when absent. */
export function teardownHeavyWorker(): void {
  failPending();
  worker?.terminate();
  worker = null;
  workerBroken = false;
  announceStatus();
}

/* ------------------------------------------------------------------ *
 * The public surface — each call tries the worker, then the main thread
 * ------------------------------------------------------------------ */

/** Primary/foreign-key detection across the whole archive. */
export async function heavyDetectRelationships(
  grids: GridLike[],
): Promise<RelationshipCandidate[]> {
  const fromWorker = await askWorker<RelationshipCandidate[]>({
    kind: "detect-relationships",
    grids,
  });
  if (fromWorker) return fromWorker;
  return detectRelationshipCandidates(grids);
}

/** The deterministic intelligence study of one dataset. */
export async function heavyIntelligence(
  profile: DatasetProfile,
  columns: DataColumn[],
  rows: CellValue[][],
): Promise<IntelligenceReport> {
  const fromWorker = await askWorker<IntelligenceReport>({
    kind: "intelligence",
    profile,
    columns,
    rows,
  });
  if (fromWorker) return fromWorker;
  return buildIntelligence(profile, columns, rows);
}

/** Full-column profiling (the heavy-statistics path). */
export async function heavyProfile(
  columns: DataColumn[],
  rows: CellValue[][],
  hints?: Map<string, ColumnInference>,
): Promise<DatasetProfile> {
  const fromWorker = await askWorker<DatasetProfile>({ kind: "profile", columns, rows, hints });
  if (fromWorker) return fromWorker;
  return profileDataset(columns, rows, hints);
}
