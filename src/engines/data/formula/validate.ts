/**
 * ATELIER — FORMULA VALIDATOR
 *
 * Static analysis of a formula against a dataset's column list. The
 * editor shows these findings as the user types; "Save field" is gated
 * on an empty error list. Warnings never block.
 *
 *   errors   — unknown columns / functions, bad arity, operands that can
 *              never work, bare columns in aggregate context.
 *   warnings — aggregates hidden inside scalar positions, type mixes that
 *              will simply produce null rows, collisions with existing
 *              calculated fields.
 */

import type { AstNode, FormulaError, FormulaType } from "./types";
import type { ColumnIndex } from "./evaluate";
import { parseFormula } from "./parser";
import { lookupFunction } from "./functions";
import { buildColumnIndex } from "./evaluate";
export interface ValidationContext {
  /** the dataset's columns (base + calculated) available for reference */
  columns: { name: string; type: string }[];
  /** where this formula will run */
  context: "row" | "aggregate";
  /** names of existing calculated fields (for reuse / collision checks) */
  calculatedFieldNames?: string[];
  /** the field's own name when editing (excluded from collisions) */
  selfName?: string | null;
}

export interface ValidationResult {
  /** the parsed AST (null when syntax failed) */
  ast: AstNode | null;
  /** syntax + semantic errors, positioned */
  errors: FormulaError[];
  /** non-blocking findings, positioned when they can be */
  warnings: FormulaError[];
  /** the inferred result type of the whole expression */
  type: FormulaType;
}

/** Column index shared by validation and later evaluation. */
export function contextIndex(ctx: ValidationContext): ColumnIndex {
  return buildColumnIndex(ctx.columns);
}

/** Parse + analyse a formula against a dataset context. */
export function validateFormula(source: string, ctx: ValidationContext): ValidationResult {
  const parsed = parseFormula(source);
  const errors: FormulaError[] = parsed.errors.map((e) => ({
    kind: "syntax",
    message: e.message,
    start: e.start,
    end: e.end,
  }));
  const warnings: FormulaError[] = [];

  if (parsed.ast === null) {
    if (source.trim() === "") {
      errors.push({ kind: "syntax", message: "The formula is empty.", start: 0, end: 1 });
    }
    return { ast: null, errors, warnings, type: "unknown" };
  }

  const index = contextIndex(ctx);
  const seenColumns = new Set<string>();

  /* ---- walk: columns, functions, arity, types, context rules ---- */

  const visit = (node: AstNode, insideAggregate: boolean): FormulaType => {
    switch (node.kind) {
      case "literal": {
        if (typeof node.value === "number") return "number";
        if (typeof node.value === "string") return "text";
        if (typeof node.value === "boolean") return "boolean";
        return "unknown";
      }

      case "column": {
        const key = node.name.toLowerCase();
        if (!index.byName.has(key)) {
          errors.push({
            kind: "unknown-column",
            message: `"${node.name}" is not a column of this dataset.`,
            start: node.start,
            end: node.end,
          });
          return "unknown";
        }
        const displayName = index.displayNames.get(key) ?? node.name;
        seenColumns.add(displayName);
        if (ctx.context === "aggregate" && !insideAggregate) {
          errors.push({
            kind: "aggregate-mix",
            message: `"${node.name}" must sit inside an aggregate function (SUM, AVG…) — this formula folds a whole table.`,
            start: node.start,
            end: node.end,
          });
        }
        // a numeric-looking column reads as number; text/date columns as text
        const declared = ctx.columns.find(
          (c) => c.name.toLowerCase() === key,
        );
        if (declared?.type === "number") return "number";
        if (declared?.type === "boolean") return "boolean";
        return "text";
      }

      case "call": {
        const fn = lookupFunction(node.name);
        if (fn === null) {
          errors.push({
            kind: "unknown-function",
            message: `Unknown function "${node.name}".`,
            start: node.start,
            end: node.start + node.name.length,
          });
          node.args.forEach((arg) => visit(arg, insideAggregate));
          return "unknown";
        }
        const argCount = node.args.length;
        if (argCount < fn.minArgs || argCount > fn.maxArgs) {
          errors.push({
            kind: "arity",
            message: `${fn.signature} — "${node.name}" takes ${fn.minArgs === fn.maxArgs ? String(fn.minArgs) : `${fn.minArgs}–${fn.maxArgs === Infinity ? "more" : fn.maxArgs}`} argument${fn.maxArgs === fn.minArgs && fn.minArgs === 1 ? "" : "s"} (found ${argCount}).`,
            start: node.start,
            end: node.start + node.name.length,
          });
        }
        // aggregate function inside a scalar slot or vice versa
        if (fn.scope === "aggregate" && ctx.context === "row") {
          errors.push({
            kind: "type",
            message: `${fn.signature} folds a whole table — it cannot run per row. Use it in a measure formula, or wrap the column directly.`,
            start: node.start,
            end: node.start + node.name.length,
          });
        }
        if (fn.scope === "aggregate" && insideAggregate) {
          errors.push({
            kind: "type",
            message: `${fn.name}(…) cannot nest inside another aggregate.`,
            start: node.start,
            end: node.start + node.name.length,
          });
        }
        const argTypes = node.args.map((arg) => visit(arg, fn.scope === "aggregate" || insideAggregate));
        // argument type spot-checks for the strict scalar math
        if (fn.scope !== "aggregate" && fn.argType !== "any") {
          argTypes.forEach((t, i) => {
            if (t !== "unknown" && t !== fn.argType) {
              warnings.push({
                kind: "type",
                message: `Argument ${i + 1} of ${fn.name} should be a ${fn.argType} — the ${t} value will read as null.`,
                start: node.args[i]?.start ?? node.start,
                end: node.args[i]?.end ?? node.end,
              });
            }
          });
        }
        return fn.returns;
      }

      case "unary": {
        const t = visit(node.operand, insideAggregate);
        if (t !== "number" && t !== "unknown") {
          errors.push({
            kind: "type",
            message: `"${node.op}" needs a number.`,
            start: node.start,
            end: node.start + 1,
          });
        }
        return "number";
      }

      case "not": {
        const t = visit(node.operand, insideAggregate);
        if (t !== "boolean" && t !== "unknown") {
          errors.push({
            kind: "type",
            message: `NOT needs true/false.`,
            start: node.start,
            end: node.start + 3,
          });
        }
        return "boolean";
      }

      case "logical": {
        const lt = visit(node.left, insideAggregate);
        const rt = visit(node.right, insideAggregate);
        if ((lt !== "boolean" && lt !== "unknown") || (rt !== "boolean" && rt !== "unknown")) {
          errors.push({
            kind: "type",
            message: `${node.op.toUpperCase()} needs true/false on both sides.`,
            start: node.start,
            end: node.end,
          });
        }
        return "boolean";
      }

      case "binary": {
        const lt = visit(node.left, insideAggregate);
        const rt = visit(node.right, insideAggregate);
        switch (node.op) {
          case "+":
          case "-":
          case "*":
          case "/":
          case "%":
          case "^": {
            if (lt !== "number" && lt !== "unknown") {
              warnings.push({
                kind: "type",
                message: `The left side of "${node.op}" is ${labelOf(lt)} — it will read as null.`,
                start: node.left.start,
                end: node.left.end,
              });
            }
            if (rt !== "number" && rt !== "unknown") {
              warnings.push({
                kind: "type",
                message: `The right side of "${node.op}" is ${labelOf(rt)} — it will read as null.`,
                start: node.right.start,
                end: node.right.end,
              });
            }
            return "number";
          }
          case "=":
          case "!=":
            return "boolean";
          default: {
            if (lt !== "number" && lt !== "unknown") {
              errors.push({
                kind: "type",
                message: `"${node.op}" compares numbers.`,
                start: node.left.start,
                end: node.left.end,
              });
            }
            if (rt !== "number" && rt !== "unknown") {
              errors.push({
                kind: "type",
                message: `"${node.op}" compares numbers.`,
                start: node.right.start,
                end: node.right.end,
              });
            }
            return "boolean";
          }
        }
      }
    }
  };

  const type = visit(parsed.ast, false);

  /* ---- reuse & collision findings ---- */

  for (const name of seenColumns) {
    const calculated = (ctx.calculatedFieldNames ?? []).map((n) => n.toLowerCase());
    if (calculated.includes(name.toLowerCase()) && ctx.selfName && name.toLowerCase() !== ctx.selfName.toLowerCase()) {
      warnings.push({
        kind: "unknown-column",
        message: `"${name}" is itself a calculated field — it resolves at its own formula's pace (no cycles are possible).`,
        start: null,
        end: null,
      });
    }
  }

  return { ast: parsed.ast, errors, warnings, type };
}

function labelOf(t: FormulaType): string {
  switch (t) {
    case "text":
      return "text";
    case "boolean":
      return "true/false";
    case "number":
      return "a number";
    default:
      return "mixed";
  }
}

/** Column names referenced by an aggregate formula (for dependency lists). */
export function referencedColumns(ast: AstNode | null): string[] {
  if (ast === null) return [];
  const names: string[] = [];
  const visit = (node: AstNode) => {
    if (node.kind === "column") names.push(node.name);
    else if (node.kind === "call") node.args.forEach(visit);
    else if (node.kind === "unary" || node.kind === "not") visit(node.operand);
    else if (node.kind === "logical" || node.kind === "binary") {
      visit(node.left);
      visit(node.right);
    }
  };
  visit(ast);
  return [...new Set(names)];
}
