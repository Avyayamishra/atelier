/**
 * ATELIER — PERFORMANCE CACHES (phase 12)
 *
 * The query optimisation layer for the deterministic viz engine. Every
 * bound element on a page folds the SAME dataset through the SAME page
 * filters; without this layer a board of twelve charts scans the full
 * grid twelve times per keystroke. The caches here exploit that shape:
 *
 *   - columnMap(dataset)      → WeakMap, keyed by the record reference
 *   - filterRows(ds, filters) → WeakMap<dataset, WeakMap<filters[], rows>>
 *                                (the page-filter array is reference-stable
 *                                across nodes, so one pass serves all)
 *
 * WeakMaps are deliberate: entries die with the objects that keyed them,
 * so a filter change or an unloaded project releases memory without any
 * manual bookkeeping. A WeakRef registry lets `clearAllCaches()` drop
 * the live entries deterministically when memory pressure is requested
 * (project close, diagnostics) — everything else is left to the GC.
 *
 * Correctness contract: every cache key is a REFERENCE whose mutation
 * would produce a new object (datasets are treated as immutable records;
 * resolution already returns a fresh record when data changes).
 */

import type { CellValue } from "@/engines/data/types";
import type { DatasetRecord } from "@/lib/projects/types";
import type { RowFilter } from "@/engines/viz/filters";

export interface ColumnRef {
  name: string;
  index: number;
  type: string;
  presentation?: string;
  currencySymbol?: string;
}

/* ------------------------------------------------------------------ *
 * the WeakRef registry — deterministic clearing of weak caches
 * ------------------------------------------------------------------ */

const registry = new Set<WeakRef<DatasetRecord>>();

function track(ds: DatasetRecord): void {
  if (registry.size > 64) pruneRegistry();
  registry.add(new WeakRef(ds));
}

function pruneRegistry(): void {
  for (const ref of registry) {
    if (ref.deref() === undefined) registry.delete(ref);
  }
}

/* ------------------------------------------------------------------ *
 * columnMap cache — WeakMap by record reference
 * ------------------------------------------------------------------ */

const columnMapCache = new WeakMap<DatasetRecord, Map<string, ColumnRef>>();

export function cachedColumnMap(ds: DatasetRecord): Map<string, ColumnRef> {
  const cached = columnMapCache.get(ds);
  if (cached) return cached;
  const map = new Map<string, ColumnRef>();
  ds.columns.forEach((col, index) => {
    if (map.has(col.name)) return;
    const profile = ds.profile.columns[index];
    map.set(col.name, {
      name: col.name,
      index,
      type: col.type,
      presentation: profile?.presentation ?? col.presentation,
      currencySymbol: profile?.currencySymbol ?? col.currencySymbol,
    });
  });
  columnMapCache.set(ds, map);
  track(ds);
  return map;
}

/* ------------------------------------------------------------------ *
 * filterRows cache — one filter pass shared by every element
 * ------------------------------------------------------------------ */

const filterRowsCache = new WeakMap<DatasetRecord, WeakMap<RowFilter[], CellValue[][]>>();

export function cachedFilterRows(
  ds: DatasetRecord,
  filters: RowFilter[],
  compute: () => CellValue[][],
): CellValue[][] {
  if (filters.length === 0) return ds.rows;
  let perDataset = filterRowsCache.get(ds);
  if (!perDataset) {
    perDataset = new WeakMap<RowFilter[], CellValue[][]>();
    filterRowsCache.set(ds, perDataset);
    track(ds);
  }
  const cached = perDataset.get(filters);
  if (cached) return cached;
  const rows = compute();
  perDataset.set(filters, rows);
  return rows;
}

/* ------------------------------------------------------------------ *
 * Bookkeeping
 * ------------------------------------------------------------------ */

/** Forget every cached column map / filtered-row view (memory relief). */
export function clearAllPerfCaches(): void {
  for (const ref of registry) {
    const ds = ref.deref();
    if (ds === undefined) {
      registry.delete(ref);
      continue;
    }
    columnMapCache.delete(ds);
    filterRowsCache.delete(ds);
    registry.delete(ref);
  }
}

/** Live cache occupancy for the status line / diagnostics. */
export function perfCacheStats(): { datasetsTracked: number } {
  pruneRegistry();
  return { datasetsTracked: registry.size };
}
