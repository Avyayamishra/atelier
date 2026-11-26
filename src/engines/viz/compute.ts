/**
 * ATELIER — VISUALIZATION ENGINE · LIVE COMPUTE
 *
 * Phase 4's deterministic heart for hand-placed elements. A bound element
 * (KPI card, chart, table, filter) carries a binding; this module computes
 * its presentational spec — synchronously, from the dataset's rows, with
 * the active filter controls applied. No engine calls, no async, no AI:
 * change the measure, the aggregation or a filter and the numbers on the
 * board recompute deterministically on this device.
 *
 * PHASE 5 widened the encoding model: several measures at once, series
 * split by a colour column, confidence statistics for averages, a second
 * value axis and a scatter size encoding — still pure, still synchronous.
 *
 * PHASE 6 gives it analytical depth: every aggregation from SUM to
 * percentiles; calculated fields (formulas) as measures, evaluated per
 * window; a formula mode for KPI cards; and table calculations — running
 * totals, moving averages, share of total, year-over-year growth, ranks —
 * folded over the chart's own points after the aggregation. Everything
 * resolves through the dataset's transformation pipeline first, so a
 * prepared dataset is what the board sees.
 */

import type {
  AggregateOp,
  AggregatePoint,
  CalculatedField,
  CellValue,
  DateGrain,
  NumericPresentation,
} from "@/engines/data/types";
import { foldNumbers, distinctCount } from "@/engines/data/aggregate-utils";
import { runAggregateFormula } from "@/engines/data/formula";
import { resolveDataset } from "@/engines/data/resolve";
import type { DatasetRecord } from "@/lib/projects/types";
import type { ChartBinding, MetricBinding, TableBinding, FilterBinding } from "@/engines/editor/types";
import type { RowFilter } from "./filters";
import { rowFilterActive } from "./filters";
import { cachedColumnMap, cachedFilterRows } from "@/lib/perf/caches";
import type { TableCalcConfig } from "./table-calc";
import { applyTableCalc } from "./table-calc";
import type {
  ChartSpec,
  HeatmapMatrix,
  MetricNodeSpec,
  ScatterPoint,
  SeriesSpec,
  TableNodeSpec,
  TableColumnSpec,
} from "./types";

/* ------------------------------------------------------------------ *
 * Rows, filters, and column lookups
 * ------------------------------------------------------------------ */

// The row-filter contract lives in ./filters and is re-exported for the
// consumers that imported it from here in earlier phases.
export type { RowFilter } from "./filters";

interface ColumnRef {
  name: string;
  index: number;
  type: string;
  presentation?: NumericPresentation;
  currencySymbol?: string;
}

function columnMap(ds: DatasetRecord): Map<string, ColumnRef> {
  // Phase 12 — the memoised path; the fallback covers worker contexts
  // where the perf module is unavailable (it never is, but honesty is free).
  return cachedColumnMap(ds);
}

function ref(ds: DatasetRecord, name: string | null | undefined): ColumnRef | null {
  if (!name) return null;
  return columnMap(ds).get(name) ?? null;
}

function cellText(v: CellValue): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return v ? "true" : "false";
  return String(v);
}

/** The date-bearing prefix of a cell's text — "2025-03-15T10:00" → "2025-03-15". */
function dateText(text: string): string {
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : text;
}

/**
 * Rows passing every active filter whose field belongs to this dataset.
 * A filter may constrain by value list (OR within), an inclusive numeric
 * window, or an inclusive date window — phase 7's widened contract.
 *
 * Phase 9 exports it: the analyst's deterministic executor folds the same
 * filtered rows the charts see, so every conversational number agrees
 * with the board.
 */
export function filterRows(ds: DatasetRecord, filters: RowFilter[]): CellValue[][] {
  // Phase 12 — one filter pass is shared by every element on the page:
  // the (dataset, filters) pair is memoised, so a board of N charts scans
  // the grid once, not N times. Filter arrays are reference-stable per
  // page render; per-element variants simply miss the cache and compute.
  return cachedFilterRows(ds, filters, () => filterRowsUncached(ds, filters));
}

function filterRowsUncached(ds: DatasetRecord, filters: RowFilter[]): CellValue[][] {
  const map = columnMap(ds);
  const active: { index: number; filter: RowFilter }[] = [];
  for (const f of filters) {
    if (!rowFilterActive(f)) continue;
    const index = map.get(f.field)?.index ?? -1;
    if (index >= 0) active.push({ index, filter: f });
  }
  if (active.length === 0) return ds.rows;
  return ds.rows.filter((row) =>
    active.every(({ index, filter }) => {
      if (filter.values) {
        const text = cellText(row[index]);
        if (!filter.values.includes(text)) return false;
      }
      if (filter.min !== undefined || filter.max !== undefined) {
        const v = row[index];
        if (typeof v !== "number" || !Number.isFinite(v)) return false;
        if (filter.min !== undefined && v < filter.min) return false;
        if (filter.max !== undefined && v > filter.max) return false;
      }
      if (filter.from !== undefined || filter.to !== undefined) {
        const text = dateText(cellText(row[index]));
        if (!text) return false;
        if (filter.from !== undefined && text < filter.from) return false;
        if (filter.to !== undefined && text > filter.to) return false;
      }
      return true;
    }),
  );
}

/* ------------------------------------------------------------------ *
 * Metric sources — a column, or a calculated field's formula
 * ------------------------------------------------------------------ */

/**
 * What a chart measure can be: a plain numeric column (aggregated by the
 * binding's op) or a phase-6 calculated field whose formula carries its
 * own aggregation (SUM(Profit) / SUM(Sales) * 100) and is evaluated per
 * window of rows.
 */
interface MetricSource {
  name: string;
  /** the numeric column, when the measure is a plain column */
  column: ColumnRef | null;
  /** the aggregate formula, when the measure is a calculated field */
  formula: string | null;
  presentation?: NumericPresentation;
  currencySymbol?: string;
}

/** Look a measure name up as column or calculated field. */
function metricSource(ds: DatasetRecord, name: string | null | undefined): MetricSource | null {
  if (!name) return null;
  const resolved = resolveDataset(ds);
  const column = ref(resolved, name);
  if (column !== null) {
    return {
      name,
      column,
      formula: null,
      presentation: column.presentation,
      currencySymbol: column.currencySymbol,
    };
  }
  const field = (ds.calculatedFields ?? []).find((f) => f.name.toLowerCase() === name.toLowerCase());
  if (field && field.context === "aggregate") {
    return {
      name: field.name,
      column: null,
      formula: field.formula,
      presentation: field.presentation,
    };
  }
  // row-level calculated fields resolve as real columns through the pipeline
  return null;
}

/** Does the op need the raw per-bucket values (order statistics)? */
function needsCells(op: AggregateOp): boolean {
  return (
    op === "count-distinct" ||
    op === "median" ||
    op === "percentile" ||
    op === "stddev" ||
    op === "variance"
  );
}

/* ------------------------------------------------------------------ *
 * Group aggregation with date grain
 * ------------------------------------------------------------------ */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Bucket key of an ISO date label under a grain. */
export function grainKey(label: string, grain: DateGrain): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(label)) return label;
  const y = Number(label.slice(0, 4));
  const m = Number(label.slice(5, 7));
  switch (grain) {
    case "day":
      return label.slice(0, 10);
    case "week": {
      const d = new Date(`${label.slice(0, 10)}T00:00:00`);
      if (Number.isNaN(d.getTime())) return label.slice(0, 10);
      const monday = new Date(d);
      monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      return monday.toISOString().slice(0, 10);
    }
    case "month":
      return label.slice(0, 7);
    case "quarter":
      return `${y}-Q${Math.floor((m - 1) / 3) + 1}`;
    case "year":
      return String(y);
  }
}

/** Human label for a grain key — "2025-03" → "Mar 25". */
export function grainLabel(key: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(key)) {
    return `${MONTHS[Number(key.slice(5, 7)) - 1]} ${Number(key.slice(8, 10))}`;
  }
  if (/^\d{4}-\d{2}$/.test(key)) {
    return `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(2, 4)}`;
  }
  return key;
}

/** True when a column's values read as dates (its points follow the grain). */
function temporalColumn(column: ColumnRef, rows: CellValue[][]): boolean {
  return column.type === "date" || /^\d{4}/.test(cellText(rows[0]?.[column.index] ?? ""));
}

/** The bucket key of a row's dimension value under the active grain. */
function bucketLabel(raw: CellValue, temporal: boolean, grain: DateGrain | null | undefined): string {
  return temporal ? grainKey(typeof raw === "string" ? raw : cellText(raw), grain ?? "month") : cellText(raw);
}

/** One aggregation bucket: every row counts, finite metric values accumulate. */
interface BucketAcc {
  total: number;
  count: number;
  min: number;
  max: number;
  /** sum of squared finite values (confidence stats) */
  sumSq: number;
  /** rows carrying a finite metric value (confidence stats) */
  finite: number;
  /** phase 6 — raw metric cells, collected only when the op needs them */
  cells: CellValue[];
}

/** A fresh bucket accumulator. */
function emptyAcc(): BucketAcc {
  return { total: 0, count: 0, min: Infinity, max: -Infinity, sumSq: 0, finite: 0, cells: [] };
}

/** Fold one row into a bucket accumulator. */
function foldRow(acc: BucketAcc, metricIndex: number, row: CellValue[], keepCells: boolean): void {
  acc.count += 1;
  const v = metricIndex >= 0 ? row[metricIndex] : null;
  if (keepCells && metricIndex >= 0) acc.cells.push(v);
  if (typeof v === "number" && Number.isFinite(v)) {
    acc.total += v;
    acc.min = Math.min(acc.min, v);
    acc.max = Math.max(acc.max, v);
    acc.sumSq += v * v;
    acc.finite += 1;
  }
}

/** A bucket's value under an aggregation op over a plain column. */
function bucketValue(op: AggregateOp, acc: BucketAcc, metricIndex: number, percentileP: number): number {
  switch (op) {
    case "avg":
      return acc.count > 0 && metricIndex >= 0 ? acc.total / acc.count : 0;
    case "min":
      return acc.min === Infinity ? 0 : acc.min;
    case "max":
      return acc.max === -Infinity ? 0 : acc.max;
    case "count":
      return acc.count;
    case "count-distinct":
      return metricIndex >= 0 ? distinctCount(acc.cells) : acc.count;
    case "median":
    case "percentile":
    case "stddev":
    case "variance": {
      const value = foldNumbers(
        acc.cells.filter((c): c is number => typeof c === "number" && Number.isFinite(c)),
        op,
        percentileP,
      );
      return value ?? 0;
    }
    default:
      return metricIndex >= 0 ? acc.total : acc.count;
  }
}

/** Population standard deviation of a bucket's finite values (0 when empty). */
function sigmaOf(acc: BucketAcc | undefined): number {
  if (!acc || acc.finite === 0) return 0;
  const mean = acc.total / acc.finite;
  return Number(Math.sqrt(Math.max(0, acc.sumSq / acc.finite - mean * mean)).toFixed(4));
}

/** Confidence stats of one bucket (avg aggregation with a measure). */
interface BucketStats {
  sigma: number;
  count: number;
}

interface GroupResult {
  points: AggregatePoint[];
  /** true when the grouped column was a date (points sort by label) */
  temporal: boolean;
  /** phase 5 — per-bucket confidence stats, when averaging a measure */
  stats?: Map<string, BucketStats>;
}

function groupAggregate(
  ds: DatasetRecord,
  groupColumn: ColumnRef,
  metric: MetricSource | null,
  op: AggregateOp,
  grain: DateGrain | null | undefined,
  filters: RowFilter[],
  percentileP = 50,
): GroupResult {
  const resolved = resolveDataset(ds);
  const rows = filterRows(resolved, filters);
  const temporal = temporalColumn(groupColumn, rows);
  const metricIndex = metric?.column?.index ?? -1;
  const isFormula = metric !== null && metric.formula !== null;
  const keepCells = !isFormula && needsCells(op);
  const buckets = new Map<string, BucketAcc>();
  const bucketRows = isFormula ? new Map<string, CellValue[][]>() : null;

  for (const row of rows) {
    const label = bucketLabel(row[groupColumn.index], temporal, grain);
    if (!label) continue;
    const acc = buckets.get(label) ?? emptyAcc();
    foldRow(acc, metricIndex, row, keepCells);
    buckets.set(label, acc);
    if (bucketRows) {
      const list = bucketRows.get(label) ?? [];
      list.push(row);
      bucketRows.set(label, list);
    }
  }

  const points: AggregatePoint[] = [];
  const stats = !isFormula && op === "avg" && metricIndex >= 0 ? new Map<string, BucketStats>() : undefined;
  for (const [label, acc] of buckets) {
    let value: number;
    if (isFormula && bucketRows) {
      const window = bucketRows.get(label) ?? [];
      value = runAggregateFormula(metric!.formula!, resolved.columns, window) ?? 0;
    } else {
      value = bucketValue(op, acc, metricIndex, percentileP);
    }
    points.push({ label, value: Number(value.toFixed(4)) });
    if (stats) stats.set(label, { sigma: sigmaOf(acc), count: acc.finite });
  }

  if (temporal) {
    points.sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
  }
  return { points, temporal, stats };
}

function sortPoints(points: AggregatePoint[], mode: ChartBinding["sort"]): AggregatePoint[] {
  const sorted = [...points];
  switch (mode) {
    case "value-asc":
      sorted.sort((a, b) => a.value - b.value);
      break;
    case "label-asc":
      sorted.sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
      break;
    case "none":
      break;
    default:
      sorted.sort((a, b) => b.value - a.value);
  }
  return sorted;
}

/** Fold a long tail into "Others" for composition charts. */
function foldOthers(points: AggregatePoint[], keep: number): AggregatePoint[] {
  if (points.length <= keep) return points;
  const head = points.slice(0, keep);
  const rest = points.slice(keep).reduce((acc, p) => acc + p.value, 0);
  return [...head, { label: "Others", value: Number(rest.toFixed(4)) }];
}

/* ------------------------------------------------------------------ *
 * Phase 5 — series encodings (measures, colour splits, confidence)
 * ------------------------------------------------------------------ */

/** How many measures one chart may encode at once (series-capable kinds). */
const MAX_MEASURES = 4;
/** Colour values kept as their own series before folding into "Others". */
const MAX_COLOR_SERIES = 6;

/** Phase-5 encoding fields, spread into a series-capable chart's spec. */
interface SeriesExtras {
  series: SeriesSpec[];
  colorField?: string;
  stack: boolean;
  dualAxis?: boolean;
  y2Presentation?: NumericPresentation;
  y2CurrencySymbol?: string;
}

/** The binding's measures — deduped, capped at four, calculated fields included. */
function measureSources(ds: DatasetRecord, b: ChartBinding): MetricSource[] {
  const list = b.measures?.length ? b.measures : b.measure ? [b.measure] : [];
  const seen = new Set<string>();
  const sources: MetricSource[] = [];
  for (const name of list) {
    if (sources.length >= MAX_MEASURES) break;
    if (seen.has(name)) continue;
    const source = metricSource(ds, name);
    if (source === null || (source.column !== null && source.column.type !== "number" && source.formula === null)) {
      continue;
    }
    seen.add(name);
    sources.push(source);
  }
  return sources;
}

/** The phase-5 fields of a series-capable kind — a colour split, or one series per measure. */
function seriesExtras(
  ds: DatasetRecord,
  b: ChartBinding,
  dimension: ColumnRef,
  colorColumn: ColumnRef | null,
  measures: MetricSource[],
  points: AggregatePoint[],
  filters: RowFilter[],
): SeriesExtras {
  const counting = b.agg === "count" || measures.length === 0;
  if (colorColumn) {
    return {
      series: colorSeries(ds, b, dimension, colorColumn, counting ? null : measures[0], points, filters),
      colorField: colorColumn.name,
      stack: b.stack === true,
    };
  }
  const series = measureSeries(ds, b, dimension, measures, counting, points, filters);
  const dual = b.dualAxis === true && series.length >= 2;
  return {
    series,
    stack: b.stack === true,
    ...(dual
      ? {
          dualAxis: true,
          y2Presentation: measures[1]?.presentation,
          y2CurrencySymbol: measures[1]?.currencySymbol,
        }
      : {}),
  };
}

/** One series per bound measure, aligned to the kept category points. */
function measureSeries(
  ds: DatasetRecord,
  b: ChartBinding,
  dimension: ColumnRef,
  measures: MetricSource[],
  counting: boolean,
  points: AggregatePoint[],
  filters: RowFilter[],
): SeriesSpec[] {
  if (counting) {
    return [{ name: "Rows", values: points.map((p) => p.value), axis: 0 }];
  }
  const dual = b.dualAxis === true && measures.length >= 2;
  return measures.map((m, i) => {
    const { points: own, stats } = groupAggregate(
      ds,
      dimension,
      m,
      b.agg,
      b.dateGrain,
      filters,
      b.percentileP ?? 50,
    );
    const byLabel = new Map(own.map((p) => [p.label, p.value] as const));
    const series: SeriesSpec = {
      name: m.name,
      values: points.map((p) => byLabel.get(p.label) ?? null),
      axis: i >= 1 && dual ? 1 : 0,
      presentation: m.presentation,
      currencySymbol: m.currencySymbol,
    };
    if (b.agg === "avg" && stats && m.column !== null) {
      series.sigma = points.map((p) => stats.get(p.label)?.sigma ?? 0);
      series.count = points.map((p) => stats.get(p.label)?.count ?? 0);
    }
    return series;
  });
}

/** The "Others" buckets of one label — colour values beyond the kept six. */
function othersAccs(byColor: Map<string, BucketAcc> | undefined, tail: Set<string>): BucketAcc[] {
  if (byColor === undefined) return [];
  return [...byColor.entries()].filter(([color]) => tail.has(color)).map(([, acc]) => acc);
}

/** One series per colour value of the split column, aligned to the kept points. */
function colorSeries(
  ds: DatasetRecord,
  b: ChartBinding,
  dimension: ColumnRef,
  colorColumn: ColumnRef,
  primary: MetricSource | null,
  points: AggregatePoint[],
  filters: RowFilter[],
): SeriesSpec[] {
  const resolved = resolveDataset(ds);
  const rows = filterRows(resolved, filters);
  const temporal = temporalColumn(dimension, rows);
  const metricIndex = primary?.column?.index ?? -1;
  const isFormula = primary !== null && primary.formula !== null;
  const keepCells = !isFormula && needsCells(b.agg);
  const buckets = new Map<string, Map<string, BucketAcc>>();
  const bucketRows = isFormula ? new Map<string, Map<string, CellValue[][]>>() : null;

  for (const row of rows) {
    const label = bucketLabel(row[dimension.index], temporal, b.dateGrain);
    if (!label) continue;
    const color = cellText(row[colorColumn.index]);
    if (!color) continue;
    const byColor = buckets.get(label) ?? new Map<string, BucketAcc>();
    const acc = byColor.get(color) ?? emptyAcc();
    foldRow(acc, metricIndex, row, keepCells);
    byColor.set(color, acc);
    buckets.set(label, byColor);
    if (bucketRows) {
      const byColorRows = bucketRows.get(label) ?? new Map<string, CellValue[][]>();
      const list = byColorRows.get(color) ?? [];
      list.push(row);
      byColorRows.set(color, list);
      bucketRows.set(label, byColorRows);
    }
  }

  /** value of one bucket under the binding's op (formula or column). */
  const valueOf = (acc: BucketAcc, label: string, color: string): number => {
    if (isFormula && primary?.formula) {
      const window = bucketRows?.get(label)?.get(color) ?? [];
      return runAggregateFormula(primary.formula, resolved.columns, window) ?? 0;
    }
    return bucketValue(b.agg, acc, metricIndex, b.percentileP ?? 50);
  };

  // rank the colour values by their total of the aggregated primary measure
  const totals = new Map<string, number>();
  for (const [label, byColor] of buckets) {
    for (const [color, acc] of byColor) {
      totals.set(color, (totals.get(color) ?? 0) + valueOf(acc, label, color));
    }
  }
  const ranked = [...totals.entries()].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1));
  const head = ranked.slice(0, MAX_COLOR_SERIES).map(([color]) => color);
  const tail = new Set(ranked.slice(MAX_COLOR_SERIES).map(([color]) => color));
  const wantStats = b.agg === "avg" && metricIndex >= 0 && !isFormula;

  const series: SeriesSpec[] = head.map((color) => {
    const spec: SeriesSpec = {
      name: color,
      values: points.map((p) => {
        const acc = buckets.get(p.label)?.get(color);
        return acc === undefined ? null : Number(valueOf(acc, p.label, color).toFixed(4));
      }),
      axis: 0,
      presentation: primary?.presentation,
      currencySymbol: primary?.currencySymbol,
    };
    if (wantStats) {
      spec.sigma = points.map((p) => sigmaOf(buckets.get(p.label)?.get(color)));
      spec.count = points.map((p) => buckets.get(p.label)?.get(color)?.finite ?? 0);
    }
    return spec;
  });

  if (tail.size > 0) {
    const others: SeriesSpec = {
      name: "Others",
      values: points.map((p) => {
        const accs = othersAccs(buckets.get(p.label), tail);
        if (accs.length === 0) return null;
        if (isFormula && primary?.formula) {
          const windows = [...(bucketRows?.get(p.label) ?? [])]
            .filter(([color]) => tail.has(color))
            .flatMap(([, list]) => list);
          return Number((runAggregateFormula(primary.formula, resolved.columns, windows) ?? 0).toFixed(4));
        }
        return Number(accs.reduce((n, acc) => n + valueOf(acc, p.label, "Others"), 0).toFixed(4));
      }),
      axis: 0,
      presentation: primary?.presentation,
      currencySymbol: primary?.currencySymbol,
    };
    if (wantStats) {
      const sigmas: number[] = [];
      const counts: number[] = [];
      for (const p of points) {
        const pool = emptyAcc();
        for (const acc of othersAccs(buckets.get(p.label), tail)) {
          pool.total += acc.total;
          pool.sumSq += acc.sumSq;
          pool.finite += acc.finite;
        }
        sigmas.push(sigmaOf(pool));
        counts.push(pool.finite);
      }
      others.sigma = sigmas;
      others.count = counts;
    }
    series.push(others);
  }
  return series;
}

/* ------------------------------------------------------------------ *
 * Table calculations over the chart's own points
 * ------------------------------------------------------------------ */

/** What a chart looks like after its table calculation has folded it. */
interface CalcResult {
  points: AggregatePoint[];
  series?: SeriesSpec[];
  /** percent-producing calcs retint the axis presentation */
  percent: boolean;
  /** the dual-axis extras, threaded through unchanged */
  dualAxis?: boolean;
  y2Presentation?: NumericPresentation;
  y2CurrencySymbol?: string;
}

/**
 * Fold the binding's table calculation through the chart's own points
 * and every series. Each series transforms independently along the same
 * labels; null values stay null, percent-producing calcs become percent.
 */
function applyTableCalcToChart(
  points: AggregatePoint[],
  extras: SeriesExtras | null,
  calc: TableCalcConfig | null | undefined,
): CalcResult {
  if (!calc || calc.kind === "none" || points.length === 0) {
    return {
      points,
      series: extras?.series,
      percent: false,
      dualAxis: extras?.dualAxis,
      y2Presentation: extras?.y2Presentation,
      y2CurrencySymbol: extras?.y2CurrencySymbol,
    };
  }
  const result = applyTableCalc(points, calc);
  const series = extras?.series.map((s) => {
    // pseudo-points aligned to the shared labels: null reads as NaN
    const pseudo = points.map((p, i) => ({
      label: p.label,
      value: s.values[i] === null || s.values[i] === undefined ? Number.NaN : (s.values[i] as number),
    }));
    const folded = applyTableCalc(pseudo, calc).points;
    return {
      ...s,
      values: folded.map((p) => (Number.isNaN(p.value) ? null : p.value)),
      presentation: result.presentation === "percent" ? ("percent" as NumericPresentation) : s.presentation,
      currencySymbol: result.presentation === "percent" ? undefined : s.currencySymbol,
      // confidence statistics describe raw values — they stop applying
      sigma: result.presentation === "percent" ? undefined : s.sigma,
    };
  });
  return {
    points: result.points,
    series,
    percent: result.presentation === "percent",
    dualAxis: extras?.dualAxis,
    y2Presentation: extras?.y2Presentation,
    y2CurrencySymbol: extras?.y2CurrencySymbol,
  };
}

/* ------------------------------------------------------------------ *
 * Charts
 * ------------------------------------------------------------------ */

/** Does a chart binding have enough wired fields to compute? */
export function chartBindingComplete(b: ChartBinding | null | undefined): boolean {
  if (!b) return false;
  const list = b.measures?.length ? b.measures : b.measure ? [b.measure] : [];
  if (b.chartKind === "scatter") return Boolean((b.measure || list[0]) && b.xMeasure);
  if (b.chartKind === "heatmap") return Boolean(b.dimension && b.dimension2 && (b.measure || list[0]));
  if (b.agg !== "count" && list.length === 0) return false;
  if (b.chartKind !== "line" && b.chartKind !== "area" && !b.dimension) return false;
  if ((b.chartKind === "line" || b.chartKind === "area") && !b.dimension) return false;
  return true;
}

/** Evenly strided numeric pairs — deterministic coverage of the whole set (raw size when a third column is wired). */
function stridePairs(rows: CellValue[][], aIndex: number, bIndex: number, sizeIndex: number): ScatterPoint[] {
  const pairs: ScatterPoint[] = [];
  for (const row of rows) {
    const va = row[aIndex];
    const vb = row[bIndex];
    if (typeof va === "number" && Number.isFinite(va) && typeof vb === "number" && Number.isFinite(vb)) {
      if (sizeIndex >= 0) {
        const vs = row[sizeIndex];
        if (typeof vs === "number" && Number.isFinite(vs)) pairs.push({ x: va, y: vb, size: vs });
      } else {
        pairs.push({ x: va, y: vb });
      }
    }
  }
  const step = Math.max(1, Math.ceil(pairs.length / 600));
  if (step === 1) return pairs;
  const strided: ScatterPoint[] = [];
  for (let i = 0; i < pairs.length; i += step) strided.push(pairs[i]);
  return strided;
}

/** Linearly map each pair's raw size onto 4–18 (8 when the range is flat). */
function normalizeSizes(points: ScatterPoint[]): ScatterPoint[] {
  let min = Infinity;
  let max = -Infinity;
  let sized = 0;
  for (const p of points) {
    if (typeof p.size !== "number" || !Number.isFinite(p.size)) continue;
    min = Math.min(min, p.size);
    max = Math.max(max, p.size);
    sized += 1;
  }
  if (sized === 0) return points;
  const span = max - min;
  return points.map((p) => ({
    ...p,
    size: span > 0 && typeof p.size === "number" ? 4 + ((p.size - min) / span) * 14 : 8,
  }));
}

const HEAT_ROWS = 8;
const HEAT_COLS = 12;

function computeHeatmap(
  ds: DatasetRecord,
  b: ChartBinding,
  filters: RowFilter[],
): { matrix: HeatmapMatrix; temporal: boolean } {
  const resolved = resolveDataset(ds);
  const dimA = ref(resolved, b.dimension);
  const dimB = ref(resolved, b.dimension2);
  const metric = metricSource(ds, b.measure);
  const rows = filterRows(resolved, filters);
  const cells = new Map<string, number>();
  const rowTotals = new Map<string, number>();
  const colTotals = new Map<string, number>();

  const cellValue = (label: string, row: CellValue[]): number | null => {
    // a formula metric folds its whole formula over the (single-row) window
    if (metric?.formula) {
      return runAggregateFormula(metric.formula, resolved.columns, [row]);
    }
    if (metric?.column) {
      const v = row[metric.column.index];
      return typeof v === "number" && Number.isFinite(v) ? v : null;
    }
    return null;
  };

  if (dimA && dimB && metric) {
    for (const row of rows) {
      const a = cellText(row[dimA.index]);
      const bc = cellText(row[dimB.index]);
      const v = cellValue(`${a} ${bc}`, row);
      if (!a || !bc || v === null) continue;
      const key = `${a} ${bc}`;
      cells.set(key, (cells.get(key) ?? 0) + v);
      rowTotals.set(a, (rowTotals.get(a) ?? 0) + v);
      colTotals.set(bc, (colTotals.get(bc) ?? 0) + v);
    }
  }
  const rowKeys = [...rowTotals.entries()]
    .sort((x, y) => y[1] - x[1])
    .slice(0, HEAT_ROWS)
    .map(([k]) => k);
  const colKeys = [...colTotals.entries()]
    .sort((x, y) => y[1] - x[1])
    .slice(0, HEAT_COLS)
    .map(([k]) => k);
  const values = rowKeys.map((rk) =>
    colKeys.map((ck) => {
      const v = cells.get(`${rk} ${ck}`);
      return v === undefined ? Number.NaN : Number(v.toFixed(4));
    }),
  );
  return {
    matrix: { rows: rowKeys, cols: colKeys, values },
    temporal: false,
  };
}

/** Compute the live chart spec of a bound chart element. */
export function computeChartSpec(
  ds: DatasetRecord,
  b: ChartBinding,
  filters: RowFilter[],
): ChartSpec {
  const resolved = resolveDataset(ds);
  const metric = metricSource(ds, b.measure);
  const yPresentation = metric?.presentation;
  const yCurrencySymbol = metric?.currencySymbol;
  const measureName = b.measure ?? "Rows";
  const xMeasure = ref(resolved, b.xMeasure);

  if (b.chartKind === "scatter") {
    const rows = filterRows(resolved, filters);
    const sizeRef = b.sizeBy ? ref(resolved, b.sizeBy) : null;
    const sizeColumn = sizeRef !== null && sizeRef.type === "number" ? sizeRef : null;
    const sizeIndex = sizeColumn ? sizeColumn.index : -1;
    const yColumn = metric?.column ?? null;
    const xy = xMeasure && yColumn
      ? normalizeSizes(stridePairs(rows, xMeasure.index, yColumn.index, sizeIndex))
      : [];
    return {
      kind: "scatter",
      points: [],
      xy,
      xLabel: b.xMeasure ?? "X",
      yLabel: measureName,
      xPresentation: xMeasure?.presentation,
      xCurrencySymbol: xMeasure?.currencySymbol,
      yPresentation,
      yCurrencySymbol,
      showLegend: b.showLegend ?? false,
      showLabels: b.showLabels ?? false,
      ...(sizeColumn ? { sizeField: sizeColumn.name } : {}),
    };
  }

  if (b.chartKind === "heatmap") {
    const { matrix } = computeHeatmap(ds, b, filters);
    const dimA = ref(resolved, b.dimension);
    return {
      kind: "heatmap",
      points: [],
      matrix,
      xLabel: b.dimension2 ?? "",
      yLabel: dimA ? `${b.dimension} × ${b.dimension2}` : "",
      yPresentation,
      yCurrencySymbol,
      showLegend: b.showLegend ?? true,
      showLabels: false,
    };
  }

  const dimension = ref(resolved, b.dimension);
  if (!dimension) {
    return {
      kind: b.chartKind,
      points: [],
      xLabel: b.dimension ?? "",
      yLabel: measureName,
      yPresentation,
      yCurrencySymbol,
      showLegend: b.showLegend ?? false,
      showLabels: b.showLabels ?? true,
    };
  }

  // phase 5 — normalized measures and the colour-split column
  const measures = measureSources(ds, b);
  const primary = b.agg === "count" || measures.length === 0 ? null : measures[0];
  const seriesKind =
    b.chartKind === "bar" || b.chartKind === "line" || b.chartKind === "area" || b.chartKind === "hbar";
  const colorRef = seriesKind && b.colorBy && b.colorBy !== b.dimension ? ref(resolved, b.colorBy) : null;
  const colorColumn = colorRef !== null && colorRef.type === "text" ? colorRef : null;

  const { points, temporal } = groupAggregate(
    ds,
    dimension,
    primary,
    b.agg,
    b.dateGrain,
    filters,
    b.percentileP ?? 50,
  );
  const byValue = sortPoints(points, temporal ? "label-asc" : (b.sort ?? "value-desc"));

  switch (b.chartKind) {
    case "pie":
      return {
        kind: "pie",
        points: foldOthers(byValue, 8),
        xLabel: b.dimension ?? "",
        yLabel: measureName,
        yPresentation,
        yCurrencySymbol,
        showLegend: b.showLegend ?? true,
        showLabels: false,
      };
    case "donut":
      return {
        kind: "donut",
        points: foldOthers(byValue, 5),
        xLabel: b.dimension ?? "",
        yLabel: measureName,
        yPresentation,
        yCurrencySymbol,
        showLegend: b.showLegend ?? true,
        showLabels: false,
      };
    case "treemap":
      return {
        kind: "treemap",
        points: foldOthers(byValue, b.limit ?? 12),
        xLabel: b.dimension ?? "",
        yLabel: measureName,
        yPresentation,
        yCurrencySymbol,
        showLegend: b.showLegend ?? false,
        showLabels: b.showLabels ?? false,
      };
    case "hbar": {
      const shown = byValue.slice(0, b.limit ?? 10);
      const calc = applyTableCalcToChart(
        shown,
        seriesExtras(ds, b, dimension, colorColumn, measures, shown, filters),
        b.tableCalc,
      );
      return {
        kind: "hbar",
        points: calc.points,
        xLabel: b.dimension ?? "",
        yLabel: measureName,
        yPresentation: calc.percent ? "percent" : yPresentation,
        yCurrencySymbol: calc.percent ? undefined : yCurrencySymbol,
        showLegend: b.showLegend ?? false,
        showLabels: b.showLabels ?? true,
        series: calc.series,
        colorField: colorColumn?.name,
        stack: b.stack === true,
        ...(calc.dualAxis
          ? { dualAxis: true, y2Presentation: calc.y2Presentation, y2CurrencySymbol: calc.y2CurrencySymbol }
          : {}),
      };
    }
    case "line":
    case "area": {
      const shown = byValue.slice(0, 400);
      const calc = applyTableCalcToChart(
        shown,
        seriesExtras(ds, b, dimension, colorColumn, measures, shown, filters),
        b.tableCalc,
      );
      return {
        kind: b.chartKind,
        points: calc.points,
        xLabel: b.dimension ?? "",
        yLabel: measureName,
        yPresentation: calc.percent ? "percent" : yPresentation,
        yCurrencySymbol: calc.percent ? undefined : yCurrencySymbol,
        showLegend: b.showLegend ?? false,
        showLabels: false,
        series: calc.series,
        colorField: colorColumn?.name,
        stack: b.stack === true,
        ...(calc.dualAxis
          ? { dualAxis: true, y2Presentation: calc.y2Presentation, y2CurrencySymbol: calc.y2CurrencySymbol }
          : {}),
      };
    }
    default: {
      const shown = byValue.slice(0, b.limit ?? 12);
      const calc = applyTableCalcToChart(
        shown,
        seriesExtras(ds, b, dimension, colorColumn, measures, shown, filters),
        b.tableCalc,
      );
      return {
        kind: "bar",
        points: calc.points,
        xLabel: b.dimension ?? "",
        yLabel: measureName,
        yPresentation: calc.percent ? "percent" : yPresentation,
        yCurrencySymbol: calc.percent ? undefined : yCurrencySymbol,
        showLegend: b.showLegend ?? false,
        showLabels: b.showLabels ?? true,
        series: calc.series,
        colorField: colorColumn?.name,
        stack: b.stack === true,
        ...(calc.dualAxis
          ? { dualAxis: true, y2Presentation: calc.y2Presentation, y2CurrencySymbol: calc.y2CurrencySymbol }
          : {}),
      };
    }
  }
}

/* ------------------------------------------------------------------ *
 * KPI cards
 * ------------------------------------------------------------------ */

export interface MetricView {
  value: number | null;
  presentation?: NumericPresentation;
  currencySymbol?: string;
  formula: string;
  /** quiet caption under the figure */
  caption?: string;
  /** sparkline points (oldest → latest), when a date field is bound */
  trend?: AggregatePoint[];
  /** period-over-period change, when computable */
  comparison?: { pct: number; fromLabel: string; toLabel: string; grain: DateGrain };
}

const GRAIN_NOUN: Record<DateGrain, string> = {
  day: "day",
  week: "week",
  month: "month",
  quarter: "quarter",
  year: "year",
};

/** Compute the live headline figure of a bound KPI element. */
export function computeMetric(
  ds: DatasetRecord,
  b: MetricBinding,
  filters: RowFilter[],
): MetricView {
  const resolved = resolveDataset(ds);
  const rows = filterRows(resolved, filters);

  // phase 6 — formula mode: the field IS the aggregation.
  if (b.mode === "formula" && b.formula) {
    const value = runAggregateFormula(b.formula, resolved.columns, rows);
    return {
      value: value === null ? null : Number(value.toFixed(4)),
      formula: b.formula,
      caption: `${rows.length.toLocaleString()} rows folded`,
    };
  }

  if (b.mode === "derived") {
    const num = ref(resolved, b.numerator);
    const den = ref(resolved, b.denominator);
    let value: number | null = null;
    let formula = "— ÷ —";
    if (num && den) {
      let sumN = 0;
      let sumD = 0;
      let counted = 0;
      for (const row of rows) {
        const vn = row[num.index];
        const vd = row[den.index];
        if (typeof vn === "number" && Number.isFinite(vn) && typeof vd === "number" && Number.isFinite(vd)) {
          sumN += vn;
          sumD += vd;
          counted += 1;
        }
      }
      if (sumD !== 0) value = Number(((sumN / sumD) * 100).toFixed(2));
      formula = `${b.numerator} ÷ ${b.denominator}`;
      return {
        value,
        presentation: "percent",
        formula,
        caption: `${counted.toLocaleString()} complete rows`,
      };
    }
    return { value: null, presentation: "percent", formula };
  }

  if (b.mode === "count" || !b.field) {
    return {
      value: rows.length,
      presentation: "integer",
      formula: "COUNT rows",
    };
  }

  const field = ref(resolved, b.field);
  const calculated = metricSource(ds, b.field);
  if (!field && !calculated) return { value: null, formula: b.field };
  const agg = b.agg ?? "sum";
  const label = b.field;
  let value: number | null = null;

  // a calculated field measure ignores the op — its formula aggregates itself
  if (calculated?.formula) {
    value = runAggregateFormula(calculated.formula, resolved.columns, rows);
    if (value !== null) value = Number(value.toFixed(4));
  } else if (agg === "count-distinct") {
    const seen = new Set<string>();
    const index = field?.index ?? -1;
    for (const row of rows) {
      const v = index >= 0 ? row[index] : null;
      if (v !== null && v !== undefined) seen.add(cellText(v));
    }
    value = seen.size;
  } else if (field) {
    const cells = rows.map((row) => row[field.index]);
    const numbers = cells.filter(
      (c): c is number => typeof c === "number" && Number.isFinite(c),
    );
    switch (agg) {
      case "sum":
        value = numbers.length > 0 ? numbers.reduce((acc, x) => acc + x, 0) : 0;
        break;
      case "avg":
        value = numbers.length > 0 ? numbers.reduce((acc, x) => acc + x, 0) / numbers.length : null;
        break;
      case "min":
        value = numbers.length > 0 ? Math.min(...numbers) : null;
        break;
      case "max":
        value = numbers.length > 0 ? Math.max(...numbers) : null;
        break;
      case "median":
      case "stddev":
      case "variance":
      case "percentile":
        value = foldNumbers(numbers, agg, b.percentileP ?? 50);
        break;
      default:
        value = null;
    }
    if (value !== null) value = Number(value.toFixed(4));
  }

  const pLabel = agg === "percentile" ? `P${Math.round(b.percentileP ?? 50)}` : agg.toUpperCase();
  const formula = `${pLabel}(${label})`;
  const view: MetricView = {
    value,
    presentation: field?.presentation ?? calculated?.presentation,
    currencySymbol: field?.currencySymbol,
    formula,
  };

  // Sparkline + period comparison when a date field is wired.
  const dateField = ref(resolved, b.dateField);
  if (dateField && agg !== "count-distinct" && calculated?.formula === null) {
    const grain = b.dateGrain ?? "month";
    const source: MetricSource | null = calculated
      ? { name: label, column: field, formula: null }
      : field
        ? { name: label, column: field, formula: null }
        : null;
    const { points } = groupAggregate(
      ds,
      dateField,
      source,
      agg as AggregateOp,
      grain,
      filters,
      b.percentileP ?? 50,
    );
    if (points.length >= 2) {
      view.trend = points.slice(-24);
      const last = points[points.length - 1];
      const prev = points[points.length - 2];
      if (prev.value !== 0 && Number.isFinite(prev.value) && Number.isFinite(last.value)) {
        view.comparison = {
          pct: Number((((last.value - prev.value) / Math.abs(prev.value)) * 100).toFixed(1)),
          fromLabel: grainLabel(prev.label),
          toLabel: grainLabel(last.label),
          grain,
        };
      }
    }
    view.caption = `${points.length} ${GRAIN_NOUN[grain]} periods`;
  }

  return view;
}

/* ------------------------------------------------------------------ *
 * Tables
 * ------------------------------------------------------------------ */

export function computeTableSpec(
  ds: DatasetRecord,
  b: TableBinding,
  filters: RowFilter[],
): TableNodeSpec {
  const resolved = resolveDataset(ds);
  const dimension = ref(resolved, b.dimension);
  const sources = b.measures.map((m) => metricSource(ds, m)).filter((s): s is MetricSource => s !== null);
  const perMeasure = sources.map((m) => {
    if (!dimension) return [] as AggregatePoint[];
    const { points } = groupAggregate(ds, dimension, m, b.agg, null, filters);
    return sortPoints(points, "value-desc");
  });
  const primary = perMeasure[0] ?? [];
  const primaryTotal = primary.reduce((acc, p) => acc + p.value, 0);
  const maps = perMeasure.map((pts) => new Map(pts.map((p) => [p.label, p.value] as const)));

  const columns: TableColumnSpec[] = [
    { name: b.dimension, align: "left" },
    ...sources.map((m) => ({
      name: m.name,
      presentation: m.presentation,
      currencySymbol: m.currencySymbol,
      align: "right" as const,
    })),
  ];
  if (b.showShare !== false && sources.length > 0) {
    columns.push({ name: "Share", presentation: "percent" as NumericPresentation, align: "right" as const });
  }

  const rows = primary.slice(0, b.limit).map((p) => {
    const cells: (number | string | null)[] = [p.label];
    for (const map of maps) cells.push(map.get(p.label) ?? null);
    if (b.showShare !== false && sources.length > 0 && primaryTotal > 0) {
      cells.push(Number(((p.value / primaryTotal) * 100).toFixed(1)));
    }
    return cells;
  });

  return { columns, rows };
}

/* ------------------------------------------------------------------ *
 * Filter controls
 * ------------------------------------------------------------------ */

/** The values a filter control offers — top by frequency, capped, with
 * the other active filters cascaded in (options reflect the board's state). */
export function computeFilterValues(
  ds: DatasetRecord,
  b: FilterBinding,
  filters: RowFilter[] = [],
): string[] {
  const resolved = resolveDataset(ds);
  const field = ref(resolved, b.field);
  if (!field) return [];
  const rows = filterRows(resolved, filters.filter((f) => f.field !== b.field));
  const counts = new Map<string, number>();
  for (const row of rows) {
    const v = row[field.index];
    if (v === null || v === undefined || v === "") continue;
    const text = cellText(v);
    counts.set(text, (counts.get(text) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b2) => b2[1] - a[1] || (a[0] < b2[0] ? -1 : 1))
    .slice(0, 16)
    .map(([k]) => k);
}

/** The numeric span a range slider rides over — the field's live min/max. */
export function computeFilterBounds(
  ds: DatasetRecord,
  b: FilterBinding,
  filters: RowFilter[] = [],
): { min: number; max: number } | null {
  const resolved = resolveDataset(ds);
  const field = ref(resolved, b.field);
  if (!field) return null;
  const rows = filterRows(resolved, filters.filter((f) => f.field !== b.field));
  let min = Infinity;
  let max = -Infinity;
  for (const row of rows) {
    const v = row[field.index];
    if (typeof v === "number" && Number.isFinite(v)) {
      min = Math.min(min, v);
      max = Math.max(max, v);
    }
  }
  return Number.isFinite(min) ? { min, max } : null;
}

/** The date span a date-range control rides over — ISO yyyy-mm-dd endpoints. */
export function computeDateBounds(
  ds: DatasetRecord,
  b: FilterBinding,
  filters: RowFilter[] = [],
): { min: string; max: string } | null {
  const resolved = resolveDataset(ds);
  const field = ref(resolved, b.field);
  if (!field) return null;
  const rows = filterRows(resolved, filters.filter((f) => f.field !== b.field));
  let min: string | null = null;
  let max: string | null = null;
  for (const row of rows) {
    const text = cellText(row[field.index]);
    if (/^\d{4}-\d{2}-\d{2}/.test(text)) {
      const date = text.slice(0, 10);
      if (min === null || date < min) min = date;
      if (max === null || date > max) max = date;
    }
  }
  return min !== null && max !== null ? { min, max } : null;
}

/**
 * The rows behind one bound element — phase 7's drill-through. The
 * columns dress themselves with the presentation the profile carries.
 */
export function computeUnderlyingRows(
  ds: DatasetRecord,
  filters: RowFilter[],
  limit = 300,
): { columns: { name: string; presentation?: NumericPresentation; currencySymbol?: string; align: "left" | "right" }[]; rows: CellValue[][]; total: number } {
  const resolved = resolveDataset(ds);
  const rows = filterRows(resolved, filters);
  const map = columnMap(ds);
  const columns = resolved.columns.map((col) => {
    const r = map.get(col.name);
    return {
      name: col.name,
      presentation: r?.presentation,
      currencySymbol: r?.currencySymbol,
      align: col.type === "number" ? ("right" as const) : ("left" as const),
    };
  });
  return { columns, rows: rows.slice(0, limit), total: rows.length };
}
