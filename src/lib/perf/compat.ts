/**
 * ATELIER — BROWSER COMPATIBILITY PROBE (phase 12)
 *
 * One honest snapshot of what THIS browser can do, taken once at
 * startup and shared by the status line, the diagnostics suite and the
 * code paths that need a graceful downgrade:
 *
 *   - Web Workers      → heavy calculations off the main thread
 *   - IndexedDB        → local project persistence
 *   - OffscreenCanvas  → rasterised export without the DOM
 *   - ResizeObserver   → chart frames that resize themselves
 *   - crypto.randomUUID, TextDecoder, structuredClone, FileReader
 *
 * A false capability never crashes the app: every consumer carries a
 * main-thread fallback, and `compatSummary()` renders the honest list
 * (with the degraded capabilities named) for the diagnostics room.
 */

export interface CompatReport {
  workers: boolean;
  indexedDB: boolean;
  offscreenCanvas: boolean;
  resizeObserver: boolean;
  randomUUID: boolean;
  textDecoder: boolean;
  structuredClone: boolean;
  fileReader: boolean;
  /** WebGL canvas rendering for the chart library */
  webgl: boolean;
  /** when the browser reports heap usage (Chromium family) */
  jsHeap: boolean;
  /** human label: "Full", "Degraded (workers off)"… */
  tier: "full" | "degraded";
}

let cached: CompatReport | null = null;

function canCreateWorker(): boolean {
  if (typeof Worker === "undefined") return false;
  try {
    // A throwaway worker is the only honest test; it is terminated at once.
    const probe = new Worker(
      "data:text/javascript;charset=utf-8,self.onmessage=()=>{}",
    );
    probe.terminate();
    return true;
  } catch {
    return false;
  }
}

export function compatReport(): CompatReport {
  if (cached) return cached;
  const has = (name: string) => {
    try {
      return typeof (globalThis as unknown as Record<string, unknown>)[name] !== "undefined";
    } catch {
      return false;
    }
  };
  let webgl = false;
  try {
    const canvas = document.createElement("canvas");
    webgl = Boolean(canvas.getContext("webgl"));
  } catch {
    webgl = false;
  }
  const report: CompatReport = {
    workers: canCreateWorker(),
    indexedDB: has("indexedDB"),
    offscreenCanvas: typeof OffscreenCanvas !== "undefined",
    resizeObserver: typeof ResizeObserver !== "undefined",
    randomUUID:
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function",
    textDecoder: typeof TextDecoder !== "undefined",
    structuredClone: typeof structuredClone === "function",
    fileReader: typeof FileReader !== "undefined",
    webgl,
    jsHeap:
      typeof performance !== "undefined" &&
      "memory" in performance &&
      typeof (performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory ===
        "object",
    tier: "full",
  };
  report.tier =
    !report.workers || !report.indexedDB || !report.resizeObserver ? "degraded" : "full";
  cached = report;
  return report;
}

/** The capabilities this session is running WITHOUT, named plainly. */
export function compatDeficits(): string[] {
  const r = compatReport();
  const out: string[] = [];
  if (!r.workers) out.push("Web Workers (calculations stay on the main thread)");
  if (!r.indexedDB) out.push("IndexedDB (projects cannot be saved on this device)");
  if (!r.resizeObserver) out.push("ResizeObserver (charts resize on remount)");
  if (!r.randomUUID) out.push("crypto.randomUUID (fallback ids in use)");
  if (!r.structuredClone) out.push("structuredClone (JSON transfer in use)");
  return out;
}
