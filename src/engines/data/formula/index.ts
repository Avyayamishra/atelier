/**
 * ATELIER — FORMULA ENGINE · PUBLIC SURFACE
 *
 * Phase 6's calculated-field language. One import site for the UI and
 * the compute engines: parse, validate, evaluate (row or aggregate),
 * and the function catalogue for the editor's suggestion list.
 *
 *   SUM(Profit) / SUM(Sales) * 100        aggregate measure
 *   SUM(Sales) / COUNTD(Order_ID)        per-distinct-value average
 *   [Price] * [Units] * (1 - ZN([Discount]))   calculated column
 *
 * Deterministic, synchronous, on-device. The language layer never
 * touches React, IndexedDB or the network.
 */

export { lex } from "./lexer";
export { parseFormula } from "./parser";
export type { ParseResult } from "./parser";
export { validateFormula, referencedColumns } from "./validate";
export type { ValidationContext, ValidationResult } from "./validate";
export { buildColumnIndex, evaluateAggregate, evaluateRow } from "./evaluate";
export type { ColumnIndex, EvalResult } from "./evaluate";
export { functionCatalogue, lookupFunction, isAggregateFunction, FORMULA_FUNCTIONS } from "./functions";
export type { FormulaFunction } from "./functions";
export type {
  AstNode,
  FormulaError,
  FormulaType,
  FormulaValue,
  FunctionMeta,
  Token,
  TokenType,
} from "./types";

/* ------------------------------------------------------------------ *
 * Convenience: one-call evaluation
 * ------------------------------------------------------------------ */

import type { DataColumn } from "../types";
import { parseFormula } from "./parser";
import { buildColumnIndex, evaluateAggregate, evaluateRow } from "./evaluate";
import type { CellValue } from "../types";

/**
 * Evaluate an aggregate formula over a window of rows (null value, null
 * error strings: callers treat both as "nothing to show").
 */
export function runAggregateFormula(
  source: string,
  columns: DataColumn[],
  rows: CellValue[][],
): number | null {
  const parsed = parseFormula(source);
  if (parsed.ast === null) return null;
  const index = buildColumnIndex(columns);
  const result = evaluateAggregate(parsed.ast, index, rows);
  if (result.error || typeof result.value !== "number") return null;
  return Number.isFinite(result.value) ? result.value : null;
}

/**
 * Evaluate a row-level formula across every row (for calculated
 * columns). Bad rows read as null; the evaluator never throws.
 */
export function runRowFormula(
  source: string,
  columns: DataColumn[],
  rows: CellValue[][],
): { values: (number | string | boolean | null)[]; errorCount: number } {
  const parsed = parseFormula(source);
  if (parsed.ast === null) {
    return { values: rows.map(() => null), errorCount: rows.length };
  }
  const index = buildColumnIndex(columns);
  let errorCount = 0;
  const values = rows.map((row) => {
    const r = evaluateRow(parsed.ast as import("./types").AstNode, index, row);
    if (r.error) errorCount += 1;
    return r.value;
  });
  return { values, errorCount };
}
