/**
 * ATELIER — DATA TRANSFORMATION ENGINE
 *
 * Phase 6's preparation layer: the twelve deterministic operations that
 * shape a dataset before analysis — rename, retype, filter rows, remove
 * duplicates, handle missing values, calculated columns, split, merge,
 * group categories, pivot, unpivot and date extraction.
 *
 * The pipeline is a list of steps stored on the dataset record; this
 * module folds it over the raw imported rows whenever the working view
 * is needed. The raw rows are never mutated — every step is a pure
 * function of its input, so the same pipeline always yields the same
 * prepared dataset. Failures (a step naming a column that no longer
 * exists, a pivot with nothing to pivot) degrade quietly: the step is
 * skipped with a note, never a crash.
 */

import type {
  AggregateOp,
  CellValue,
  DataColumn,
  DatePart,
  FilterOperator,
  MissingStrategy,
  TransformReport,
  TransformStep,
} from "./types";
import { foldCells } from "./aggregate-utils";
import { runRowFormula } from "./formula";

export type { TransformReport };

/* ------------------------------------------------------------------ *
 * Cell coercion helpers (retype & parsing)
 * ------------------------------------------------------------------ */

const CURRENCY_CHARS = /[$€£₹¥]/g;

/** Parse one cell into a finite number, tolerating currency & thousand separators. */
function parseNumber(cell: CellValue): number | null {
  if (typeof cell === "number") return Number.isFinite(cell) ? cell : null;
  if (typeof cell === "boolean") return cell ? 1 : 0;
  if (typeof cell !== "string" || cell.trim() === "") return null;
  let text = cell.trim().replace(CURRENCY_CHARS, "").replace(/%\s*$/, "");
  // "1,234.56" — commas as thousand separators
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)) text = text.replace(/,/g, "");
  // "1.234,56" — European style
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(text)) text = text.replace(/\./g, "").replace(",", ".");
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

/** Parse one cell into an ISO date string, or null when unreadable. */
function parseDate(cell: CellValue): string | null {
  if (typeof cell === "number" && Number.isFinite(cell)) return null; // epoch millis are ambiguous — skip
  if (typeof cell !== "string") return null;
  const text = cell.trim();
  if (text === "") return null;

  // ISO first: 2025-03-17 or 2025/03/17
  let match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(text);
  if (match) return isoOf(Number(match[1]), Number(match[2]), Number(match[3]));

  // M/D/YYYY or D/M/YYYY → assume month-first (the house convention)
  match = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(text);
  if (match) return isoOf(Number(match[3]), Number(match[1]), Number(match[2]));

  // "Mar 3, 2025" / "3 Mar 2025"
  match = /^(\d{1,2})\s+([A-Za-z]{3,})[.,]?\s+(\d{4})$/.exec(text) ?? /^([A-Za-z]{3,})\s+(\d{1,2}),?\s+(\d{4})$/.exec(text);
  if (match) {
    const month = monthFromName(match.find((part) => /[A-Za-z]{3,}/.test(part)) ?? "");
    const day = Number(match[1].length <= 2 && Number.isFinite(Number(match[1])) ? match[1] : match[2]);
    const year = Number(match[3]);
    if (month !== null && Number.isFinite(day)) return isoOf(year, month, day);
  }
  return null;
}

function isoOf(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1 || year > 9999) return null;
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
  return d.toISOString().slice(0, 10);
}

const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function monthFromName(text: string): number | null {
  const key = text.slice(0, 3).toLowerCase();
  const index = MONTH_NAMES.indexOf(key);
  return index === -1 ? null : index + 1;
}

const cellText = (v: CellValue): string => {
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return v ? "true" : "false";
  return String(v);
};

/** A unique column name — "Sales 2" when "Sales" exists. */
export function uniqueColumnName(base: string, existing: string[]): string {
  const taken = new Set(existing.map((n) => n.toLowerCase()));
  const clean = base.trim() || "Column";
  if (!taken.has(clean.toLowerCase())) return clean;
  let n = 2;
  while (taken.has(`${clean} ${n}`.toLowerCase())) n += 1;
  return `${clean} ${n}`;
}

/* ------------------------------------------------------------------ *
 * The pipeline
 * ------------------------------------------------------------------ */

export interface TransformState {
  columns: DataColumn[];
  rows: CellValue[][];
}

/** Fold the whole pipeline over raw columns + rows, collecting per-step reports. */
export function applyTransforms(
  columns: DataColumn[],
  rows: CellValue[][],
  steps: TransformStep[],
): { state: TransformState; reports: TransformReport[] } {
  let state: TransformState = { columns: columns.map((c) => ({ ...c })), rows: rows.map((r) => r.slice()) };
  const reports: TransformReport[] = [];

  for (const step of steps) {
    const before = state.rows.length;
    const result = applyStep(state, step);
    if (result) {
      state = result;
      reports.push({
        note: stepNote(step, before, state),
        rowCount: state.rows.length,
        columnCount: state.columns.length,
      });
    } else {
      reports.push({
        note: `Skipped — ${stepNotePlain(step)} no longer applies to the current columns.`,
        rowCount: state.rows.length,
        columnCount: state.columns.length,
      });
    }
  }

  return { state, reports };
}

function stepNote(step: TransformStep, before: number, after: TransformState): string {
  const delta = after.rows.length - before;
  const deltaText = delta === 0 ? "" : delta < 0 ? ` · ${-delta} rows removed` : ` · ${delta} rows added`;
  switch (step.op) {
    case "rename":
      return `Renamed "${step.column}" to "${step.to}"`;
    case "retype":
      return `"${step.column}" read as ${step.to === "date" ? "dates" : step.to === "number" ? "numbers" : step.to === "boolean" ? "true/false" : "text"}${deltaText}`;
    case "filter":
      return `Kept rows where "${step.column}" ${operatorPhrase(step.operator, step.value)}${deltaText}`;
    case "dedupe":
      return step.columns.length === 0
        ? `Removed fully duplicated rows${deltaText}`
        : `Deduplicated on ${step.columns.length} column${step.columns.length === 1 ? "" : "s"}${deltaText}`;
    case "fill-missing":
      return `Filled missing "${step.column}" (${strategyPhrase(step.strategy, step.fillValue)})`;
    case "calc-column":
      return `Added calculated column "${step.name}"`;
    case "split":
      return `Split "${step.column}" into ${step.parts} part${step.parts === 1 ? "" : "s"}`;
    case "merge":
      return `Merged ${step.columns.length} columns into "${step.name}"`;
    case "group-categories":
      return `Grouped ${Object.keys(step.mappings).length} categories of "${step.column}"`;
    case "pivot":
      return `Pivoted "${step.rowDimension}" × "${step.columnDimension}"`;
    case "unpivot":
      return `Unpivoted ${step.columns.length} columns into "${step.nameColumn}" / "${step.valueColumn}"${deltaText}`;
    case "date-extract":
      return `Extracted ${step.part.replace("-", " ")} from "${step.column}"`;
  }
}

function stepNotePlain(step: TransformStep): string {
  switch (step.op) {
    case "rename":
      return `"${step.column}" is`;
    case "retype":
      return `"${step.column}" is`;
    case "filter":
      return `"${step.column}" is`;
    case "dedupe":
      return "the columns are";
    case "fill-missing":
      return `"${step.column}" is`;
    case "calc-column":
      return "the formula references";
    case "split":
      return `"${step.column}" is`;
    case "merge":
      return "the columns are";
    case "group-categories":
      return `"${step.column}" is`;
    case "pivot":
      return "the dimensions are";
    case "unpivot":
      return "the columns are";
    case "date-extract":
      return `"${step.column}" is`;
  }
}

function operatorPhrase(operator: FilterOperator, value: string): string {
  switch (operator) {
    case "equals":
      return `equals "${value}"`;
    case "not-equals":
      return `is not "${value}"`;
    case "contains":
      return `contains "${value}"`;
    case "starts-with":
      return `starts with "${value}"`;
    case "ends-with":
      return `ends with "${value}"`;
    case "greater":
      return `is greater than ${value}`;
    case "greater-or-equal":
      return `is at least ${value}`;
    case "less":
      return `is less than ${value}`;
    case "less-or-equal":
      return `is at most ${value}`;
    case "is-empty":
      return "is empty";
    case "not-empty":
      return "is not empty";
  }
}

function strategyPhrase(strategy: MissingStrategy, fillValue: string): string {
  switch (strategy) {
    case "fill-zero":
      return "with zero";
    case "fill-mean":
      return "with the mean";
    case "fill-median":
      return "with the median";
    case "fill-mode":
      return "with the most frequent value";
    case "fill-value":
      return `with "${fillValue}"`;
    case "drop-rows":
      return "by dropping rows";
  }
}

/** Apply one step; null means "not applicable right now". */
function applyStep(state: TransformState, step: TransformStep): TransformState | null {
  const colIndex = (name: string): number =>
    state.columns.findIndex((c) => c.name.toLowerCase() === name.trim().toLowerCase());

  switch (step.op) {
    /* ---- rename ---- */
    case "rename": {
      const i = colIndex(step.column);
      if (i < 0 || !step.to.trim()) return null;
      const columns = state.columns.map((c, j) => (j === i ? { ...c, name: step.to.trim() } : { ...c }));
      return { columns, rows: state.rows };
    }

    /* ---- retype ---- */
    case "retype": {
      const i = colIndex(step.column);
      if (i < 0) return null;
      const columns = state.columns.map((c, j) =>
        j === i ? { ...c, type: step.to, presentation: step.to === "number" ? undefined : c.presentation, dateFormat: step.to === "date" ? c.dateFormat : undefined } : { ...c },
      );
      const rows = state.rows.map((row) => {
        const next = row.slice();
        next[i] = retypeCell(row[i], step.to);
        return next;
      });
      return { columns, rows };
    }

    /* ---- filter rows ---- */
    case "filter": {
      const i = colIndex(step.column);
      if (i < 0) return null;
      const rows = state.rows.filter((row) => matchesFilter(row[i], step.operator, step.value));
      return { columns: state.columns, rows };
    }

    /* ---- remove duplicates ---- */
    case "dedupe": {
      const keyColumns = step.columns.map(colIndex);
      if (step.columns.length > 0 && keyColumns.some((i) => i < 0)) return null;
      const indices = step.columns.length === 0 ? null : keyColumns.filter((i) => i >= 0);
      const seen = new Set<string>();
      const rows: CellValue[][] = [];
      for (const row of state.rows) {
        const key = indices ? indices.map((i) => cellText(row[i])).join("\u0000\u001f") : row.map(cellText).join("\u0000\u001f");
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push(row);
      }
      return { columns: state.columns, rows };
    }

    /* ---- handle missing values ---- */
    case "fill-missing": {
      const i = colIndex(step.column);
      if (i < 0) return null;
      const cells = state.rows.map((row) => row[i]);
      const isEmpty = (v: CellValue) => v === null || v === undefined || (typeof v === "string" && v.trim() === "");
      const emptyCount = cells.filter(isEmpty).length;
      if (emptyCount === 0) return { columns: state.columns, rows: state.rows };

      if (step.strategy === "drop-rows") {
        return { columns: state.columns, rows: state.rows.filter((row) => !isEmpty(row[i])) };
      }

      let filler: CellValue;
      switch (step.strategy) {
        case "fill-zero":
          filler = state.columns[i].type === "number" ? 0 : "";
          break;
        case "fill-mean":
        case "fill-median": {
          const values = cells.filter((c) => typeof c === "number" && Number.isFinite(c)) as number[];
          filler = values.length === 0 ? 0 : step.strategy === "fill-mean"
            ? values.reduce((acc, x) => acc + x, 0) / values.length
            : sortedOf(values)[Math.floor((values.length - 1) / 2)];
          break;
        }
        case "fill-mode": {
          const counts = new Map<string, { value: CellValue; count: number }>();
          for (const cell of cells) {
            if (isEmpty(cell)) continue;
            const key = cellText(cell);
            const entry = counts.get(key) ?? { value: cell, count: 0 };
            entry.count += 1;
            counts.set(key, entry);
          }
          filler = [...counts.values()].sort((a, b) => b.count - a.count)[0]?.value ?? "";
          break;
        }
        default:
          filler = step.fillValue;
      }
      const rows = state.rows.map((row) => {
        if (!isEmpty(row[i])) return row;
        const next = row.slice();
        next[i] = filler;
        return next;
      });
      return { columns: state.columns, rows };
    }

    /* ---- calculated column ---- */
    case "calc-column": {
      const { values } = runRowFormula(step.formula, state.columns, state.rows);
      const name = uniqueColumnName(step.name, state.columns.map((c) => c.name));
      const numeric = values.every((v) => v === null || typeof v === "number" || typeof v === "boolean");
      const column: DataColumn = { name, type: numeric ? "number" : "text" };
      const rows = state.rows.map((row, r) => {
        const next = row.slice();
        next[state.columns.length] = values[r] ?? null;
        return next;
      });
      return { columns: [...state.columns, column], rows };
    }

    /* ---- split ---- */
    case "split": {
      const i = colIndex(step.column);
      if (i < 0 || step.parts < 1 || step.parts > 4 || step.delimiter === "") return null;
      const names: string[] = [];
      for (let p = 0; p < step.parts; p += 1) {
        names.push(uniqueColumnName(step.parts === 1 ? `${step.column} part` : `${step.column} ${p + 1}`, state.columns.map((c) => c.name).concat(names)));
      }
      const columns = [...state.columns, ...names.map((name): DataColumn => ({ name, type: "text" }))];
      const rows = state.rows.map((row) => {
        const next = row.slice();
        const text = cellText(row[i]);
        const parts = text.split(step.delimiter);
        for (let p = 0; p < step.parts; p += 1) {
          next[state.columns.length + p] = (parts[p] ?? "").trim();
        }
        return next;
      });
      return { columns, rows };
    }

    /* ---- merge ---- */
    case "merge": {
      const ia = colIndex(step.columns[0]);
      const ib = colIndex(step.columns[1]);
      if (ia < 0 || ib < 0) return null;
      const name = uniqueColumnName(step.name, state.columns.map((c) => c.name));
      const column: DataColumn = { name, type: "text" };
      const rows = state.rows.map((row) => {
        const next = row.slice();
        next[state.columns.length] = `${cellText(row[ia])}${step.separator}${cellText(row[ib])}`;
        return next;
      });
      return { columns: [...state.columns, column], rows };
    }

    /* ---- group categories ---- */
    case "group-categories": {
      const i = colIndex(step.column);
      if (i < 0) return null;
      const target = step.name ? uniqueColumnName(step.name, state.columns.map((c) => c.name)) : step.column;
      // mapping keys are compared case-insensitively; identity mappings drop out
      const mappings = new Map<string, string>();
      for (const [key, value] of Object.entries(step.mappings)) {
        if (key.trim() !== value.trim()) mappings.set(key.trim().toLowerCase(), value.trim());
      }
      const columns = step.name
        ? [...state.columns, { name: target, type: "text" as const }]
        : state.columns.map((c) => ({ ...c }));
      const rows = state.rows.map((row) => {
        const next = row.slice();
        const value = cellText(row[i]);
        const mapped = mappings.get(value.toLowerCase());
        // with a new column the original stays untouched; in place it renames
        next[step.name ? state.columns.length : i] = mapped !== undefined ? mapped : value;
        return next;
      });
      return { columns, rows };
    }

    /* ---- pivot ---- */
    case "pivot": {
      const rowDim = colIndex(step.rowDimension);
      const colDim = colIndex(step.columnDimension);
      const measure = colIndex(step.measure);
      if (rowDim < 0 || colDim < 0 || measure < 0) return null;

      // gather the column values, ranked by their folded measure, capped
      const cellsByColumnValue = new Map<string, CellValue[]>();
      for (const row of state.rows) {
        const colValue = cellText(row[colDim]);
        if (!colValue) continue;
        const list = cellsByColumnValue.get(colValue) ?? [];
        list.push(row[measure]);
        cellsByColumnValue.set(colValue, list);
      }
      const ranked = [...cellsByColumnValue.entries()]
        .map(([value, cells]) => ({ value, total: foldCells(cells, step.agg) ?? 0 }))
        .sort((a, b) => b.total - a.total || (a.value < b.value ? -1 : 1));
      const kept = ranked.slice(0, 20).map((r) => r.value);
      const isDate = state.columns[rowDim].type === "date";
      const rowName = state.columns[rowDim].name;

      // one bucket per (rowValue, columnValue)
      const buckets = new Map<string, CellValue[]>();
      for (const row of state.rows) {
        const rowValue = cellText(row[rowDim]);
        const colValue = cellText(row[colDim]);
        if (!rowValue || !colValue || !kept.includes(colValue)) continue;
        const key = `${rowValue}\u0000\u001f${colValue}`;
        const list = buckets.get(key) ?? [];
        list.push(row[measure]);
        buckets.set(key, list);
      }
      const rowKeys = [...new Set(state.rows.map((row) => cellText(row[rowDim])).filter(Boolean))]
        .sort((a, b) => (isDate ? (a < b ? -1 : a > b ? 1 : 0) : a.localeCompare(b)));

      const columns: DataColumn[] = [
        { name: rowName, type: isDate ? "date" : "text" },
        ...kept.map((value): DataColumn => ({ name: value, type: "number" })),
      ];
      const rows: CellValue[][] = rowKeys.map((rowKey) => {
        const cells: CellValue[] = [rowKey];
        for (const colValue of kept) {
          const list = buckets.get(`${rowKey}\u0000\u001f${colValue}`) ?? [];
          cells.push(foldCells(list, step.agg));
        }
        return cells;
      });
      return { columns, rows };
    }

    /* ---- unpivot ---- */
    case "unpivot": {
      const indices = step.columns.map(colIndex);
      if (indices.length === 0 || indices.some((i) => i < 0)) return null;
      const keptIndices = state.columns.map((_, i) => i).filter((i) => !indices.includes(i));
      const columns: DataColumn[] = [
        ...keptIndices.map((i) => ({ ...state.columns[i] })),
        { name: uniqueColumnName(step.nameColumn, state.columns.map((c) => c.name)), type: "text" },
        { name: uniqueColumnName(step.valueColumn, state.columns.map((c) => c.name)), type: "unknown" },
      ];
      const rows: CellValue[][] = [];
      for (const row of state.rows) {
        for (const i of indices) {
          const value = row[i];
          if (value === null || value === undefined || value === "") continue;
          rows.push([...keptIndices.map((k) => row[k]), state.columns[i].name, value]);
        }
      }
      // the value column settles on the dominant type of what it received
      const valueIndex = columns.length - 1;
      const values = rows.map((r) => r[valueIndex]);
      const allNumbers = values.every((v) => typeof v === "number" || v === null);
      columns[valueIndex].type = allNumbers ? "number" : "text";
      return { columns, rows };
    }

    /* ---- date extraction ---- */
    case "date-extract": {
      const i = colIndex(step.column);
      if (i < 0) return null;
      const name = uniqueColumnName(`${step.column} ${step.part}`, state.columns.map((c) => c.name));
      const column: DataColumn = {
        name,
        type: step.part === "month-name" || step.part === "iso-date" ? "text" : "number",
      };
      const rows = state.rows.map((row) => {
        const next = row.slice();
        next[state.columns.length] = datePartOf(row[i], step.part);
        return next;
      });
      return { columns: [...state.columns, column], rows };
    }
  }
}

/* ------------------------------------------------------------------ *
 * Small helpers
 * ------------------------------------------------------------------ */

function sortedOf(values: number[]): number[] {
  return [...values].sort((a, b) => a - b);
}

function retypeCell(cell: CellValue, to: DataColumn["type"]): CellValue {
  switch (to) {
    case "number":
      return parseNumber(cell);
    case "date":
      return parseDate(cell);
    case "boolean": {
      const text = cellText(cell).toLowerCase();
      if (text === "true" || text === "yes" || text === "1") return true;
      if (text === "false" || text === "no" || text === "0") return false;
      return null;
    }
    case "text":
      return cellText(cell);
    default:
      return cell;
  }
}

function matchesFilter(cell: CellValue, operator: FilterOperator, rawValue: string): boolean {
  const text = cellText(cell).toLowerCase();
  const value = rawValue.trim().toLowerCase();
  const numeric = parseNumber(cell);
  const target = parseNumber(rawValue);

  switch (operator) {
    case "equals":
      return text === value;
    case "not-equals":
      return text !== value;
    case "contains":
      return text.includes(value);
    case "starts-with":
      return text.startsWith(value);
    case "ends-with":
      return text.endsWith(value);
    case "greater":
      return numeric !== null && target !== null && numeric > target;
    case "greater-or-equal":
      return numeric !== null && target !== null && numeric >= target;
    case "less":
      return numeric !== null && target !== null && numeric < target;
    case "less-or-equal":
      return numeric !== null && target !== null && numeric <= target;
    case "is-empty":
      return text === "";
    case "not-empty":
      return text !== "";
    default:
      return true;
  }
}

function datePartOf(cell: CellValue, part: DatePart): CellValue {
  const iso = parseDate(cell);
  if (iso === null) return null;
  const d = new Date(`${iso}T00:00:00`);
  switch (part) {
    case "year":
      return d.getFullYear();
    case "quarter":
      return Math.floor(d.getMonth() / 3) + 1;
    case "month":
      return d.getMonth() + 1;
    case "month-name":
      return MONTH_NAMES[d.getMonth()].replace(/^./, (c) => c.toUpperCase());
    case "weekday":
      return ((d.getDay() + 6) % 7) + 1;
    case "week": {
      const jan4 = new Date(d.getFullYear(), 0, 4);
      const jan4Weekday = (jan4.getDay() + 6) % 7;
      const week1Monday = new Date(d.getFullYear(), 0, 4 - jan4Weekday);
      return Math.floor((d.getTime() - week1Monday.getTime()) / (7 * 86400000)) + 1;
    }
    case "day":
      return d.getDate();
    case "iso-date":
      return iso;
    default:
      return null;
  }
}

/** The default aggregation for a new pivot step. */
export const DEFAULT_PIVOT_AGG: AggregateOp = "sum";
