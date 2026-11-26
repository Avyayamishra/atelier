/**
 * ATELIER — FORMULA FUNCTION REGISTRY
 *
 * The catalogue of the formula language: every function a formula may
 * call, with its arity, scope, types, category and a human signature.
 * The registry drives three consumers:
 *
 *   1. the editor's suggestion list (name, signature, description),
 *   2. the validator (unknown names, arity, aggregate context rules),
 *   3. the evaluator (implementation lookup).
 *
 * Aggregate functions (SUM, AVG, COUNTD…) consume a per-row expression
 * and fold it over the current window of rows; everything else is a
 * plain scalar function over its evaluated arguments.
 */

import type { FormulaValue, FunctionMeta } from "./types";

/* ------------------------------------------------------------------ *
 * Scalar helpers shared by implementations
 * ------------------------------------------------------------------ */

const toNumber = (v: FormulaValue): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  return null;
};

const toText = (v: FormulaValue): string | null => {
  if (v === null) return null;
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  return v ? "true" : "false";
};

/** A date parsed from an ISO-ish string, or null. */
function toDate(v: FormulaValue): Date | null {
  const text = toText(v);
  if (text === null) return null;
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(text.trim());
  if (match === null) return null;
  const d = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3] ?? 1),
  );
  return Number.isNaN(d.getTime()) ? null : d;
}

/** nth 0-based element of a delimiter split, "" when absent. */
function splitPart(text: string, delimiter: string, index: number): string {
  if (delimiter === "") return "";
  const parts = text.split(delimiter);
  return parts[index] ?? "";
}

/* ------------------------------------------------------------------ *
 * The catalogue (metadata + implementation together)
 * ------------------------------------------------------------------ */

export interface FormulaFunction extends FunctionMeta {
  /**
   * Scalar implementation: receives already-evaluated arguments.
   * Aggregate functions are NOT implemented here — the evaluator folds
   * them over rows itself.
   */
  scalar?: (args: FormulaValue[]) => FormulaValue;
}

function def(fn: FormulaFunction): FormulaFunction {
  return fn;
}

export const FORMULA_FUNCTIONS: Record<string, FormulaFunction> = {
  /* ---- aggregates (folded by the evaluator) ---- */
  SUM: def({
    name: "SUM",
    signature: "SUM(expr)",
    description: "Total of every non-null value in the window.",
    minArgs: 1,
    maxArgs: 1,
    scope: "aggregate",
    argType: "number",
    returns: "number",
    category: "aggregate",
    example: "SUM(Profit) / SUM(Sales) * 100",
  }),
  AVG: def({
    name: "AVG",
    signature: "AVG(expr)",
    description: "Mean of the non-null numeric values.",
    minArgs: 1,
    maxArgs: 1,
    scope: "aggregate",
    argType: "number",
    returns: "number",
    category: "aggregate",
    example: "AVG([Discount]) * 100",
  }),
  COUNT: def({
    name: "COUNT",
    signature: "COUNT(expr)",
    description: "Rows where the expression is not null (COUNT() counts rows).",
    minArgs: 0,
    maxArgs: 1,
    scope: "aggregate",
    argType: "any",
    returns: "number",
    category: "aggregate",
    example: "SUM(Sales) / COUNT([Order ID])",
  }),
  COUNTD: def({
    name: "COUNTD",
    signature: "COUNTD(expr)",
    description: "Distinct values the expression takes.",
    minArgs: 1,
    maxArgs: 1,
    scope: "aggregate",
    argType: "any",
    returns: "number",
    category: "aggregate",
    example: "SUM(Sales) / COUNTD([Customer])",
  }),
  MIN: def({
    name: "MIN",
    signature: "MIN(expr)",
    description: "Smallest non-null value.",
    minArgs: 1,
    maxArgs: 1,
    scope: "aggregate",
    argType: "number",
    returns: "number",
    category: "aggregate",
    example: "MIN([Price])",
  }),
  MAX: def({
    name: "MAX",
    signature: "MAX(expr)",
    description: "Largest non-null value.",
    minArgs: 1,
    maxArgs: 1,
    scope: "aggregate",
    argType: "number",
    returns: "number",
    category: "aggregate",
    example: "MAX([Price])",
  }),
  MEDIAN: def({
    name: "MEDIAN",
    signature: "MEDIAN(expr)",
    description: "The middle value of the sorted numbers.",
    minArgs: 1,
    maxArgs: 1,
    scope: "aggregate",
    argType: "number",
    returns: "number",
    category: "aggregate",
    example: "MEDIAN([Sales])",
  }),
  STDEV: def({
    name: "STDEV",
    signature: "STDEV(expr)",
    description: "Sample standard deviation (n−1).",
    minArgs: 1,
    maxArgs: 1,
    scope: "aggregate",
    argType: "number",
    returns: "number",
    category: "aggregate",
    example: "STDEV([Sales])",
  }),
  STDEVP: def({
    name: "STDEVP",
    signature: "STDEVP(expr)",
    description: "Population standard deviation (n).",
    minArgs: 1,
    maxArgs: 1,
    scope: "aggregate",
    argType: "number",
    returns: "number",
    category: "aggregate",
    example: "STDEVP([Sales])",
  }),
  VAR: def({
    name: "VAR",
    signature: "VAR(expr)",
    description: "Sample variance (n−1).",
    minArgs: 1,
    maxArgs: 1,
    scope: "aggregate",
    argType: "number",
    returns: "number",
    category: "aggregate",
    example: "VAR([Sales])",
  }),
  VARP: def({
    name: "VARP",
    signature: "VARP(expr)",
    description: "Population variance (n).",
    minArgs: 1,
    maxArgs: 1,
    scope: "aggregate",
    argType: "number",
    returns: "number",
    category: "aggregate",
    example: "VARP([Sales])",
  }),
  PERCENTILE: def({
    name: "PERCENTILE",
    signature: "PERCENTILE(expr, p)",
    description: "The p-th percentile (p between 0 and 1).",
    minArgs: 2,
    maxArgs: 2,
    scope: "aggregate",
    argType: "number",
    returns: "number",
    category: "aggregate",
    example: "PERCENTILE([Sales], 0.9)",
  }),
  FIRST: def({
    name: "FIRST",
    signature: "FIRST(expr)",
    description: "The first non-null value of the window.",
    minArgs: 1,
    maxArgs: 1,
    scope: "aggregate",
    argType: "any",
    returns: "unknown",
    category: "aggregate",
    example: "FIRST([Region])",
  }),
  LAST: def({
    name: "LAST",
    signature: "LAST(expr)",
    description: "The last non-null value of the window.",
    minArgs: 1,
    maxArgs: 1,
    scope: "aggregate",
    argType: "any",
    returns: "unknown",
    category: "aggregate",
    example: "LAST([Region])",
  }),

  /* ---- math ---- */
  ABS: def({
    name: "ABS",
    signature: "ABS(x)",
    description: "Absolute value.",
    minArgs: 1,
    maxArgs: 1,
    scope: "both",
    argType: "number",
    returns: "number",
    category: "math",
    example: "ABS([Profit] - [Sales])",
    scalar: (a) => {
      const x = toNumber(a[0]);
      return x === null ? null : Math.abs(x);
    },
  }),
  ROUND: def({
    name: "ROUND",
    signature: "ROUND(x, decimals)",
    description: "Round to the given number of decimals (default 0).",
    minArgs: 1,
    maxArgs: 2,
    scope: "both",
    argType: "number",
    returns: "number",
    category: "math",
    example: "ROUND(SUM(Sales), 2)",
    scalar: (a) => {
      const x = toNumber(a[0]);
      const d = a.length > 1 ? toNumber(a[1]) ?? 0 : 0;
      if (x === null) return null;
      const factor = Math.pow(10, Math.max(-6, Math.min(10, d)));
      return Math.round(x * factor) / factor;
    },
  }),
  FLOOR: def({
    name: "FLOOR",
    signature: "FLOOR(x)",
    description: "Round down to the nearest integer.",
    minArgs: 1,
    maxArgs: 1,
    scope: "both",
    argType: "number",
    returns: "number",
    category: "math",
    example: "FLOOR([Price] / 10) * 10",
    scalar: (a) => {
      const x = toNumber(a[0]);
      return x === null ? null : Math.floor(x);
    },
  }),
  CEIL: def({
    name: "CEIL",
    signature: "CEIL(x)",
    description: "Round up to the nearest integer.",
    minArgs: 1,
    maxArgs: 1,
    scope: "both",
    argType: "number",
    returns: "number",
    category: "math",
    example: "CEIL([Units] / 12)",
    scalar: (a) => {
      const x = toNumber(a[0]);
      return x === null ? null : Math.ceil(x);
    },
  }),
  SQRT: def({
    name: "SQRT",
    signature: "SQRT(x)",
    description: "Square root of a non-negative number.",
    minArgs: 1,
    maxArgs: 1,
    scope: "both",
    argType: "number",
    returns: "number",
    category: "math",
    example: "SQRT(SUM(Sales))",
    scalar: (a) => {
      const x = toNumber(a[0]);
      return x === null || x < 0 ? null : Math.sqrt(x);
    },
  }),
  POWER: def({
    name: "POWER",
    signature: "POWER(x, y)",
    description: "x raised to the power y.",
    minArgs: 2,
    maxArgs: 2,
    scope: "both",
    argType: "number",
    returns: "number",
    category: "math",
    example: "POWER(SUM(Sales), 2)",
    scalar: (a) => {
      const x = toNumber(a[0]);
      const y = toNumber(a[1]);
      if (x === null || y === null) return null;
      const r = Math.pow(x, y);
      return Number.isFinite(r) ? r : null;
    },
  }),
  EXP: def({
    name: "EXP",
    signature: "EXP(x)",
    description: "e raised to the power x.",
    minArgs: 1,
    maxArgs: 1,
    scope: "both",
    argType: "number",
    returns: "number",
    category: "math",
    example: "EXP([Growth])",
    scalar: (a) => {
      const x = toNumber(a[0]);
      return x === null ? null : Math.exp(x);
    },
  }),
  LN: def({
    name: "LN",
    signature: "LN(x)",
    description: "Natural logarithm of a positive number.",
    minArgs: 1,
    maxArgs: 1,
    scope: "both",
    argType: "number",
    returns: "number",
    category: "math",
    example: "LN([Ratio])",
    scalar: (a) => {
      const x = toNumber(a[0]);
      return x === null || x <= 0 ? null : Math.log(x);
    },
  }),
  LOG: def({
    name: "LOG",
    signature: "LOG(x, base)",
    description: "Logarithm in the given base (default 10).",
    minArgs: 1,
    maxArgs: 2,
    scope: "both",
    argType: "number",
    returns: "number",
    category: "math",
    example: "LOG(SUM(Sales), 10)",
    scalar: (a) => {
      const x = toNumber(a[0]);
      const base = a.length > 1 ? toNumber(a[1]) ?? 10 : 10;
      if (x === null || x <= 0 || base <= 0 || base === 1) return null;
      return Math.log(x) / Math.log(base);
    },
  }),
  SIGN: def({
    name: "SIGN",
    signature: "SIGN(x)",
    description: "−1, 0 or +1 — which side of zero x sits on.",
    minArgs: 1,
    maxArgs: 1,
    scope: "both",
    argType: "number",
    returns: "number",
    category: "math",
    example: "SIGN([Profit])",
    scalar: (a) => {
      const x = toNumber(a[0]);
      return x === null ? null : Math.sign(x);
    },
  }),

  /* ---- logical ---- */
  IF: def({
    name: "IF",
    signature: "IF(test, then, else)",
    description: "then when test is true, else otherwise.",
    minArgs: 3,
    maxArgs: 3,
    scope: "both",
    argType: "any",
    returns: "unknown",
    category: "logical",
    example: "IF(SUM(Profit) > 0, 'good', 'poor')",
    scalar: (a) => (a[0] === true ? (a[1] ?? null) : (a[2] ?? null)),
  }),
  IIF: def({
    name: "IIF",
    signature: "IIF(test, then, else)",
    description: "The same three-way choice, spelled the classic way.",
    minArgs: 3,
    maxArgs: 3,
    scope: "both",
    argType: "any",
    returns: "unknown",
    category: "logical",
    example: "IIF([Sales] > 100, 'large', 'small')",
    scalar: (a) => (a[0] === true ? (a[1] ?? null) : (a[2] ?? null)),
  }),
  IFNULL: def({
    name: "IFNULL",
    signature: "IFNULL(expr, replacement)",
    description: "expr unless it is null, replacement otherwise.",
    minArgs: 2,
    maxArgs: 2,
    scope: "both",
    argType: "any",
    returns: "unknown",
    category: "logical",
    example: "IFNULL([Discount], 0)",
    scalar: (a) => (a[0] === null || a[0] === undefined ? (a[1] ?? null) : a[0]),
  }),
  ZN: def({
    name: "ZN",
    signature: "ZN(expr)",
    description: "The number, or 0 when it is null.",
    minArgs: 1,
    maxArgs: 1,
    scope: "both",
    argType: "number",
    returns: "number",
    category: "logical",
    example: "ZN([Discount]) * 100",
    scalar: (a) => toNumber(a[0]) ?? 0,
  }),
  ISNULL: def({
    name: "ISNULL",
    signature: "ISNULL(expr)",
    description: "True when the value is null.",
    minArgs: 1,
    maxArgs: 1,
    scope: "both",
    argType: "any",
    returns: "boolean",
    category: "logical",
    example: "ISNULL([Discount])",
    scalar: (a) => a[0] === null || a[0] === undefined,
  }),
  COALESCE: def({
    name: "COALESCE",
    signature: "COALESCE(expr, …)",
    description: "The first argument that is not null.",
    minArgs: 1,
    maxArgs: Infinity,
    scope: "both",
    argType: "any",
    returns: "unknown",
    category: "logical",
    example: "COALESCE([Profit], [Margin], 0)",
    scalar: (a) => {
      for (const v of a) {
        if (v !== null && v !== undefined) return v;
      }
      return null;
    },
  }),

  /* ---- text ---- */
  STR: def({
    name: "STR",
    signature: "STR(expr)",
    description: "Any value, rendered as text.",
    minArgs: 1,
    maxArgs: 1,
    scope: "both",
    argType: "any",
    returns: "text",
    category: "text",
    example: "STR([Region]) + ' zone'",
    scalar: (a) => {
      const text = toText(a[0]);
      return text === null ? null : text;
    },
  }),
  NUM: def({
    name: "NUM",
    signature: "NUM(text)",
    description: "Parses text as a number (null when it cannot).",
    minArgs: 1,
    maxArgs: 1,
    scope: "both",
    argType: "text",
    returns: "number",
    category: "text",
    example: "NUM([Postal Code])",
    scalar: (a) => {
      const text = toText(a[0]);
      if (text === null) return null;
      const n = Number(text.replace(/[,](?=\d{3}\b)/g, "").replace(/[$€£₹]/g, "").replace(/,/g, "."));
      return Number.isFinite(n) ? n : null;
    },
  }),
  LEN: def({
    name: "LEN",
    signature: "LEN(text)",
    description: "Character count of the text.",
    minArgs: 1,
    maxArgs: 1,
    scope: "both",
    argType: "text",
    returns: "number",
    category: "text",
    example: "LEN([Product])",
    scalar: (a) => {
      const text = toText(a[0]);
      return text === null ? null : text.length;
    },
  }),
  UPPER: def({
    name: "UPPER",
    signature: "UPPER(text)",
    description: "Upper-cased text.",
    minArgs: 1,
    maxArgs: 1,
    scope: "both",
    argType: "text",
    returns: "text",
    category: "text",
    example: "UPPER([Region])",
    scalar: (a) => {
      const text = toText(a[0]);
      return text === null ? null : text.toUpperCase();
    },
  }),
  LOWER: def({
    name: "LOWER",
    signature: "LOWER(text)",
    description: "Lower-cased text.",
    minArgs: 1,
    maxArgs: 1,
    scope: "both",
    argType: "text",
    returns: "text",
    category: "text",
    example: "LOWER([Region])",
    scalar: (a) => {
      const text = toText(a[0]);
      return text === null ? null : text.toLowerCase();
    },
  }),
  TRIM: def({
    name: "TRIM",
    signature: "TRIM(text)",
    description: "Text with leading and trailing space removed.",
    minArgs: 1,
    maxArgs: 1,
    scope: "both",
    argType: "text",
    returns: "text",
    category: "text",
    example: "TRIM([Customer])",
    scalar: (a) => {
      const text = toText(a[0]);
      return text === null ? null : text.trim();
    },
  }),
  CONCAT: def({
    name: "CONCAT",
    signature: "CONCAT(a, b, …)",
    description: "Joins values as text.",
    minArgs: 2,
    maxArgs: Infinity,
    scope: "both",
    argType: "any",
    returns: "text",
    category: "text",
    example: "CONCAT([City], ', ', [Country])",
    scalar: (a) => {
      let out = "";
      for (const v of a) {
        const text = toText(v);
        if (text === null) return null;
        out += text;
      }
      return out;
    },
  }),
  LEFT: def({
    name: "LEFT",
    signature: "LEFT(text, n)",
    description: "The first n characters.",
    minArgs: 2,
    maxArgs: 2,
    scope: "both",
    argType: "text",
    returns: "text",
    category: "text",
    example: "LEFT([Order ID], 3)",
    scalar: (a) => {
      const text = toText(a[0]);
      const n = toNumber(a[1]);
      if (text === null || n === null) return null;
      return text.slice(0, Math.max(0, Math.floor(n)));
    },
  }),
  RIGHT: def({
    name: "RIGHT",
    signature: "RIGHT(text, n)",
    description: "The last n characters.",
    minArgs: 2,
    maxArgs: 2,
    scope: "both",
    argType: "text",
    returns: "text",
    category: "text",
    example: "RIGHT([Order ID], 4)",
    scalar: (a) => {
      const text = toText(a[0]);
      const n = toNumber(a[1]);
      if (text === null || n === null) return null;
      const k = Math.max(0, Math.floor(n));
      return k === 0 ? "" : text.slice(-k);
    },
  }),
  MID: def({
    name: "MID",
    signature: "MID(text, start, length)",
    description: "Characters from start (1-based), length long.",
    minArgs: 2,
    maxArgs: 3,
    scope: "both",
    argType: "text",
    returns: "text",
    category: "text",
    example: "MID([Order ID], 2, 3)",
    scalar: (a) => {
      const text = toText(a[0]);
      const start = toNumber(a[1]);
      if (text === null || start === null) return null;
      const from = Math.max(0, Math.floor(start) - 1);
      const len = a.length > 2 ? toNumber(a[2]) : undefined;
      return text.substr(from, len === null || len === undefined ? undefined : Math.max(0, Math.floor(len)));
    },
  }),
  REPLACE: def({
    name: "REPLACE",
    signature: "REPLACE(text, find, with)",
    description: "Every occurrence of find replaced.",
    minArgs: 3,
    maxArgs: 3,
    scope: "both",
    argType: "text",
    returns: "text",
    category: "text",
    example: "REPLACE([Region], 'East', 'E')",
    scalar: (a) => {
      const text = toText(a[0]);
      const find = toText(a[1]);
      const withText = toText(a[2]);
      if (text === null || find === null || withText === null) return null;
      if (find === "") return text;
      return text.split(find).join(withText);
    },
  }),
  SPLIT: def({
    name: "SPLIT",
    signature: "SPLIT(text, delimiter, index)",
    description: "The index-th piece (1-based) of the split.",
    minArgs: 3,
    maxArgs: 3,
    scope: "both",
    argType: "text",
    returns: "text",
    category: "text",
    example: "SPLIT([Email], '@', 2)",
    scalar: (a) => {
      const text = toText(a[0]);
      const delimiter = toText(a[1]);
      const index = toNumber(a[2]);
      if (text === null || delimiter === null || index === null) return null;
      return splitPart(text, delimiter, Math.max(1, Math.floor(index)) - 1);
    },
  }),
  CONTAINS: def({
    name: "CONTAINS",
    signature: "CONTAINS(text, find)",
    description: "True when text contains find.",
    minArgs: 2,
    maxArgs: 2,
    scope: "both",
    argType: "text",
    returns: "boolean",
    category: "text",
    example: "CONTAINS([Product], 'Pro')",
    scalar: (a) => {
      const text = toText(a[0]);
      const find = toText(a[1]);
      if (text === null || find === null) return null;
      return text.includes(find);
    },
  }),
  STARTSWITH: def({
    name: "STARTSWITH",
    signature: "STARTSWITH(text, prefix)",
    description: "True when text begins with prefix.",
    minArgs: 2,
    maxArgs: 2,
    scope: "both",
    argType: "text",
    returns: "boolean",
    category: "text",
    example: "STARTSWITH([Order ID], '2025')",
    scalar: (a) => {
      const text = toText(a[0]);
      const prefix = toText(a[1]);
      if (text === null || prefix === null) return null;
      return text.startsWith(prefix);
    },
  }),
  ENDSWITH: def({
    name: "ENDSWITH",
    signature: "ENDSWITH(text, suffix)",
    description: "True when text ends with suffix.",
    minArgs: 2,
    maxArgs: 2,
    scope: "both",
    argType: "text",
    returns: "boolean",
    category: "text",
    example: "ENDSWITH([Email], '.com')",
    scalar: (a) => {
      const text = toText(a[0]);
      const suffix = toText(a[1]);
      if (text === null || suffix === null) return null;
      return text.endsWith(suffix);
    },
  }),

  /* ---- date parts ---- */
  YEAR: def({
    name: "YEAR",
    signature: "YEAR(date)",
    description: "The year as a number.",
    minArgs: 1,
    maxArgs: 1,
    scope: "both",
    argType: "text",
    returns: "number",
    category: "date",
    example: "YEAR([Order Date])",
    scalar: (a) => {
      const d = toDate(a[0]);
      return d === null ? null : d.getFullYear();
    },
  }),
  MONTH: def({
    name: "MONTH",
    signature: "MONTH(date)",
    description: "The month as a number (1–12).",
    minArgs: 1,
    maxArgs: 1,
    scope: "both",
    argType: "text",
    returns: "number",
    category: "date",
    example: "MONTH([Order Date])",
    scalar: (a) => {
      const d = toDate(a[0]);
      return d === null ? null : d.getMonth() + 1;
    },
  }),
  DAY: def({
    name: "DAY",
    signature: "DAY(date)",
    description: "The day of the month (1–31).",
    minArgs: 1,
    maxArgs: 1,
    scope: "both",
    argType: "text",
    returns: "number",
    category: "date",
    example: "DAY([Order Date])",
    scalar: (a) => {
      const d = toDate(a[0]);
      return d === null ? null : d.getDate();
    },
  }),
  QUARTER: def({
    name: "QUARTER",
    signature: "QUARTER(date)",
    description: "The quarter as a number (1–4).",
    minArgs: 1,
    maxArgs: 1,
    scope: "both",
    argType: "text",
    returns: "number",
    category: "date",
    example: "QUARTER([Order Date])",
    scalar: (a) => {
      const d = toDate(a[0]);
      return d === null ? null : Math.floor(d.getMonth() / 3) + 1;
    },
  }),
  WEEKDAY: def({
    name: "WEEKDAY",
    signature: "WEEKDAY(date)",
    description: "Day of the week (1 = Monday … 7 = Sunday).",
    minArgs: 1,
    maxArgs: 1,
    scope: "both",
    argType: "text",
    returns: "number",
    category: "date",
    example: "WEEKDAY([Order Date])",
    scalar: (a) => {
      const d = toDate(a[0]);
      return d === null ? null : ((d.getDay() + 6) % 7) + 1;
    },
  }),
  MONTHNAME: def({
    name: "MONTHNAME",
    signature: "MONTHNAME(date)",
    description: "The month's name — 'Jan', 'Feb'…",
    minArgs: 1,
    maxArgs: 1,
    scope: "both",
    argType: "text",
    returns: "text",
    category: "date",
    example: "MONTHNAME([Order Date])",
    scalar: (a) => {
      const d = toDate(a[0]);
      if (d === null) return null;
      const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      return names[d.getMonth()];
    },
  }),
  WEEKNUM: def({
    name: "WEEKNUM",
    signature: "WEEKNUM(date)",
    description: "ISO week-of-year (1–53).",
    minArgs: 1,
    maxArgs: 1,
    scope: "both",
    argType: "text",
    returns: "number",
    category: "date",
    example: "WEEKNUM([Order Date])",
    scalar: (a) => {
      const d = toDate(a[0]);
      if (d === null) return null;
      const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      // ISO weekday of Jan 4 is always in week 1.
      const jan4 = new Date(d.getFullYear(), 0, 4);
      const jan4Weekday = (jan4.getDay() + 6) % 7; // 0 = Monday
      const week1Monday = new Date(jan4.getFullYear(), 0, 4 - jan4Weekday);
      const weeks = Math.floor((target.getTime() - week1Monday.getTime()) / (7 * 86400000));
      return weeks + 1;
    },
  }),
};

/** Aliases the editor and validator also accept. */
export const FUNCTION_ALIASES: Record<string, string> = {
  COUNT_DISTINCT: "COUNTD",
  COUNTDISTINCT: "COUNTD",
  STDDEV: "STDEV",
  STDEVS: "STDEV",
  STDDEVP: "STDEVP",
  VARIANCE: "VAR",
  VARIANCES: "VAR",
  VARIANCEP: "VARP",
  SUBSTR: "MID",
  SUBSTRING: "MID",
  INT: "FLOOR",
  CEILING: "CEIL",
  PI: "PI", // resolved below with a constant impl
};
/** Constant pseudo-functions. */
FORMULA_FUNCTIONS.PI = def({
  name: "PI",
  signature: "PI()",
  description: "π, the circle constant.",
  minArgs: 0,
  maxArgs: 0,
  scope: "both",
  argType: "any",
  returns: "number",
  category: "math",
  example: "PI() * [Radius]",
  scalar: () => Math.PI,
});

/** Look a function up (aliases resolved). */
export function lookupFunction(name: string): FormulaFunction | null {
  const canonical = name.toUpperCase();
  const direct = FORMULA_FUNCTIONS[canonical];
  if (direct) return direct;
  const alias = FUNCTION_ALIASES[canonical];
  if (alias) return FORMULA_FUNCTIONS[alias] ?? null;
  return null;
}

/** Functions whose call folds its argument per-row over the window. */
export function isAggregateFunction(name: string): boolean {
  const fn = lookupFunction(name);
  return fn !== null && fn.scope === "aggregate";
}

/** The suggestion catalogue, sorted by category then name. */
export function functionCatalogue(): FormulaFunction[] {
  return Object.values(FORMULA_FUNCTIONS).sort(
    (a, b) =>
      a.category.localeCompare(b.category) || a.name.localeCompare(b.name),
  );
}
