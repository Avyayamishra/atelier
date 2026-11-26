/**
 * ATELIER — AGGREGATE FOLDS
 *
 * Phase 6's single implementation of every aggregation over a list of
 * finite numbers: SUM, AVG, COUNT, COUNT DISTINCT, MIN, MAX, MEDIAN,
 * standard deviation, variance and percentiles. Transforms, the live
 * compute engine, the JS engine and the KPI calculator all fold through
 * here — one definition of every statistic, everywhere.
 */

import type { AggregateOp, CellValue } from "./types";

/** Finite numbers extracted from raw cells (everything else is dropped). */
export function numericValues(cells: CellValue[]): number[] {
  const out: number[] = [];
  for (const cell of cells) {
    if (typeof cell === "number" && Number.isFinite(cell)) out.push(cell);
  }
  return out;
}

/** Distinct non-null values of cells, keyed by type-tagged text. */
export function distinctCount(cells: CellValue[]): number {
  const seen = new Set<string>();
  for (const cell of cells) {
    if (cell === null || cell === undefined || cell === "") continue;
    seen.add(
      typeof cell === "number" ? `n:${cell}` : typeof cell === "boolean" ? `b:${cell}` : `s:${cell}`,
    );
  }
  return seen.size;
}

/** Linear-interpolated quantile of ascending-sorted numbers (p in [0,1]). */
export function quantileOf(sortedAsc: number[], p: number): number | null {
  if (sortedAsc.length === 0) return null;
  const position = p * (sortedAsc.length - 1);
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sortedAsc[lower];
  const weight = position - lower;
  return sortedAsc[lower] * (1 - weight) + sortedAsc[upper] * weight;
}

/** Sample (n−1) and population (n) variance share one pass. */
export function varianceOf(values: number[], sample: boolean): number | null {
  const n = values.length;
  if (n === 0 || (sample && n < 2)) return null;
  const mean = values.reduce((acc, x) => acc + x, 0) / n;
  const squared = values.reduce((acc, x) => acc + (x - mean) * (x - mean), 0);
  return squared / (sample ? n - 1 : n);
}

/**
 * Fold raw cells under an aggregation op. `percentileP` is 0–100 for
 * op "percentile" (50 by default). Returns null when nothing folds.
 */
export function foldCells(
  cells: CellValue[],
  op: AggregateOp,
  percentileP = 50,
): number | null {
  if (op === "count") {
    return cells.filter((c) => c !== null && c !== undefined && c !== "").length;
  }
  if (op === "count-distinct") {
    return distinctCount(cells);
  }
  const values = numericValues(cells);
  return foldNumbers(values, op, percentileP);
}

/** Fold already-clean finite numbers under an aggregation op. */
export function foldNumbers(
  values: number[],
  op: AggregateOp,
  percentileP = 50,
): number | null {
  switch (op) {
    case "count":
      return values.length;
    case "sum":
      return values.length > 0 ? values.reduce((acc, x) => acc + x, 0) : 0;
    case "avg":
      return values.length > 0 ? values.reduce((acc, x) => acc + x, 0) / values.length : null;
    case "min":
      return values.length > 0 ? Math.min(...values) : null;
    case "max":
      return values.length > 0 ? Math.max(...values) : null;
    case "median":
      return quantileOf([...values].sort((a, b) => a - b), 0.5);
    case "percentile":
      return quantileOf([...values].sort((a, b) => a - b), Math.max(0, Math.min(100, percentileP)) / 100);
    case "stddev":
    case "variance": {
      const variance = varianceOf(values, true);
      if (variance === null) return null;
      return op === "variance" ? variance : Math.sqrt(variance);
    }
    default:
      return null;
  }
}

/** Short human label of an aggregation for captions and formulae. */
export function aggregateLabel(op: AggregateOp, percentileP?: number): string {
  switch (op) {
    case "sum":
      return "Sum";
    case "avg":
      return "Average";
    case "count":
      return "Count";
    case "count-distinct":
      return "Distinct count";
    case "min":
      return "Minimum";
    case "max":
      return "Maximum";
    case "median":
      return "Median";
    case "stddev":
      return "Std deviation";
    case "variance":
      return "Variance";
    case "percentile":
      return `P${Math.round(percentileP ?? 50)}`;
  }
}
