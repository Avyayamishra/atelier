/**
 * ATELIER — THE ANALYST · DETERMINISTIC EXECUTOR
 *
 * The house rule of phase 9: the language model plans and phrases; THIS
 * module computes. A structured plan (from /api/assistant/plan or the
 * local fallback router) is validated against the dataset's real columns,
 * repaired where it drifted, and executed through the very same compute
 * pipeline the dashboard's charts use — computeChartSpec, computeMetric,
 * filterRows — so every conversational number agrees with the board.
 *
 * Nothing here invents a number: each fact carries values folded from the
 * filtered rows of the resolved dataset. Facts are capped before they
 * ever travel to the phrasing route.
 */

import { computeChartSpec, computeMetric, filterRows, grainKey } from "@/engines/viz/compute";
import { resolveDataset } from "@/engines/data";
import { aggregateLabel, numericValues, quantileOf, foldNumbers } from "@/engines/data/aggregate-utils";
import type {
  AggregateOp,
  CellValue,
  DateGrain,
  NumericPresentation,
} from "@/engines/data/types";
import type { DatasetRecord } from "@/lib/projects/types";
import type { RowFilter } from "@/engines/viz/filters";
import type { ChartBinding } from "@/engines/editor/types";
import type { ChartSpec } from "@/engines/viz/types";
import type {
  AssistantChartSpec,
  AssistantFactDto,
  AssistantPlanDto,
  AssistantPlanOp,
  FactPoint,
} from "@/lib/ai/types";
import type { ExecutedChart, ExecutedPlan } from "./types";

/* ------------------------------------------------------------------ *
 * Vocabulary & caps
 * ------------------------------------------------------------------ */

const AGG_OPS: AggregateOp[] = [
  "sum",
  "avg",
  "count",
  "count-distinct",
  "min",
  "max",
  "median",
  "stddev",
  "variance",
  "percentile",
];

const GRAINS: DateGrain[] = ["day", "week", "month", "quarter", "year"];

const CHART_KINDS: ChartBinding["chartKind"][] = [
  "bar",
  "line",
  "area",
  "pie",
  "donut",
  "hbar",
  "scatter",
  "heatmap",
  "treemap",
];

const MAX_OPS = 3;
const POINTS_CAP = 12;
const TREND_CAP = 24;
const MOVERS_CAP = 6;
const ANOMALY_CAP = 6;
const Z_THRESHOLD = 2.5;
/** a temporal series shorter than this is too short to z-score */
const MIN_ZSERIES = 6;

/* ------------------------------------------------------------------ *
 * Column resolution (the anti-hallucination gate)
 * ------------------------------------------------------------------ */

interface ColRef {
  name: string;
  index: number;
  type: string;
  presentation?: NumericPresentation;
  currencySymbol?: string;
}

function columnRefs(ds: DatasetRecord): ColRef[] {
  return ds.columns.map((col, index) => {
    const profile = ds.profile.columns[index];
    return {
      name: col.name,
      index,
      type: col.type,
      presentation: profile?.presentation ?? col.presentation,
      currencySymbol: profile?.currencySymbol ?? col.currencySymbol,
    };
  });
}

/** Exact, then case-insensitive lookup of a column in the resolved view. */
function findColumn(ds: DatasetRecord, name: string | undefined | null): ColRef | null {
  if (!name) return null;
  const refs = columnRefs(ds);
  const exact = refs.find((c) => c.name === name);
  if (exact) return exact;
  const lower = name.trim().toLowerCase();
  return refs.find((c) => c.name.toLowerCase() === lower) ?? null;
}

/** Is the name usable as a measure: numeric column, or a calculated field? */
function measureUsable(ds: DatasetRecord, name: string | undefined | null): boolean {
  if (!name) return false;
  const column = findColumn(ds, name);
  if (column && column.type === "number") return true;
  const field = (ds.calculatedFields ?? []).find(
    (f) => f.name.toLowerCase() === name.toLowerCase(),
  );
  return field !== undefined;
}

function intelligenceOf(ds: DatasetRecord) {
  return resolveDataset(ds).intelligence;
}

/** A dimension worth grouping by: narrow-cardinality categories first. */
function pickDimension(ds: DatasetRecord): string | null {
  const report = intelligenceOf(ds);
  const profile = new Map(ds.profile.columns.map((c) => [c.name, c]));
  const candidates = [...report.dimensions, ...report.geography];
  const narrow = candidates.find((d) => {
    const distinct = profile.get(d)?.distinct ?? 0;
    return distinct >= 2 && distinct <= 12;
  });
  return narrow ?? candidates[0] ?? null;
}

function pickMeasure(ds: DatasetRecord): string | null {
  return intelligenceOf(ds).measures[0] ?? null;
}

function pickDate(ds: DatasetRecord): string | null {
  return intelligenceOf(ds).dateColumns[0] ?? null;
}

function pickGrain(ds: DatasetRecord): DateGrain {
  return intelligenceOf(ds).dateGrain?.grain ?? "month";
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

/** True when a column's values read as dates. */
function temporalColumn(col: ColRef, rows: CellValue[][]): boolean {
  return col.type === "date" || /^\d{4}/.test(cellText(rows[0]?.[col.index] ?? ""));
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

const MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * An unambiguous display label for a time bucket — "21 Nov 2026",
 * "Nov 2026", "Q3 2026", "2026". The chart axis may abbreviate
 * ("Nov 21"), but facts travel to the phrasing model and must never
 * read like a different date than they are.
 */
export function bucketDisplay(key: string, grain: DateGrain): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(key)) {
    const y = key.slice(0, 4);
    const m = Number(key.slice(5, 7));
    const d = Number(key.slice(8, 10));
    return grain === "week" ? `${d} ${MONTH_ABBR[m - 1]} ${y} (week)` : `${d} ${MONTH_ABBR[m - 1]} ${y}`;
  }
  if (/^\d{4}-\d{2}$/.test(key)) {
    return `${MONTH_ABBR[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
  }
  if (/^\d{4}-Q[1-4]$/.test(key)) {
    return `Q${key.slice(6)} ${key.slice(0, 4)}`;
  }
  return key;
}

/* ------------------------------------------------------------------ *
 * Shared series computation — the same pipeline charts use
 * ------------------------------------------------------------------ */

/** Group-and-aggregate a measure by a date column (label-ascending points). */
function temporalSeries(
  ds: DatasetRecord,
  dateField: string,
  grain: DateGrain,
  measure: string | null,
  agg: AggregateOp,
  filters: RowFilter[],
): FactPoint[] {
  const binding: ChartBinding = {
    datasetId: ds.id,
    chartKind: "line",
    dimension: dateField,
    dateGrain: grain,
    measure,
    agg,
    sort: "label-asc",
  };
  const spec = computeChartSpec(ds, binding, filters);
  return spec.points.map((p) => ({ label: p.label, value: Number(p.value.toFixed(4)) }));
}

/** Group-and-aggregate a measure by a dimension (value-ranked points). */
function categoricalSeries(
  ds: DatasetRecord,
  dimension: string,
  measure: string | null,
  agg: AggregateOp,
  filters: RowFilter[],
): FactPoint[] {
  const binding: ChartBinding = {
    datasetId: ds.id,
    chartKind: "bar",
    dimension,
    dateGrain: null,
    measure,
    agg,
    limit: 200,
    sort: "value-desc",
  };
  const spec = computeChartSpec(ds, binding, filters);
  return spec.points.map((p) => ({ label: p.label, value: Number(p.value.toFixed(4)) }));
}

/** The measure's presentation, when it resolves to a plain numeric column. */
function presentationOf(ds: DatasetRecord, measure: string | null): {
  presentation?: NumericPresentation;
  currencySymbol?: string;
} {
  if (!measure) return {};
  const resolved = resolveDataset(ds);
  const col = findColumn(resolved, measure);
  if (col && col.type === "number") {
    return { presentation: col.presentation, currencySymbol: col.currencySymbol };
  }
  const field = (ds.calculatedFields ?? []).find(
    (f) => f.name.toLowerCase() === measure.toLowerCase(),
  );
  return { presentation: field?.presentation };
}

/* ------------------------------------------------------------------ *
 * Deterministic statistics (one definition, locally)
 * ------------------------------------------------------------------ */

/** Pearson correlation over rows where both columns are finite. */
function pearson(rows: CellValue[][], aIndex: number, bIndex: number): { r: number; n: number } | null {
  let n = 0;
  let sa = 0;
  let sb = 0;
  let saa = 0;
  let sbb = 0;
  let sab = 0;
  for (const row of rows) {
    const x = row[aIndex];
    const y = row[bIndex];
    if (typeof x !== "number" || !Number.isFinite(x)) continue;
    if (typeof y !== "number" || !Number.isFinite(y)) continue;
    n += 1;
    sa += x;
    sb += y;
    saa += x * x;
    sbb += y * y;
    sab += x * y;
  }
  if (n < 3) return null;
  const cov = sab / n - (sa / n) * (sb / n);
  const va = saa / n - (sa / n) * (sa / n);
  const vb = sbb / n - (sb / n) * (sb / n);
  if (va <= 0 || vb <= 0) return null;
  return { r: Number((cov / Math.sqrt(va * vb)).toFixed(3)), n };
}

/** z-score anomalies of a labelled series (population statistics). */
function zScoreAnomalies(points: FactPoint[]): {
  anomalies: { label: string; value: number; z: number }[];
  baseline: number;
} {
  if (points.length < MIN_ZSERIES) return { anomalies: [], baseline: Number.NaN };
  const values = points.map((p) => p.value);
  const mean = values.reduce((acc, x) => acc + x, 0) / values.length;
  const variance = values.reduce((acc, x) => acc + (x - mean) * (x - mean), 0) / values.length;
  const sigma = Math.sqrt(variance);
  if (sigma === 0 || !Number.isFinite(sigma)) return { anomalies: [], baseline: round2(mean) };
  const anomalies = points
    .map((p) => ({ label: p.label, value: p.value, z: Number(((p.value - mean) / sigma).toFixed(2)) }))
    .filter((a) => Math.abs(a.z) >= Z_THRESHOLD)
    .sort((a, b) => Math.abs(b.z) - Math.abs(a.z))
    .slice(0, ANOMALY_CAP);
  return { anomalies, baseline: round2(mean) };
}

/** IQR-fence outliers of a numeric column (robust score = (v − median)/IQR). */
function iqrOutliers(values: number[]): {
  outliers: { value: number; score: number }[];
  median: number;
} {
  if (values.length < 8) return { outliers: [], median: Number.NaN };
  const sorted = [...values].sort((a, b) => a - b);
  const q1 = quantileOf(sorted, 0.25) ?? 0;
  const q3 = quantileOf(sorted, 0.75) ?? 0;
  const median = quantileOf(sorted, 0.5) ?? 0;
  const iqr = q3 - q1;
  if (iqr <= 0) return { outliers: [], median };
  const lo = q1 - 1.5 * iqr;
  const hi = q3 + 1.5 * iqr;
  const outliers = values
    .filter((v) => v < lo || v > hi)
    .map((v) => ({ value: v, score: Number(((v - median) / iqr).toFixed(2)) }))
    .sort((a, b) => Math.abs(b.score) - Math.abs(a.score))
    .slice(0, ANOMALY_CAP);
  return { outliers, median };
}

/* ------------------------------------------------------------------ *
 * Contribution — the "why did it change" fold
 * ------------------------------------------------------------------ */

/**
 * Per-dimension-value change of a measure between the two most recent
 * time buckets — the honest answer to "why did it decline?".
 */
function contributionFold(
  resolved: DatasetRecord,
  rows: CellValue[][],
  dateCol: ColRef,
  dimensionCol: ColRef,
  measureCol: ColRef,
  grain: DateGrain,
): { fromLabel: string; toLabel: string; movers: { name: string; from: number; to: number; delta: number; deltaPct?: number }[]; totalDelta: number } | null {
  // bucket key per row (skip rows whose date cell is not ISO-ish)
  const buckets = new Set<string>();
  const keys: (string | null)[] = new Array(rows.length).fill(null);
  for (let i = 0; i < rows.length; i += 1) {
    const raw = cellText(rows[i][dateCol.index]);
    if (!/^\d{4}-\d{2}-\d{2}/.test(raw)) continue;
    const key = grainKey(raw, grain);
    keys[i] = key;
    buckets.add(key);
  }
  const ordered = [...buckets].sort();
  if (ordered.length < 2) return null;
  const current = ordered[ordered.length - 1];
  const previous = ordered[ordered.length - 2];

  type Acc = { from: number; to: number };
  const perValue = new Map<string, Acc>();
  for (let i = 0; i < rows.length; i += 1) {
    const key = keys[i];
    if (key !== current && key !== previous) continue;
    const value = cellText(rows[i][dimensionCol.index]);
    if (!value) continue;
    const cell = rows[i][measureCol.index];
    if (typeof cell !== "number" || !Number.isFinite(cell)) continue;
    let acc = perValue.get(value);
    if (!acc) {
      acc = { from: 0, to: 0 };
      perValue.set(value, acc);
    }
    if (key === current) acc.to += cell;
    else acc.from += cell;
  }

  const movers = [...perValue.entries()]
    .map(([name, acc]) => ({
      name,
      from: round2(acc.from),
      to: round2(acc.to),
      delta: round2(acc.to - acc.from),
      deltaPct: acc.from !== 0 ? round2(((acc.to - acc.from) / Math.abs(acc.from)) * 100) : undefined,
    }))
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, MOVERS_CAP);

  const totalDelta = Number(
    ([...perValue.values()].reduce((acc, a) => acc + (a.to - a.from), 0)).toFixed(2),
  );

  return {
    fromLabel: bucketDisplay(previous, grain),
    toLabel: bucketDisplay(current, grain),
    movers,
    totalDelta,
  };
}

/* ------------------------------------------------------------------ *
 * Single-op execution
 * ------------------------------------------------------------------ */

interface OpContext {
  ds: DatasetRecord;
  filters: RowFilter[];
  notes: string[];
}

function executeMetricOp(ctx: OpContext, op: AssistantPlanOp): AssistantFactDto | null {
  const measure = measureUsable(ctx.ds, op.measure) ? op.measure : pickMeasure(ctx.ds);
  const agg = AGG_OPS.includes(op.agg as AggregateOp) ? (op.agg as AggregateOp) : "sum";
  const view = computeMetric(
    ctx.ds,
    {
      datasetId: ctx.ds.id,
      mode: measure ? "measure" : "count",
      field: measure,
      agg,
    },
    ctx.filters,
  );
  const presentation = presentationOf(ctx.ds, measure);
  return {
    kind: "metric",
    label: measure ? `${aggregateLabel(agg)} of ${measure}` : "Row count",
    value: view.value ?? 0,
    ...presentation,
    sub: `${filterRows(resolveDataset(ctx.ds), ctx.filters).length.toLocaleString()} rows folded`,
  };
}

function executeAggregateOp(ctx: OpContext, op: AssistantPlanOp, direction?: "top" | "bottom", n?: number): AssistantFactDto | null {
  let dimension = findColumn(ctx.ds, op.dimension)?.type === "number" ? null : op.dimension;
  if (!dimension || !findColumn(ctx.ds, dimension)) dimension = pickDimension(ctx.ds);
  if (!dimension) {
    ctx.notes.push("No dimension column to group by — the aggregate step was skipped.");
    return null;
  }
  const measure = measureUsable(ctx.ds, op.measure) ? op.measure : pickMeasure(ctx.ds);
  const agg = AGG_OPS.includes(op.agg as AggregateOp) ? (op.agg as AggregateOp) : "sum";
  const all = categoricalSeries(ctx.ds, dimension, measure, agg, ctx.filters);
  if (all.length === 0) {
    ctx.notes.push(`“${dimension}” produced no groups — the aggregate step was skipped.`);
    return null;
  }
  const total = all.reduce((acc, p) => acc + p.value, 0);
  const ranked = direction === "bottom" ? [...all].sort((a, b) => a.value - b.value) : all;
  const shown = ranked.slice(0, Math.max(1, Math.min(POINTS_CAP, n ?? POINTS_CAP)));
  const presentation = presentationOf(ctx.ds, measure);
  const kind = direction === "bottom" ? `bottom ${shown.length}` : `top ${shown.length}`;
  return {
    kind: "points",
    label: measure ? `${measure} by ${dimension}` : `${dimension} counts`,
    dimension,
    measure: measure ?? "rows",
    agg,
    ...presentation,
    points: shown,
    topShare: total > 0 ? round2(shown[0].value / total) : undefined,
    note: `${kind} of ${all.length.toLocaleString()} ${all.length === 1 ? "value" : "values"}${total > 0 ? ` · total ${Number(total.toFixed(2)).toLocaleString()}` : ""}`,
  };
}

function executeTrendOp(ctx: OpContext, op: AssistantPlanOp): AssistantFactDto | null {
  const dateField = findColumn(ctx.ds, op.dateField) ? op.dateField : pickDate(ctx.ds);
  if (!dateField) {
    ctx.notes.push("This dataset has no date column — the trend step was skipped.");
    return null;
  }
  const grain = GRAINS.includes(op.grain as DateGrain)
    ? (op.grain as DateGrain)
    : pickGrain(ctx.ds);
  const measure = measureUsable(ctx.ds, op.measure) ? op.measure : pickMeasure(ctx.ds);
  const agg = AGG_OPS.includes(op.agg as AggregateOp) ? (op.agg as AggregateOp) : "sum";
  const series = temporalSeries(ctx.ds, dateField, grain, measure, agg, ctx.filters);
  if (series.length === 0) {
    ctx.notes.push(`“${dateField}” produced no periods — the trend step was skipped.`);
    return null;
  }
  const values = series.map((p) => p.value);
  const first = { ...series[0], label: bucketDisplay(series[0].label, grain) };
  const last = { ...series[series.length - 1], label: bucketDisplay(series[series.length - 1].label, grain) };
  let peak = series[0];
  let trough = series[0];
  for (const point of series) {
    if (point.value > peak.value) peak = point;
    if (point.value < trough.value) trough = point;
  }
  const peakShown = { ...peak, label: bucketDisplay(peak.label, grain) };
  const troughShown = { ...trough, label: bucketDisplay(trough.label, grain) };
  const changePct = first.value !== 0 ? round2(((last.value - first.value) / Math.abs(first.value)) * 100) : undefined;
  const presentation = presentationOf(ctx.ds, measure);
  const shown = series.length > TREND_CAP ? series.slice(-TREND_CAP) : series;
  return {
    kind: "trend",
    label: measure ? `${measure} over ${dateField}` : `Rows over ${dateField}`,
    measure: measure ?? "rows",
    grain,
    ...presentation,
    points: shown,
    first,
    last,
    changePct,
    peak: peakShown,
    trough: troughShown,
    note:
      series.length > TREND_CAP
        ? `${series.length.toLocaleString()} ${grain} periods — showing the last ${TREND_CAP}`
        : `${series.length.toLocaleString()} ${grain} periods`,
  };
}

function executeCompareOp(ctx: OpContext, op: AssistantPlanOp): AssistantFactDto | null {
  const dateField = findColumn(ctx.ds, op.dateField) ? op.dateField : pickDate(ctx.ds);
  if (!dateField) {
    ctx.notes.push("This dataset has no date column — the period comparison was skipped.");
    return null;
  }
  const grain = GRAINS.includes(op.grain as DateGrain)
    ? (op.grain as DateGrain)
    : pickGrain(ctx.ds);
  const measure = measureUsable(ctx.ds, op.measure) ? op.measure : pickMeasure(ctx.ds);
  const agg = AGG_OPS.includes(op.agg as AggregateOp) ? (op.agg as AggregateOp) : "sum";
  const series = temporalSeries(ctx.ds, dateField, grain, measure, agg, ctx.filters);
  if (series.length < 2) {
    ctx.notes.push(`Only ${series.length} ${grain} period(s) exist — nothing to compare.`);
    return null;
  }
  const previous = series[series.length - 2];
  const current = series[series.length - 1];
  const changePct =
    previous.value !== 0 ? round2(((current.value - previous.value) / Math.abs(previous.value)) * 100) : undefined;
  const presentation = presentationOf(ctx.ds, measure);
  const fromLabel = bucketDisplay(previous.label, grain);
  const toLabel = bucketDisplay(current.label, grain);
  return {
    kind: "comparison",
    label: measure ? `${measure}: ${toLabel} vs ${fromLabel}` : `${toLabel} vs ${fromLabel}`,
    fromLabel,
    fromValue: previous.value,
    toLabel,
    toValue: current.value,
    changePct,
    ...presentation,
    note: `latest two of ${series.length} ${grain} periods`,
  };
}

function executeContributionOp(ctx: OpContext, op: AssistantPlanOp): AssistantFactDto | null {
  const resolved = resolveDataset(ctx.ds);
  const rows = filterRows(resolved, ctx.filters);
  const dateCol = findColumn(resolved, op.dateField) ?? findColumn(resolved, pickDate(ctx.ds));
  if (!dateCol || !temporalColumn(dateCol, resolved.rows)) {
    ctx.notes.push("This dataset has no date column — the driver analysis was skipped.");
    return null;
  }
  let dimension = op.dimension;
  if (!dimension || findColumn(resolved, dimension)?.type === "number") dimension = pickDimension(ctx.ds);
  const dimensionCol = findColumn(resolved, dimension);
  if (!dimensionCol) {
    ctx.notes.push("No dimension column to attribute the change to — the driver analysis was skipped.");
    return null;
  }
  const measure = measureUsable(ctx.ds, op.measure) ? op.measure : pickMeasure(ctx.ds);
  const measureCol = measure ? findColumn(resolved, measure) : null;
  if (!measure || !measureCol || measureCol.type !== "number") {
    ctx.notes.push(`“${measure ?? "no measure"}” is not a numeric column — the driver analysis was skipped.`);
    return null;
  }
  const grain = GRAINS.includes(op.grain as DateGrain) ? (op.grain as DateGrain) : pickGrain(ctx.ds);
  const fold = contributionFold(resolved, rows, dateCol, dimensionCol, measureCol, grain);
  if (!fold || fold.movers.length === 0) {
    ctx.notes.push("Not enough periods to attribute the change — the driver analysis was skipped.");
    return null;
  }
  const presentation = presentationOf(ctx.ds, measure);
  return {
    kind: "contribution",
    label: `What moved ${measure} between ${fold.fromLabel} and ${fold.toLabel}`,
    dimension: dimensionCol.name,
    measure,
    ...presentation,
    fromLabel: fold.fromLabel,
    toLabel: fold.toLabel,
    movers: fold.movers,
    note: `net change ${fold.totalDelta >= 0 ? "+" : ""}${Number(fold.totalDelta.toFixed(2)).toLocaleString()} across ${rows.length.toLocaleString()} rows`,
  };
}

function executeTopnOp(ctx: OpContext, op: AssistantPlanOp): AssistantFactDto | null {
  const n = Math.max(1, Math.min(20, op.n ?? 5));
  const aggregate = executeAggregateOp(ctx, op, op.direction ?? "top", n);
  if (aggregate && aggregate.kind === "points") {
    return aggregate;
  }
  return aggregate;
}

function executeCorrelationOp(ctx: OpContext, op: AssistantPlanOp): AssistantFactDto | null {
  const resolved = resolveDataset(ctx.ds);
  const a = findColumn(resolved, op.fieldA);
  const b = findColumn(resolved, op.fieldB);
  const numericA = a && a.type === "number" ? a : null;
  const numericB = b && b.type === "number" ? b : null;
  if (!numericA || !numericB || numericA.index === numericB.index) {
    ctx.notes.push("Two distinct numeric columns are needed — the correlation step was skipped.");
    return null;
  }
  const rows = filterRows(resolved, ctx.filters);
  const result = pearson(rows, numericA.index, numericB.index);
  if (!result) {
    ctx.notes.push(`“${numericA.name}” and “${numericB.name}” have too few paired values to correlate.`);
    return null;
  }
  return {
    kind: "correlation",
    label: `${numericA.name} ↔ ${numericB.name}`,
    a: numericA.name,
    b: numericB.name,
    r: result.r,
    n: result.n,
    note: `${result.n.toLocaleString()} paired rows`,
  };
}

function executeAnomalyOp(ctx: OpContext, op: AssistantPlanOp): AssistantFactDto | null {
  const measure = measureUsable(ctx.ds, op.measure) ? op.measure : pickMeasure(ctx.ds);
  const presentation = presentationOf(ctx.ds, measure);
  const resolved = resolveDataset(ctx.ds);
  const dateCol = findColumn(resolved, op.dateField) ?? findColumn(resolved, pickDate(ctx.ds));

  // temporal z-scores when a date column exists
  if (dateCol && temporalColumn(dateCol, resolved.rows) && measure) {
    const grain = GRAINS.includes(op.grain as DateGrain)
      ? (op.grain as DateGrain)
      : pickGrain(ctx.ds);
    const agg = AGG_OPS.includes(op.agg as AggregateOp) ? (op.agg as AggregateOp) : "sum";
    const series = temporalSeries(ctx.ds, dateCol.name, grain, measure, agg, ctx.filters);
    if (series.length === 0) {
      ctx.notes.push(`“${dateCol.name}” produced no periods — the anomaly scan was skipped.`);
      return null;
    }
    if (series.length < MIN_ZSERIES) {
      ctx.notes.push(`Only ${series.length} ${grain} periods — too short a series to z-score.`);
    } else {
      const { anomalies, baseline } = zScoreAnomalies(series);
      return {
        kind: "anomalies",
        label: `Unusual ${grain} values of ${measure}`,
        measure,
        method: `z-score over ${series.length} ${grain} periods (|z| ≥ ${Z_THRESHOLD})`,
        baseline,
        ...presentation,
        anomalies: anomalies.map((a) => ({
          label: bucketDisplay(a.label, grain),
          value: a.value,
          z: a.z,
        })),
        note:
          anomalies.length === 0
            ? `no period strays ${Z_THRESHOLD}σ from the ${Number(baseline.toFixed(2)).toLocaleString()} mean`
            : `${anomalies.length} of ${series.length} periods are unusual`,
      };
    }
  }

  // non-temporal: IQR outliers of the numeric column
  const measureCol = measure ? findColumn(resolved, measure) : null;
  if (!measure || !measureCol || measureCol.type !== "number") {
    ctx.notes.push("A numeric column is needed — the anomaly scan was skipped.");
    return null;
  }
  const rows = filterRows(resolved, ctx.filters);
  const values = numericValues(rows.map((row) => row[measureCol.index]));
  const { outliers, median } = iqrOutliers(values);
  if (!Number.isFinite(median)) {
    ctx.notes.push(`“${measure}” has too few values to scan for outliers.`);
    return null;
  }
  return {
    kind: "anomalies",
    label: `Unusual values of ${measure}`,
    measure,
    method: "IQR fences ×1.5 (score = (v − median) / IQR)",
    baseline: round2(median),
    ...presentation,
    anomalies: outliers.map((o) => ({
      label: Number.isInteger(o.value) ? o.value.toLocaleString() : String(round2(o.value)),
      value: o.value,
      z: o.score,
    })),
    note:
      outliers.length === 0
        ? `no value sits beyond the fences (median ${Number(median.toFixed(2)).toLocaleString()}, ${values.length.toLocaleString()} values)`
        : `${outliers.length} of ${values.length.toLocaleString()} values sit beyond the fences`,
  };
}

function executeDistributionOp(ctx: OpContext, op: AssistantPlanOp): AssistantFactDto | null {
  const resolved = resolveDataset(ctx.ds);
  const measure = measureUsable(ctx.ds, op.measure) ? op.measure : pickMeasure(ctx.ds);
  const measureCol = measure ? findColumn(resolved, measure) : null;
  if (!measure || !measureCol || measureCol.type !== "number") {
    ctx.notes.push("A numeric column is needed for descriptive statistics — the step was skipped.");
    return null;
  }
  const rows = filterRows(resolved, ctx.filters);
  const values = numericValues(rows.map((row) => row[measureCol.index]));
  if (values.length === 0) {
    ctx.notes.push(`“${measure}” has no finite values — the distribution step was skipped.`);
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mean = foldNumbers(values, "avg") ?? 0;
  const median = foldNumbers(values, "median") ?? 0;
  const stdDev = foldNumbers(values, "stddev") ?? 0;
  const p25 = quantileOf(sorted, 0.25) ?? 0;
  const p75 = quantileOf(sorted, 0.75) ?? 0;
  const iqr = p75 - p25;
  const outliers =
    iqr > 0 ? values.filter((v) => v < p25 - 1.5 * iqr || v > p75 + 1.5 * iqr).length : 0;
  const presentation = presentationOf(ctx.ds, measure);
  const stat = (n: number) => (Number.isInteger(n) ? n : round2(n));
  return {
    kind: "distribution",
    label: `Distribution of ${measure}`,
    field: measure,
    ...presentation,
    stats: {
      n: values.length,
      mean: stat(mean),
      median: stat(median),
      stdDev: stat(stdDev),
      min: stat(sorted[0]),
      max: stat(sorted[sorted.length - 1]),
      p25: stat(p25),
      p75: stat(p75),
      outliers,
    },
    note: `interquartile range ${round2(p25).toLocaleString()} – ${round2(p75).toLocaleString()}`,
  };
}

/* ------------------------------------------------------------------ *
 * Chart execution (natural-language chart creation)
 * ------------------------------------------------------------------ */

/** Build a validated, live binding from a requested chart. */
export function executeChart(
  ds: DatasetRecord,
  requested: AssistantChartSpec,
  filters: RowFilter[],
): ExecutedChart | null {
  const resolved = resolveDataset(ds);
  const kind = CHART_KINDS.includes(requested.kind as ChartBinding["chartKind"])
    ? (requested.kind as ChartBinding["chartKind"])
    : "bar";

  const measure = measureUsable(ds, requested.measure) ? requested.measure : pickMeasure(ds);
  // honesty: a requested title describing fields that had to be repaired
  // is dropped — the chart is titled by what it actually shows.
  const measureRepaired =
    requested.measure !== undefined && requested.measure !== measure;
  const agg = AGG_OPS.includes(requested.agg as AggregateOp)
    ? (requested.agg as AggregateOp)
    : "sum";

  if (kind === "scatter") {
    const report = intelligenceOf(ds);
    const numeric = report.measures.filter((m) => findColumn(resolved, m)?.type === "number");
    const xMeasure = measureUsable(ds, requested.xMeasure)
      ? requested.xMeasure
      : (numeric.find((m) => m !== measure) ?? null);
    const xRepaired = requested.xMeasure !== undefined && requested.xMeasure !== xMeasure;
    if (!measure || !xMeasure || measure === xMeasure) return null;
    const binding: ChartBinding = {
      datasetId: ds.id,
      chartKind: "scatter",
      dimension: null,
      dateGrain: null,
      measure,
      xMeasure,
      agg,
    };
    return {
      binding,
      preview: computeChartSpec(ds, binding, filters),
      title:
        !measureRepaired && !xRepaired && requested.title?.trim()
          ? requested.title!.trim()
          : `${xMeasure} vs ${measure}`,
    };
  }

  let dimension = requested.dimension;
  let dimensionRepaired = false;
  if (
    !dimension ||
    findColumn(resolved, dimension)?.type === "number" ||
    !findColumn(resolved, dimension)
  ) {
    dimension = pickDimension(ds);
    dimensionRepaired = true;
  }
  if (!dimension) return null;
  const dimCol = findColumn(resolved, dimension);
  if (!dimCol) return null;
  const temporal = temporalColumn(dimCol, resolved.rows);

  let chartKind = kind;
  let dimension2: string | null = null;
  if (kind === "heatmap") {
    const report = intelligenceOf(ds);
    const other = [...report.dimensions, ...report.geography].find(
      (d) => d !== dimension && findColumn(resolved, d),
    );
    if (!other || temporal) chartKind = "bar";
    else dimension2 = other;
  }

  const colorBy =
    requested.colorBy && requested.colorBy !== dimension && findColumn(resolved, requested.colorBy)
      ? requested.colorBy
      : null;

  const binding: ChartBinding = {
    datasetId: ds.id,
    chartKind,
    dimension,
    dimension2,
    dateGrain: temporal ? (GRAINS.includes(requested.dateGrain as DateGrain) ? (requested.dateGrain as DateGrain) : pickGrain(ds)) : null,
    measure,
    agg,
    limit: requested.limit ?? (chartKind === "hbar" ? 10 : chartKind === "treemap" ? 12 : null),
    sort:
      requested.sort === "value-asc" ||
      requested.sort === "label-asc" ||
      requested.sort === "value-desc" ||
      requested.sort === "none"
        ? requested.sort
        : temporal
          ? "label-asc"
          : "value-desc",
    colorBy,
  };

  return {
    binding,
    preview: computeChartSpec(ds, binding, filters),
    title:
      !measureRepaired && !dimensionRepaired && requested.title?.trim()
        ? requested.title!.trim()
        : `${measure ?? "Rows"} by ${dimension}`,
  };
}

/* ------------------------------------------------------------------ *
 * The plan executor
 * ------------------------------------------------------------------ */

function executeOp(ctx: OpContext, op: AssistantPlanOp): AssistantFactDto | null {
  switch (op.op) {
    case "metric":
      return executeMetricOp(ctx, op);
    case "aggregate":
      return executeAggregateOp(ctx, op);
    case "trend":
      return executeTrendOp(ctx, op);
    case "compare":
      return executeCompareOp(ctx, op);
    case "contribution":
      return executeContributionOp(ctx, op);
    case "topn":
      return executeTopnOp(ctx, op);
    case "correlation":
      return executeCorrelationOp(ctx, op);
    case "anomaly":
      return executeAnomalyOp(ctx, op);
    case "distribution":
      return executeDistributionOp(ctx, op);
    default:
      return null;
  }
}

/** The dataset an op targets: its stated one, else the first dataset. */
function targetDataset(datasets: DatasetRecord[], op: AssistantPlanOp | undefined): DatasetRecord | null {
  if (op?.datasetId) {
    const found = datasets.find((d) => d.id === op.datasetId);
    if (found) return found;
  }
  return datasets[0] ?? null;
}

/**
 * Execute a structured plan on-device. Ops referencing columns that do
 * not exist are repaired or skipped (with a note) — never guessed at.
 * The result's facts are the only numbers the conversation will see.
 */
export function executePlan(
  datasets: DatasetRecord[],
  plan: AssistantPlanDto,
  filters: RowFilter[],
): ExecutedPlan {
  if (datasets.length === 0) {
    return { facts: [], chart: null, notes: ["No dataset is available to answer."], rowCount: 0 };
  }

  const notes: string[] = [];
  const facts: AssistantFactDto[] = [];
  const seen = new Set<string>();

  for (const op of plan.ops.slice(0, MAX_OPS)) {
    const signature = JSON.stringify(op);
    if (seen.has(signature)) continue;
    seen.add(signature);
    const ds = targetDataset(datasets, op);
    if (!ds) continue;
    const ctx: OpContext = { ds, filters, notes };
    try {
      const fact = executeOp(ctx, op);
      if (fact) facts.push(fact);
    } catch (error) {
      console.warn("[atelier] analyst op failed:", op.op, error);
      notes.push(`The ${op.op} step could not run — it was skipped.`);
    }
  }

  // the chart, when one was requested, targets the first op's dataset
  const chartDs = targetDataset(datasets, plan.ops[0]);
  let chart: ExecutedChart | null = null;
  if (plan.chart && chartDs) {
    try {
      chart = executeChart(chartDs, plan.chart, filters);
    } catch (error) {
      console.warn("[atelier] analyst chart failed:", error);
      notes.push("The requested chart could not be built from this dataset.");
    }
  }

  const primary = chartDs ?? datasets[0];
  const rowCount = filterRows(resolveDataset(primary), filters).length;

  return { facts, chart, notes, rowCount };
}

/* ------------------------------------------------------------------ *
 * Re-exports for the insight scanner
 * ------------------------------------------------------------------ */

export {
  categoricalSeries,
  temporalSeries,
  pearson,
  zScoreAnomalies,
  iqrOutliers,
  bucketDisplay,
  pickDate,
  pickDimension,
  pickGrain,
  pickMeasure,
  presentationOf,
  findColumn,
  temporalColumn,
};
