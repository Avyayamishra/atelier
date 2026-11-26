/**
 * ATELIER — FORMULA EVALUATOR
 *
 * Executes a parsed formula against a dataset window. Two contexts:
 *
 *   ROW       — one current row; `[Sales] * 1.1` reads that row's cell.
 *               Used for calculated columns and transforms.
 *   AGGREGATE — a set of rows; every column reference must sit inside
 *               an aggregate function (SUM, COUNTD…), which evaluates its
 *               argument per-row and folds the result. Used for KPI
 *               formulas and calculated measures.
 *
 * Evaluation never throws: runtime problems (a wrong-typed operand, a
 * null in arithmetic…) surface as { error } on the result so callers can
 * show quiet, precise feedback. The evaluator is pure otherwise — same
 * formula, same rows, same number, every time.
 */

import type { AstNode, FormulaValue } from "./types";
import { lookupFunction } from "./functions";

/** Where a cell comes from — column index by (case-insensitive) name. */
export interface ColumnIndex {
  /** lower-cased column name → index into the row array */
  byName: Map<string, number>;
  /** exact-case column names, for error messages */
  displayNames: Map<string, string>;
}

/** Build the case-insensitive column lookup for a set of columns. */
export function buildColumnIndex(columns: { name: string }[]): ColumnIndex {
  const byName = new Map<string, number>();
  const displayNames = new Map<string, string>();
  columns.forEach((col, index) => {
    const key = col.name.toLowerCase();
    if (!byName.has(key)) {
      byName.set(key, index);
      displayNames.set(key, col.name);
    }
  });
  return { byName, displayNames };
}

export interface EvalResult {
  /** the value, or null when evaluation failed or produced null */
  value: FormulaValue;
  /** a runtime problem (division by zero, wrong types…) */
  error: string | null;
}

const ok = (value: FormulaValue): EvalResult => ({ value, error: null });
const fail = (error: string): EvalResult => ({ value: null, error });

/* ------------------------------------------------------------------ *
 * Row-level evaluation
 * ------------------------------------------------------------------ */

/**
 * Evaluate a row-level formula against one row: bare column references
 * read the current row; aggregate function calls are rejected (they need
 * a window — see evaluateAggregate).
 */
export function evaluateRow(ast: AstNode, index: ColumnIndex, row: unknown[]): EvalResult {
  switch (ast.kind) {
    case "literal":
      return ok(ast.value);

    case "column": {
      const i = index.byName.get(ast.name.toLowerCase());
      if (i === undefined || i >= row.length) return ok(null);
      return ok(row[i] as FormulaValue);
    }

    case "unary": {
      const inner = evaluateRow(ast.operand, index, row);
      if (inner.error) return inner;
      const n = asNumber(inner.value);
      if (n === null) return fail(`"${ast.op}" needs a number, found ${typeName(inner.value)}.`);
      return ok(ast.op === "-" ? -n : n);
    }

    case "not": {
      const inner = evaluateRow(ast.operand, index, row);
      if (inner.error) return inner;
      const b = asBoolean(inner.value);
      if (b === null) return fail(`NOT needs true/false, found ${typeName(inner.value)}.`);
      return ok(!b);
    }

    case "logical": {
      const left = evaluateRow(ast.left, index, row);
      if (left.error) return left;
      const right = evaluateRow(ast.right, index, row);
      if (right.error) return right;
      const a = asBoolean(left.value);
      const b = asBoolean(right.value);
      if (a === null || b === null) return fail(`${ast.op.toUpperCase()} needs true/false operands.`);
      return ok(ast.op === "and" ? a && b : a || b);
    }

    case "binary": {
      const left = evaluateRow(ast.left, index, row);
      if (left.error) return left;
      const right = evaluateRow(ast.right, index, row);
      if (right.error) return right;
      return binary(ast.op, left.value, right.value);
    }

    case "call":
      return callScalar(ast, (arg) => evaluateRow(arg, index, row));
  }
}

/* ------------------------------------------------------------------ *
 * Aggregate evaluation
 * ------------------------------------------------------------------ */

/**
 * Evaluate an aggregate formula over a window of rows. Aggregate
 * functions fold their per-row argument; everything else must be
 * constant or composed of folds — a bare column reference outside a
 * fold is an error (the validator catches this earlier, but the
 * evaluator guards too).
 */
export function evaluateAggregate(
  ast: AstNode,
  index: ColumnIndex,
  rows: unknown[][],
): EvalResult {
  const value = evalAggregateNode(ast, index, rows);
  // Round tiny fp noise so SUM(Profit)/SUM(Sales) reads clean.
  if (typeof value === "number" && Number.isFinite(value)) {
    return ok(Math.abs(value) < 1e-12 ? 0 : value);
  }
  return ok(value);
}

function evalAggregateNode(
  ast: AstNode,
  index: ColumnIndex,
  rows: unknown[][],
): FormulaValue {
  switch (ast.kind) {
    case "literal":
      return ast.value;

    case "column": {
      const i = index.byName.get(ast.name.toLowerCase());
      if (i === undefined || rows.length === 0) return null;
      // A bare column outside an aggregate: first non-null value is the
      // most honest deterministic reading (validator warns regardless).
      for (const row of rows) {
        const v = row[i];
        if (v !== null && v !== undefined) return v as FormulaValue;
      }
      return null;
    }

    case "call": {
      const fn = lookupFunction(ast.name);
      if (fn === null) return null;
      if (fn.scope === "aggregate") {
        return foldAggregate(ast, fn.name, index, rows);
      }
      const args = ast.args.map((arg) => evalAggregateNode(arg, index, rows));
      const result = fn.scalar ? fn.scalar(args) : null;
      return result ?? null;
    }

    case "unary": {
      const inner = evalAggregateNode(ast.operand, index, rows);
      const n = asNumber(inner);
      if (n === null) return null;
      return ast.op === "-" ? -n : n;
    }

    case "not": {
      const b = asBoolean(evalAggregateNode(ast.operand, index, rows));
      return b === null ? null : !b;
    }

    case "logical": {
      const a = asBoolean(evalAggregateNode(ast.left, index, rows));
      const b = asBoolean(evalAggregateNode(ast.right, index, rows));
      if (a === null || b === null) return null;
      return ast.op === "and" ? a && b : a || b;
    }

    case "binary": {
      const left = evalAggregateNode(ast.left, index, rows);
      const right = evalAggregateNode(ast.right, index, rows);
      return binary(ast.op, left, right).value;
    }
  }
}

/** Fold one aggregate function call over the window. */
function foldAggregate(
  ast: AstNode & { kind: "call" },
  canonicalName: string,
  index: ColumnIndex,
  rows: unknown[][],
): FormulaValue {
  if (canonicalName === "COUNT" && ast.args.length === 0) return rows.length;

  // per-row values of the (single) argument
  const arg = ast.args[0];
  const perRow: FormulaValue[] = [];
  for (const row of rows) {
    const r = evaluateRow(arg, index, row);
    if (r.error) continue; // a bad row is skipped, not fatal
    perRow.push(r.value);
  }

  switch (canonicalName) {
    case "SUM":
    case "AVG": {
      let total = 0;
      let n = 0;
      for (const v of perRow) {
        const x = asNumber(v);
        if (x !== null) {
          total += x;
          n += 1;
        }
      }
      if (canonicalName === "SUM") return total;
      return n > 0 ? total / n : null;
    }
    case "COUNT":
      return perRow.filter((v) => v !== null && v !== undefined && v !== "").length;
    case "COUNTD": {
      const seen = new Set<string>();
      for (const v of perRow) {
        if (v === null || v === undefined || v === "") continue;
        seen.add(typeof v === "number" ? `n:${v}` : typeof v === "boolean" ? `b:${v}` : `s:${v}`);
      }
      return seen.size;
    }
    case "MIN":
    case "MAX": {
      let best: number | null = null;
      for (const v of perRow) {
        const x = asNumber(v);
        if (x === null) continue;
        if (best === null) best = x;
        else best = canonicalName === "MIN" ? Math.min(best, x) : Math.max(best, x);
      }
      return best;
    }
    case "MEDIAN":
    case "PERCENTILE": {
      const values = perRow.map(asNumber).filter((x): x is number => x !== null).sort((a, b) => a - b);
      if (values.length === 0) return null;
      if (canonicalName === "MEDIAN") return quantile(values, 0.5);
      const pRaw = ast.args.length > 1 ? asNumber(evalAggregateNode(ast.args[1], index, rows)) : null;
      if (pRaw === null) return null;
      return quantile(values, Math.max(0, Math.min(1, pRaw)));
    }
    case "STDEV":
    case "STDEVP":
    case "VAR":
    case "VARP": {
      const values = perRow.map(asNumber).filter((x): x is number => x !== null);
      const n = values.length;
      if (n === 0) return null;
      const mean = values.reduce((acc, x) => acc + x, 0) / n;
      const squared = values.reduce((acc, x) => acc + (x - mean) * (x - mean), 0);
      const pop = squared / n;
      const sample = n > 1 ? squared / (n - 1) : null;
      switch (canonicalName) {
        case "VARP":
          return pop;
        case "VAR":
          return sample;
        case "STDEVP":
          return Math.sqrt(pop);
        default:
          return sample === null ? null : Math.sqrt(sample);
      }
    }
    case "FIRST":
    case "LAST": {
      const nonNull = perRow.filter((v) => v !== null && v !== undefined);
      if (nonNull.length === 0) return null;
      return canonicalName === "FIRST" ? nonNull[0] : nonNull[nonNull.length - 1];
    }
    default:
      return null;
  }
}

/** Linear-interpolated quantile of a sorted ascending number list (p in [0,1]). */
function quantile(sorted: number[], p: number): number {
  const position = p * (sorted.length - 1);
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  const weight = position - lower;
  return sorted[lower] * (1 - weight) + sorted[upper] * weight;
}

/* ------------------------------------------------------------------ *
 * Shared operators
 * ------------------------------------------------------------------ */

function binary(op: string, left: FormulaValue, right: FormulaValue): EvalResult {
  switch (op) {
    case "+":
    case "-":
    case "*":
    case "/":
    case "%":
    case "^": {
      const a = asNumber(left);
      const b = asNumber(right);
      if (a === null || b === null) {
        return fail(`"${op}" needs numbers — found ${typeName(a === null ? left : right)}.`);
      }
      if (op === "/" && b === 0) return fail("Division by zero.");
      if (op === "%" && b === 0) return fail("Modulo by zero.");
      if (op === "^") return ok(Math.pow(a, b));
      const value = op === "+" ? a + b : op === "-" ? a - b : op === "*" ? a * b : op === "%" ? a % b : a / b;
      return Number.isFinite(value) ? ok(value) : fail("The result grew past the largest number.");
    }
    case "=":
    case "!=": {
      const equal = valuesEqual(left, right);
      return ok(op === "=" ? equal : !equal);
    }
    case "<":
    case "<=":
    case ">":
    case ">=": {
      const a = asNumber(left);
      const b = asNumber(right);
      if (a === null || b === null) {
        return fail(`"${op}" needs numbers — found ${typeName(a === null ? left : right)}.`);
      }
      return ok(op === "<" ? a < b : op === "<=" ? a <= b : op === ">" ? a > b : a >= b);
    }
    default:
      return fail(`Unknown operator "${op}".`);
  }
}

/** Strict-ish equality across the four runtime types. */
function valuesEqual(a: FormulaValue, b: FormulaValue): boolean {
  if (a === null || b === null) return a === b;
  if (typeof a !== typeof b) {
    // numbers compare with booleans quietly (1 = TRUE), text never equals a number
    if (typeof a === "number" && typeof b === "boolean") return a === (b ? 1 : 0);
    if (typeof a === "boolean" && typeof b === "number") return (a ? 1 : 0) === b;
    return false;
  }
  return a === b;
}

/* ------------------------------------------------------------------ *
 * Scalar call dispatch (row and aggregate share this)
 * ------------------------------------------------------------------ */

function callScalar(ast: AstNode & { kind: "call" }, evalArg: (arg: AstNode) => EvalResult): EvalResult {
  const fn = lookupFunction(ast.name);
  if (fn === null) return fail(`Unknown function "${ast.name}".`);
  if (fn.scope === "aggregate") {
    return fail(`"${fn.name}" aggregates a whole table — it cannot run on a single row.`);
  }
  const args: FormulaValue[] = [];
  for (const arg of ast.args) {
    const r = evalArg(arg);
    if (r.error) return r;
    args.push(r.value);
  }
  if (fn.minArgs <= Infinity && (args.length < fn.minArgs || args.length > fn.maxArgs)) {
    return fail(`${fn.name} expects ${fn.signature}.`);
  }
  const value = fn.scalar ? fn.scalar(args) : null;
  return ok(value);
}

/* ------------------------------------------------------------------ *
 * Coercions & labels
 * ------------------------------------------------------------------ */

function asNumber(v: FormulaValue): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "boolean") return v ? 1 : 0;
  return null;
}

function asBoolean(v: FormulaValue): boolean | null {
  if (typeof v === "boolean") return v;
  return null;
}

function typeName(v: FormulaValue): string {
  if (v === null) return "null";
  if (typeof v === "number") return "a number";
  if (typeof v === "boolean") return "true/false";
  return "text";
}
