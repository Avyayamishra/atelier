/**
 * ATELIER — TABLE CALCULATIONS
 *
 * Phase 6's advanced analytics: the transforms that operate AFTER the
 * aggregation, along the ordered points of a chart — running totals,
 * moving averages, percentage of total, year-over-year and
 * month-over-month growth, ranks, differences from the previous period
 * and cumulative growth. Tableau calls these table calculations; we call
 * them the same thing, deterministically.
 *
 * Every calculation is a pure function of the (already sorted) points.
 * Growth calculations that need a matching prior period read the point
 * LABELS — "2024-03" and "2023-03" pair as the same month a year apart —
 * so they work on date dimensions bucketed at any grain.
 */

import type { AggregatePoint } from "@/engines/data/types";

export type TableCalcKind =
  | "none"
  | "running-total" // cumulative sum along the axis
  | "moving-average" // trailing window mean
  | "window-total" // trailing window sum
  | "percent-of-total" // each value as its share of everything
  | "yoy-growth" // (v − same period last year) / |that| × 100
  | "period-growth" // (v − previous period) / |previous| × 100
  | "diff-from-prev" // v − previous period (absolute)
  | "cumulative-growth" // (v − first) / |first| × 100
  | "rank" // 1 = the largest, ascending along the axis
  | "reverse-rank"; // 1 = the smallest

export interface TableCalcConfig {
  kind: TableCalcKind;
  /** trailing window size for moving-average / window-total (2–12) */
  window?: number;
}

/** The calculation's result — values, plus how to present them. */
export interface TableCalcResult {
  points: AggregatePoint[];
  /** the presentation the transformed values deserve */
  presentation: "raw" | "percent";
  /** how many points could not be computed (null values) */
  missing: number;
}

/* ------------------------------------------------------------------ *
 * Period label arithmetic
 * ------------------------------------------------------------------ */

/**
 * The label of the period one step back ("previous period"), for the
 * common date grains. Falls back to positional previous for non-temporal
 * labels.
 */
function previousLabel(label: string, index: number, labels: string[]): string | null {
  // ISO day → previous calendar day is positional when the axis is dense;
  // month keys pair exactly.
  if (/^\d{4}-\d{2}$/.test(label) || /^\d{4}-Q[1-4]$/.test(label) || /^\d{4}$/.test(label)) {
    return index > 0 ? labels[index - 1] ?? null : null;
  }
  return index > 0 ? labels[index - 1] ?? null : null;
}

/** The label of the same period one year earlier ("2024-03" → "2023-03"). */
function yearAgoLabel(label: string): string | null {
  if (/^(\d{4})-(\d{2})$/.test(label)) {
    return `${Number(label.slice(0, 4)) - 1}${label.slice(4)}`;
  }
  if (/^(\d{4})-Q([1-4])$/.test(label)) {
    return `${Number(label.slice(0, 4)) - 1}-Q${label.slice(6)}`;
  }
  if (/^\d{4}$/.test(label)) {
    return String(Number(label) - 1);
  }
  if (/^(\d{4})-\d{2}-\d{2}$/.test(label)) {
    const d = new Date(`${label}T00:00:00`);
    if (Number.isNaN(d.getTime())) return null;
    d.setFullYear(d.getFullYear() - 1);
    return d.toISOString().slice(0, 10);
  }
  return null;
}

/* ------------------------------------------------------------------ *
 * The calculation
 * ------------------------------------------------------------------ */

const round4 = (n: number) => Number(n.toFixed(4));

/**
 * Apply a table calculation to a chart's (sorted) points. `null` values
 * in the input stay null in the output; a growth computation with a
 * zero or missing base yields null (never an invented number).
 */
export function applyTableCalc(
  points: AggregatePoint[],
  config: TableCalcConfig | null | undefined,
): TableCalcResult {
  const kind = config?.kind ?? "none";
  if (kind === "none" || points.length === 0) {
    return { points, presentation: "raw", missing: 0 };
  }

  const labels = points.map((p) => p.label);
  const values = points.map((p) => p.value);
  const out: (number | null)[] = new Array(points.length).fill(null);
  let missing = 0;

  const bump = (i: number, v: number | null) => {
    if (v === null || !Number.isFinite(v)) {
      missing += 1;
      out[i] = null;
    } else {
      out[i] = round4(v);
    }
  };

  switch (kind) {
    case "running-total": {
      let acc = null as number | null;
      values.forEach((v, i) => {
        if (v === null || !Number.isFinite(v)) {
          acc = null;
          missing += 1;
        } else {
          acc = (acc ?? 0) + v;
        }
        out[i] = acc === null ? null : round4(acc);
      });
      break;
    }

    case "moving-average":
    case "window-total": {
      const window = Math.max(2, Math.min(12, config?.window ?? 3));
      for (let i = 0; i < values.length; i += 1) {
        const slice: number[] = [];
        for (let j = Math.max(0, i - window + 1); j <= i; j += 1) {
          const v = values[j];
          if (typeof v === "number" && Number.isFinite(v)) slice.push(v);
        }
        if (slice.length === 0) {
          missing += 1;
          out[i] = null;
          continue;
        }
        const total = slice.reduce((acc, v) => acc + v, 0);
        bump(i, kind === "moving-average" ? total / slice.length : total);
      }
      break;
    }

    case "percent-of-total": {
      const total = values.reduce<number>((acc, v) => acc + (typeof v === "number" && Number.isFinite(v) ? v : 0), 0);
      for (let i = 0; i < values.length; i += 1) {
        const v = values[i];
        if (typeof v !== "number" || !Number.isFinite(v) || total === 0) {
          missing += 1;
          out[i] = null;
          continue;
        }
        bump(i, (v / total) * 100);
      }
      break;
    }

    case "yoy-growth": {
      const byLabel = new Map(labels.map((l, i) => [l, values[i]]));
      for (let i = 0; i < labels.length; i += 1) {
        const v = values[i];
        const priorLabel = yearAgoLabel(labels[i]);
        const prior = priorLabel === null ? null : byLabel.get(priorLabel) ?? null;
        if (typeof v !== "number" || !Number.isFinite(v) || prior === null || typeof prior !== "number" || prior === 0) {
          missing += 1;
          out[i] = null;
          continue;
        }
        bump(i, ((v - prior) / Math.abs(prior)) * 100);
      }
      break;
    }

    case "period-growth":
    case "diff-from-prev": {
      for (let i = 0; i < values.length; i += 1) {
        const v = values[i];
        const priorLabel = previousLabel(labels[i], i, labels);
        const prior = priorLabel === null ? null : (values[labels.indexOf(priorLabel)] ?? null);
        if (typeof v !== "number" || !Number.isFinite(v) || prior === null || typeof prior !== "number") {
          missing += 1;
          out[i] = null;
          continue;
        }
        if (kind === "period-growth") {
          if (prior === 0) {
            missing += 1;
            out[i] = null;
            continue;
          }
          bump(i, ((v - prior) / Math.abs(prior)) * 100);
        } else {
          bump(i, v - prior);
        }
      }
      break;
    }

    case "cumulative-growth": {
      const first = values.find((v) => typeof v === "number" && Number.isFinite(v)) ?? null;
      for (let i = 0; i < values.length; i += 1) {
        const v = values[i];
        if (typeof v !== "number" || !Number.isFinite(v) || first === null || first === 0) {
          missing += 1;
          out[i] = null;
          continue;
        }
        bump(i, ((v - first) / Math.abs(first)) * 100);
      }
      break;
    }

    case "rank":
    case "reverse-rank": {
      // rank against the whole axis: 1 = the largest value
      const indexed = values
        .map((v, i) => ({ v, i }))
        .filter(({ v }) => typeof v === "number" && Number.isFinite(v));
      const sorted = [...indexed].sort((a, b) => (b.v as number) - (a.v as number));
      sorted.forEach(({ i }, position) => {
        out[i] = kind === "rank" ? position + 1 : indexed.length - position;
      });
      values.forEach((v, i) => {
        if (typeof v !== "number" || !Number.isFinite(v)) {
          missing += 1;
          out[i] = null;
        }
      });
      break;
    }
  }

  const transformed = points.map((p, i) => ({ label: p.label, value: out[i] as number }));
  const presentation: TableCalcResult["presentation"] =
    kind === "percent-of-total" || kind === "yoy-growth" || kind === "period-growth" || kind === "cumulative-growth"
      ? "percent"
      : "raw";
  return { points: transformed, presentation, missing };
}

/**
 * Apply the same calculation to one series' values (aligned to the shared
 * point labels). Nulls flow through untouched.
 */
export function applyTableCalcToValues(
  values: (number | null)[],
  labels: string[],
  config: TableCalcConfig | null | undefined,
): (number | null)[] {
  const points = values.map((v, i) => ({ label: labels[i] ?? String(i), value: v ?? Number.NaN }));
  // NaN placeholders keep the alignment; the calculator treats them as missing
  const result = applyTableCalc(points, config);
  return result.points.map((p) => (Number.isNaN(p.value) ? null : p.value));
}

/** Short human label of a table calculation. */
export function tableCalcLabel(kind: TableCalcKind, window?: number): string {
  switch (kind) {
    case "none":
      return "None";
    case "running-total":
      return "Running total";
    case "moving-average":
      return `Moving average · ${window ?? 3}`;
    case "window-total":
      return `Window total · ${window ?? 3}`;
    case "percent-of-total":
      return "Percent of total";
    case "yoy-growth":
      return "Year-over-year growth";
    case "period-growth":
      return "Period-over-period growth";
    case "diff-from-prev":
      return "Difference from previous";
    case "cumulative-growth":
      return "Cumulative growth";
    case "rank":
      return "Rank (largest = 1)";
    case "reverse-rank":
      return "Rank (smallest = 1)";
  }
}

/** The choices the properties panel offers. */
export const TABLE_CALC_OPTIONS: { value: TableCalcKind; label: string }[] = [
  { value: "none", label: "None — raw values" },
  { value: "running-total", label: "Running total" },
  { value: "moving-average", label: "Moving average" },
  { value: "window-total", label: "Window total" },
  { value: "percent-of-total", label: "Percent of total" },
  { value: "yoy-growth", label: "Year-over-year growth" },
  { value: "period-growth", label: "Period-over-period growth" },
  { value: "diff-from-prev", label: "Difference from previous" },
  { value: "cumulative-growth", label: "Cumulative growth" },
  { value: "rank", label: "Rank (largest = 1)" },
  { value: "reverse-rank", label: "Rank (smallest = 1)" },
];
