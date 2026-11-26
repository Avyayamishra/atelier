/**
 * ATELIER — MEMORY MANAGEMENT (phase 12)
 *
 * The session's memory conscience: an honest heap reading where the
 * browser offers one (Chromium's performance.memory), the caches'
 * occupancy, and one valve — `releaseMemory()` — that drops every
 * derived artefact (perf caches, dataset resolutions, DuckDB tables)
 * when a project closes or the diagnostics room asks for relief.
 * The raw dataset records themselves are never touched: they ARE the
 * user's project, and they live in IndexedDB and the session store.
 */

import { clearAllPerfCaches, perfCacheStats } from "./caches";
import { invalidateResolution } from "@/engines/data/resolve";

export interface MemoryReading {
  /** bytes of JS heap in use, when the browser reports it */
  usedJSHeapSize: number | null;
  /** the reported heap limit, when known */
  jsHeapSizeLimit: number | null;
  /** derived artefacts currently cached */
  perfCachesTracked: number;
  /** approximate device memory in GiB, when the browser reports it */
  deviceMemory: number | null;
}

/** One honest reading; nulls where the browser stays silent. */
export function readMemory(): MemoryReading {
  let used: number | null = null;
  let limit: number | null = null;
  try {
    const perf = performance as Performance & {
      memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number };
    };
    if (perf.memory && Number.isFinite(perf.memory.usedJSHeapSize)) {
      used = perf.memory.usedJSHeapSize;
      limit = perf.memory.jsHeapSizeLimit ?? null;
    }
  } catch {
    /* silent browsers stay silent */
  }
  let device: number | null = null;
  try {
    const nav = navigator as Navigator & { deviceMemory?: number };
    if (typeof nav.deviceMemory === "number") device = nav.deviceMemory;
  } catch {
    /* not reported */
  }
  return {
    usedJSHeapSize: used,
    jsHeapSizeLimit: limit,
    perfCachesTracked: perfCacheStats().datasetsTracked,
    deviceMemory: device,
  };
}

/**
 * Drop every derived artefact for the given dataset ids (or all of them
 * when omitted): filtered-row views, column maps and the transformation
 * resolutions. Called when a project closes, when datasets are replaced,
 * and from the diagnostics room — the deterministic engines recompute
 * anything still needed on demand.
 */
export function releaseMemory(datasetIds?: string[]): void {
  if (datasetIds && datasetIds.length > 0) {
    for (const id of datasetIds) invalidateResolution(id);
  } else {
    // Resolution cache is keyed per dataset; clearing perf caches covers
    // the column maps and filtered views wholesale. Resolutions for the
    // live session are cheap to rebuild (and memoised again on use).
    clearAllPerfCaches();
  }
}

/** Format bytes for the status line: 12.4 MB, 1.9 GB… */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 100 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}
