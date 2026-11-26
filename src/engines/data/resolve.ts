/**
 * ATELIER — DATASET RESOLUTION
 *
 * Phase 6's view of "the data as the analysis sees it": the raw imported
 * rows folded through the dataset's transformation pipeline, then
 * widened with every row-level calculated field, then re-profiled and
 * re-studied. Bindings, panels and pickers all read this view; the raw
 * record (rows, profile, intelligence) is what persists — the pipeline
 * is recomputed deterministically from it every time it changes.
 *
 * Resolution is memoised per dataset on a fingerprint of the pipeline +
 * field list, so a board of a dozen charts resolves one dataset once.
 */

import type { DatasetRecord } from "@/lib/projects/types";
import type { CalculatedField, CellValue, DataColumn, DatasetProfile, IntelligenceReport } from "./types";
import { buildIntelligence } from "./intelligence";
import { profileDataset } from "./infer";
import { applyTransforms } from "./transform";
import { runRowFormula } from "./formula";

/* ------------------------------------------------------------------ *
 * Cache
 * ------------------------------------------------------------------ */

interface CacheEntry {
  fingerprint: string;
  resolved: DatasetRecord;
}

const cache = new Map<string, CacheEntry>();
const CACHE_CAP = 24;

function fingerprintOf(ds: DatasetRecord): string {
  const fields = (ds.calculatedFields ?? []).map((f) => `${f.id}:${f.name}:${f.formula}:${f.context}`);
  const steps = (ds.transforms ?? []).map((s) => JSON.stringify(s));
  return [
    ds.id,
    ds.rows.length,
    ds.columns.length,
    // Phase 8 — derived datasets are recomputed from their parents; the
    // revision bumps each time, invalidating the cached resolution.
    ds.revision ?? 0,
    ...fields,
    ...steps,
  ].join("|");
}

/* ------------------------------------------------------------------ *
 * Resolution
 * ------------------------------------------------------------------ */

/** A row-level calculated field appended to the working state. */
function appendCalculatedColumn(
  state: { columns: DataColumn[]; rows: CellValue[][] },
  field: CalculatedField,
): void {
  // resolve formula dependencies of other calculated columns? fields are
  // independent row-level expressions over the current column set.
  const { values } = runRowFormula(field.formula, state.columns, state.rows);
  const column: DataColumn = { name: field.name, type: field.type };
  if (field.presentation) column.presentation = field.presentation;
  const at = state.columns.length;
  state.columns.push(column);
  for (let r = 0; r < state.rows.length; r += 1) {
    const row = state.rows[r];
    // rows must grow to the new width
    while (row.length < at) row.push(null);
    row[at] = values[r] ?? null;
  }
}

/**
 * The effective dataset: raw → transform pipeline → row-level calculated
 * fields → fresh profile + intelligence. Aggregate calculated fields do
 * not add a column — they become selectable measures for bindings (the
 * compute engine evaluates their formula per window).
 */
export function resolveDataset(ds: DatasetRecord): DatasetRecord {
  const fingerprint = fingerprintOf(ds);
  const cached = cache.get(ds.id);
  if (cached && cached.fingerprint === fingerprint) return cached.resolved;

  const hasPipeline = (ds.transforms ?? []).length > 0;
  const rowFields = (ds.calculatedFields ?? []).filter((f) => f.context === "row");

  if (!hasPipeline && rowFields.length === 0) {
    // fast path: the dataset IS its effective self
    if (cached) cache.delete(ds.id);
    const resolved: DatasetRecord = { ...ds };
    cache.set(ds.id, { fingerprint, resolved });
    trimCache();
    return resolved;
  }

  // 1 — the transformation pipeline over the raw grid
  const pipeline = applyTransforms(ds.columns, ds.rows, ds.transforms ?? []);
  let { columns, rows } = pipeline.state;

  // 2 — row-level calculated fields append as virtual columns
  for (const field of rowFields) {
    const state = { columns, rows };
    appendCalculatedColumn(state, field);
    columns = state.columns;
    rows = state.rows;
  }

  // 3 — fresh profile + intelligence over the prepared grid
  let profile: DatasetProfile;
  let intelligence: IntelligenceReport;
  try {
    profile = profileDataset(columns, rows);
    intelligence = buildIntelligence(profile, columns, rows);
  } catch {
    profile = ds.profile;
    intelligence = ds.intelligence ?? buildIntelligence(ds.profile, ds.columns, ds.rows);
  }

  const resolved: DatasetRecord = {
    ...ds,
    columns,
    rows,
    profile,
    intelligence,
    rowCount: rows.length,
  };
  cache.set(ds.id, { fingerprint, resolved });
  trimCache();
  return resolved;
}

function trimCache(): void {
  while (cache.size > CACHE_CAP) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

/** Forget a dataset's cached resolution (after a raw mutation). */
export function invalidateResolution(datasetId: string): void {
  cache.delete(datasetId);
}

/* ------------------------------------------------------------------ *
 * Field bookkeeping helpers (used by the stores)
 * ------------------------------------------------------------------ */

/** True when `name` is already a column OR a calculated field. */
export function nameConflicts(ds: DatasetRecord, name: string): boolean {
  const key = name.trim().toLowerCase();
  if (key === "") return true;
  if (ds.columns.some((c) => c.name.toLowerCase() === key)) return true;
  return (ds.calculatedFields ?? []).some((f) => f.name.toLowerCase() === key);
}

/** The columns the field pickers offer — effective columns plus aggregate calculated fields. */
export function effectiveColumns(ds: DatasetRecord): DataColumn[] {
  const resolved = resolveDataset(ds);
  return resolved.columns;
}
