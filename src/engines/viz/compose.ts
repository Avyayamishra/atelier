/**
 * ATELIER — VISUALIZATION ENGINE · DASHBOARD COMPOSER
 *
 * The deterministic heart of the automatic dashboard generator (phase 3).
 * It studies the intelligence report of a dataset and SELECTS the elements
 * a dashboard deserves — KPI cards, a trend, a comparison bar, a top-N
 * ranking, a composition donut, a correlation scatter, a data table and
 * an insight card — never blindly: each element is included only when the
 * data supports it, and every element carries a grounded rationale plus
 * the question it answers. Skipped elements leave a note.
 *
 * All numbers come from the data engine's aggregation interface (DuckDB
 * when warm, the JS engine otherwise). No AI, no randomness, no clock:
 * the same dataset always composes the same dashboard. Naming here is a
 * deterministic fallback only — the language model refines the title as
 * an advisory step, receiving metadata, never the data.
 */

import { aggregate, buildIntelligence } from "@/engines/data";
import type {
  AggregateOp,
  AggregatePoint,
  ColumnProfile,
  DataColumn,
  DateGrain,
  IntelligenceReport,
  NumericPresentation,
} from "@/engines/data/types";
import type { DatasetRecord } from "@/lib/projects/types";
import type {
  ChartBinding,
  FilterBinding,
  MetricBinding,
  TableBinding,
} from "@/engines/editor/types";
import { correlationLabel, formatByPresentation, pluralize } from "@/lib/format";
import type {
  BlueprintNode,
  ChartNodeSpec,
  DashboardBlueprint,
  DashboardBrief,
  FilterNodeSpec,
  InsightNodeSpec,
  MetricNodeSpec,
  ScatterPoint,
  TableNodeSpec,
} from "./types";

/* ------------------------------------------------------------------ *
 * Constants — the selection policy
 * ------------------------------------------------------------------ */

/** KPI cards on the headline strip. */
const KPI_BUDGET = 4;
/** Comparison dimensions: distinct-value window for a vertical bar. */
const BAR_MIN_DISTINCT = 2;
const BAR_MAX_DISTINCT = 12;
/** Composition dimensions: donut shows at most 6 slices (top 5 + Others). */
const DONUT_MAX_SLICES = 6;
/** Long-tail dimensions: distinct-value window for a top-N ranking. */
const HBAR_MIN_DISTINCT = 13;
const HBAR_MAX_DISTINCT = 300;
/** Ranking length for the top-N horizontal bars. */
const HBAR_TOP_N = 10;
/** Rows shown in the best-performers table. */
const TABLE_ROWS = 8;
/** Measures shown beside the ranking column in the table. */
const TABLE_MEASURES = 3;
/** Minimum |Pearson r| for a scatter to earn its place. */
const SCATTER_MIN_R = 0.55;
/** Scatter pairs plotted (evenly strided — deterministic coverage). */
const SCATTER_MAX_POINTS = 600;
/** Trend points before the grain coarsens (day → month → quarter → year). */
const TREND_MAX_POINTS = 48;
/** Composition decisions kept in the log. */
const MAX_NOTES = 6;

/** Measures that sound additive are summed; the rest averaged. */
const ADDITIVE_NAME_RE = /\b(sales|revenue|profit|cost|amount|total|units|quantity|count)\b/i;

const GRAIN_ADJ: Record<DateGrain, string> = {
  day: "Daily",
  week: "Weekly",
  month: "Monthly",
  quarter: "Quarterly",
  year: "Yearly",
};

const GRAIN_NOUN: Record<DateGrain, string> = {
  day: "day",
  week: "week",
  month: "month",
  quarter: "quarter",
  year: "year",
};

/** Grain widening order (the intelligence never emits "week"). */
const NEXT_GRAIN: Partial<Record<DateGrain, DateGrain>> = {
  day: "month",
  week: "month",
  month: "quarter",
  quarter: "year",
};

/* ------------------------------------------------------------------ *
 * Small helpers
 * ------------------------------------------------------------------ */

interface ColInfo {
  name: string;
  index: number;
  profile?: ColumnProfile;
  presentation?: NumericPresentation;
  currencySymbol?: string;
}

/** Name-keyed column lookup (first occurrence wins, like the engines). */
function columnMap(ds: DatasetRecord): Map<string, ColInfo> {
  const map = new Map<string, ColInfo>();
  ds.columns.forEach((col: DataColumn, index: number) => {
    if (map.has(col.name)) return;
    map.set(col.name, {
      name: col.name,
      index,
      profile: ds.profile.columns[index],
      presentation: ds.profile.columns[index]?.presentation ?? col.presentation,
      currencySymbol: ds.profile.columns[index]?.currencySymbol ?? col.currencySymbol,
    });
  });
  return map;
}

async function aggregateBy(
  ds: DatasetRecord,
  groupBy: string,
  metric: string | null,
  op: AggregateOp,
  limit: number,
): Promise<AggregatePoint[]> {
  return aggregate({
    rows: ds.rows,
    columns: ds.columns,
    groupBy,
    metric,
    op,
    limit,
    datasetId: ds.id,
  });
}

/** "2025-03-03" → grain bucket key ("2025-03", "2025-Q1", "2025"). */
function bucketKey(label: string, grain: DateGrain): string {
  switch (grain) {
    case "day":
    case "week":
      return label;
    case "month":
      return label.slice(0, 7);
    case "quarter": {
      const year = Number(label.slice(0, 4));
      const month = Number(label.slice(5, 7));
      if (!Number.isFinite(year) || !Number.isFinite(month)) return label.slice(0, 4);
      return `${year}-Q${Math.floor((month - 1) / 3) + 1}`;
    }
    default:
      return label.slice(0, 4);
  }
}

function bucketise(
  points: AggregatePoint[],
  grain: DateGrain,
  mode: "sum" | "mean",
): AggregatePoint[] {
  const buckets = new Map<string, { total: number; n: number }>();
  for (const p of points) {
    const key = bucketKey(p.label, grain);
    const acc = buckets.get(key) ?? { total: 0, n: 0 };
    acc.total += p.value;
    acc.n += 1;
    buckets.set(key, acc);
  }
  return [...buckets.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([label, acc]) => ({
      label,
      value: mode === "sum" ? acc.total : acc.total / acc.n,
    }));
}

/** Evenly strided numeric pairs — deterministic coverage of the whole set. */
function stridePairs(
  rows: DatasetRecord["rows"],
  aIndex: number,
  bIndex: number,
): ScatterPoint[] {
  const pairs: ScatterPoint[] = [];
  for (let i = 0; i < rows.length; i++) {
    const va = rows[i][aIndex] ?? null;
    const vb = rows[i][bIndex] ?? null;
    if (
      typeof va === "number" &&
      Number.isFinite(va) &&
      typeof vb === "number" &&
      Number.isFinite(vb)
    ) {
      pairs.push({ x: va, y: vb });
    }
  }
  const step = Math.max(1, Math.ceil(pairs.length / SCATTER_MAX_POINTS));
  if (step === 1) return pairs;
  const strided: ScatterPoint[] = [];
  for (let i = 0; i < pairs.length; i += step) strided.push(pairs[i]);
  return strided;
}

/** Share of a value within a total, as "32.4%". */
function sharePct(value: number, total: number): string {
  if (!Number.isFinite(total) || total === 0) return "0%";
  return `${Math.round((value / total) * 1000) / 10}%`;
}

/** Formatted value honouring the measure's presentation. */
function fmt(
  value: number,
  presentation?: NumericPresentation,
  currencySymbol?: string,
): string {
  return formatByPresentation(value, presentation, currencySymbol);
}

/* ------------------------------------------------------------------ *
 * KPI selection
 * ------------------------------------------------------------------ */

const DERIVED_QUESTIONS: Record<string, string> = {
  "Profit margin": "What share of revenue is kept as profit?",
  "Gross margin": "What is left after cost of sales?",
  "Average order value": "What is a typical order worth?",
  "Return on cost": "What does each unit of cost return?",
};

function selectKpis(
  report: IntelligenceReport,
  ds: DatasetRecord,
  cols: Map<string, ColInfo>,
): BlueprintNode[] {
  const measureKpis = report.kpis.filter((k) => k.agg === "sum" || k.agg === "avg");
  const derivedKpis = report.kpis.filter((k) => k.agg === "derived");
  const recordsKpi = report.kpis.find((k) => k.agg === "count");

  const chosen = measureKpis.slice(0, 3);
  for (const k of derivedKpis) {
    if (chosen.length >= KPI_BUDGET) break;
    chosen.push(k);
  }
  if (chosen.length < KPI_BUDGET && recordsKpi) chosen.push(recordsKpi);
  for (const k of measureKpis.slice(3)) {
    if (chosen.length >= KPI_BUDGET) break;
    chosen.push(k);
  }
  const final = chosen.slice(0, KPI_BUDGET);
  if (final.length === 0) return [];

  const span = Math.max(3, Math.floor(12 / final.length));
  const dateField = report.dateColumns[0] ?? null;
  const dateGrain = report.dateGrain?.grain ?? "month";
  return final.map((kpi): BlueprintNode => {
    const col = kpi.column ? cols.get(kpi.column) : undefined;
    let caption: string | undefined;
    if (kpi.agg === "count") {
      caption = `${ds.columns.length} columns`;
    } else if (kpi.agg === "derived") {
      caption =
        report.derivedMeasures.find((m) => m.name === kpi.label)?.note ?? kpi.formula;
    } else if (kpi.agg === "avg" && col?.profile) {
      const min = col.profile.min;
      const max = col.profile.max;
      caption =
        min !== undefined && max !== undefined
          ? `min ${fmt(min, kpi.presentation, kpi.currencySymbol)} · max ${fmt(
              max,
              kpi.presentation,
              kpi.currencySymbol,
            )}`
          : undefined;
    } else if (col?.profile) {
      const mean = col.profile.mean;
      caption =
        mean !== undefined
          ? `avg ${fmt(mean, kpi.presentation, kpi.currencySymbol)} · ${pluralize(
              ds.rowCount,
              "row",
            )}`
          : kpi.formula;
    }
    const spec: MetricNodeSpec = {
      label: kpi.label,
      value: kpi.value,
      presentation: kpi.presentation,
      currencySymbol: kpi.currencySymbol,
      formula: kpi.formula,
      caption,
    };
    const question =
      kpi.agg === "derived"
        ? (DERIVED_QUESTIONS[kpi.label] ?? "How efficient is the operation?")
        : kpi.agg === "count"
          ? "How many records does the dataset hold?"
          : kpi.agg === "sum"
            ? `What did ${kpi.column} total across the dataset?`
            : `What is the typical ${kpi.column}?`;
    const rationale =
      kpi.agg === "count"
        ? "Row count of the dataset — the denominator behind every rate on this board."
        : kpi.agg === "derived"
          ? `${kpi.formula} — computed deterministically from your columns; the headline efficiency figure.`
          : `${kpi.formula} over ${pluralize(ds.rowCount, "row")}${
              measureKpis.indexOf(kpi) === 0 ? " — the top-ranked measure in the study" : ""
            }.`;
    return {
      id: kpi.id,
      kind: "metric",
      title: kpi.label,
      span,
      spec,
      rationale,
      question,
      binding:
        kpi.agg === "count"
          ? ({ datasetId: ds.id, mode: "count" } as MetricBinding)
          : kpi.agg === "derived"
            ? ({
                datasetId: ds.id,
                mode: "derived",
                numerator:
                  report.derivedMeasures.find((m) => m.name === kpi.label)?.columns[0] ?? null,
                denominator:
                  report.derivedMeasures.find((m) => m.name === kpi.label)?.columns[1] ?? null,
              } as MetricBinding)
            : ({
                datasetId: ds.id,
                mode: "measure",
                field: kpi.column,
                agg: kpi.agg === "avg" ? "avg" : "sum",
                dateField,
                dateGrain,
              } as MetricBinding),
    };
  });
}

/* ------------------------------------------------------------------ *
 * The composer
 * ------------------------------------------------------------------ */

/**
 * Compose the automatic dashboard of a dataset: selects elements from
 * the deterministic intelligence study, computes their data through the
 * data engine, and explains every inclusion (and every skip).
 */
export async function composeDashboard(ds: DatasetRecord): Promise<DashboardBlueprint> {
  const report: IntelligenceReport =
    ds.intelligence ?? buildIntelligence(ds.profile, ds.columns, ds.rows);
  const cols = columnMap(ds);
  const notes: string[] = [];
  const nodes: BlueprintNode[] = [];

  const measureNames = report.measures;
  const dimensionRefs = [...report.dimensions, ...report.geography];

  const primaryName = measureNames[0] ?? null;
  const primary = primaryName !== null ? (cols.get(primaryName) ?? null) : null;
  const metricLabel = primaryName ?? "Rows";
  const metricPresentation = primary?.presentation;
  const metricCurrency = primary?.currencySymbol;

  // Nothing to compose at all?
  if (
    measureNames.length === 0 &&
    dimensionRefs.length === 0 &&
    report.dateColumns.length === 0
  ) {
    return {
      brief: fallbackBrief(ds, report, []),
      nodes: [],
      notes: [
        "No numeric measures, sliceable dimensions or dates were found to compose from.",
      ],
      empty: true,
      emptyReason:
        "The study found no numeric measures, no sliceable dimensions and no dates — a dashboard needs at least one of these.",
    };
  }

  /* -- 1 · KPI cards ------------------------------------------------------ */
  const kpiNodes = selectKpis(report, ds, cols);
  nodes.push(...kpiNodes);

  /* -- 1b · a live filter control ---------------------------------------- */
  // Phase 7: the composer places one filter control over the most
  // sliceable dimension, so a generated board is interactive from the
  // first read — every bound element responds the moment a value is
  // chosen, and chart clicks cross-filter alongside it.
  const filterDim =
    dimensionRefs.find((d) => {
      const info = cols.get(d);
      const distinct = info?.profile?.distinct ?? 0;
      return distinct >= BAR_MIN_DISTINCT && distinct <= BAR_MAX_DISTINCT;
    }) ?? null;
  if (filterDim) {
    const filterCount = cols.get(filterDim)?.profile?.distinct ?? 0;
    nodes.push({
      id: `filter-${ds.id}-${filterDim}`,
      kind: "filter",
      title: filterDim,
      span: 4,
      spec: { label: filterDim, style: "pills" } satisfies FilterNodeSpec,
      rationale: `A live filter over ${filterDim} (${filterCount} values) — every bound element on the board re-reads itself the moment a value is chosen, and clicking a chart cross-filters with it.`,
      question: `How does the whole board read for one ${filterDim}?`,
      binding: { datasetId: ds.id, field: filterDim, scope: "all-pages" } satisfies FilterBinding,
    });
    notes.push(`Placed a live ${filterDim} filter — the board answers to it.`);
  }

  /* -- 2 · Trend over time -------------------------------------------------- */
  let trendPoints: AggregatePoint[] | null = null;
  let trendGrain: DateGrain = "month";
  let trendLabel = "Rows";
  let trendQuestionLabel = "volume";

  if (report.dateColumns.length > 0) {
    const dateColName = report.dateColumns[0];
    const dateInfo = cols.get(dateColName);
    // Prefer an additive (non-percent) measure for the trend.
    const trendMeasureName =
      measureNames.find((name) => cols.get(name)?.presentation !== "percent") ??
      measureNames[0] ??
      null;
    const trendCol = trendMeasureName !== null ? cols.get(trendMeasureName) : undefined;
    const useAvg =
      trendMeasureName !== null &&
      (trendCol?.presentation === "percent" ||
        ((trendCol?.presentation ?? "decimal") !== "currency" &&
          !ADDITIVE_NAME_RE.test(trendMeasureName)));
    const op: AggregateOp = trendMeasureName === null ? "count" : useAvg ? "avg" : "sum";
    trendLabel = trendMeasureName ?? "Rows";
    trendQuestionLabel = trendMeasureName ?? "volume";
    let grain: DateGrain =
      report.dateGrain?.column === dateColName ? (report.dateGrain.grain ?? "month") : "month";

    try {
      const raw = await aggregateBy(ds, dateColName, trendMeasureName, op, 100_000);
      const dated = raw
        .filter((p) => /^\d{4}/.test(p.label))
        .sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
      if (dated.length >= 2) {
        let points = bucketise(dated, grain, op === "avg" ? "mean" : "sum");
        while (points.length > TREND_MAX_POINTS && NEXT_GRAIN[grain] !== undefined) {
          grain = NEXT_GRAIN[grain] as DateGrain;
          points = bucketise(dated, grain, op === "avg" ? "mean" : "sum");
        }
        if (points.length >= 2) {
          trendPoints = points;
          trendGrain = grain;
          const coarsened =
            points.length < dated.length && grain !== "day" && grain !== "week";
          const titleLabel =
            trendLabel === "Rows" ? "volume" : trendLabel;
          nodes.push({
            id: `trend-${ds.id}-${dateColName}`,
            kind: "chart",
            title: `${GRAIN_ADJ[grain]}${op === "avg" ? " average" : ""} ${titleLabel}`,
            span: 8,
            spec: {
              chart: {
                kind: "line",
                points,
                xLabel: dateColName,
                yLabel: trendLabel,
                yPresentation: trendCol?.presentation,
                yCurrencySymbol: trendCol?.currencySymbol,
              },
            },
            binding: {
              datasetId: ds.id,
              chartKind: "line",
              dimension: dateColName,
              dateGrain: grain,
              measure: trendMeasureName,
              agg: op,
              sort: "label-asc",
            } as ChartBinding,
            rationale:
              `${op === "avg" ? "Average" : op === "count" ? "Count" : "Total"} ${trendLabel} per ${GRAIN_NOUN[grain]} — ` +
              `${points.length} periods from ${points[0].label} to ${points[points.length - 1].label}` +
              (coarsened ? `, coarsened from ${dated.length.toLocaleString()} raw dates for readability` : "") +
              ".",
            question: `How has ${trendQuestionLabel} moved over time?`,
          });
        }
      }
    } catch {
      notes.push("Trend skipped — the aggregation failed on this dataset.");
    }
  } else {
    notes.push("No date column — trend chart skipped.");
  }

  /* -- 3 · Comparison bar + composition donut ------------------------------- */
  const dimInfo = (name: string) => {
    const info = cols.get(name);
    const distinct = info?.profile?.distinct ?? null;
    return { name, info, distinct };
  };
  type DimRef = { name: string; info: ColInfo; distinct: number };
  const asDim = (d: { name: string; info?: ColInfo; distinct: number | null }): d is DimRef =>
    d.info !== undefined && d.distinct !== null;

  const geoCandidates = report.geography
    .map(dimInfo)
    .filter(asDim)
    .filter((d) => d.distinct >= BAR_MIN_DISTINCT && d.distinct <= BAR_MAX_DISTINCT);
  const nonGeoCandidates = report.dimensions
    .map(dimInfo)
    .filter(asDim)
    .filter((d) => d.distinct >= BAR_MIN_DISTINCT && d.distinct <= BAR_MAX_DISTINCT)
    .sort(
      (a, b) =>
        Math.abs(a.distinct - 6) - Math.abs(b.distinct - 6) ||
        (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
    );

  let barDim: DimRef | null = null;
  let donutDim: DimRef | null = null;
  if (geoCandidates.length > 0) {
    // Geography composes best as a share-of-total donut.
    donutDim = geoCandidates[0];
    barDim = nonGeoCandidates[0] ?? null;
    if (barDim === null && geoCandidates.length > 1) {
      barDim = geoCandidates.find((g) => g.name !== donutDim?.name) ?? null;
    }
  } else if (nonGeoCandidates.length > 0) {
    donutDim = nonGeoCandidates.find((d) => d.distinct <= DONUT_MAX_SLICES) ?? null;
    barDim = nonGeoCandidates.find((d) => d.name !== donutDim?.name) ?? null;
    if (nonGeoCandidates.length === 1) {
      // One dimension only: the comparison bar is the more informative form.
      barDim = nonGeoCandidates[0];
      donutDim = null;
    }
  }

  let barPoints: AggregatePoint[] | null = null;
  let donutPoints: AggregatePoint[] | null = null;
  let leaderDim: DimRef | null = null;

  if (barDim !== null) {
    try {
      const points = await aggregateBy(
        ds,
        barDim.name,
        primaryName,
        primaryName !== null ? "sum" : "count",
        BAR_MAX_DISTINCT + 1,
      );
      if (points.length >= 2) {
        const total = points.reduce((acc, p) => acc + p.value, 0);
        barPoints = points;
        leaderDim = barDim;
        nodes.push({
          id: `bar-${ds.id}-${barDim.name}`,
          kind: "chart",
          title: `${metricLabel} by ${barDim.name}`,
          span: 4,
          spec: {
            chart: {
              kind: "bar",
              points,
              xLabel: barDim.name,
              yLabel: metricLabel,
              yPresentation: metricPresentation,
              yCurrencySymbol: metricCurrency,
            },
          },
          binding: {
            datasetId: ds.id,
            chartKind: "bar",
            dimension: barDim.name,
            measure: primaryName,
            agg: primaryName !== null ? "sum" : "count",
            sort: "value-desc",
          } as ChartBinding,
          rationale:
            `Totals of ${metricLabel} across ${barDim.distinct} values of ${barDim.name} — ` +
            `${points[0].label} leads with ${sharePct(points[0].value, total)} of the total.`,
          question: `Which ${barDim.name} performs best on ${metricLabel}?`,
        });
      }
    } catch {
      notes.push(`Bar chart on ${barDim.name} skipped — the aggregation failed.`);
    }
  }

  if (donutDim !== null) {
    try {
      const points = await aggregateBy(
        ds,
        donutDim.name,
        primaryName,
        primaryName !== null ? "sum" : "count",
        BAR_MAX_DISTINCT + 1,
      );
      if (points.length >= 2) {
        const total = points.reduce((acc, p) => acc + p.value, 0);
        donutPoints = points;
        if (leaderDim === null) leaderDim = donutDim;
        const shown =
          points.length > DONUT_MAX_SLICES
            ? [
                ...points.slice(0, DONUT_MAX_SLICES - 1),
                {
                  label: "Others",
                  value: points
                    .slice(DONUT_MAX_SLICES - 1)
                    .reduce((acc, p) => acc + p.value, 0),
                },
              ]
            : points;
        nodes.push({
          id: `donut-${ds.id}-${donutDim.name}`,
          kind: "chart",
          title: `Share of ${metricLabel} by ${donutDim.name}`,
          span: 4,
          spec: {
            chart: {
              kind: "donut",
              points: shown,
              xLabel: donutDim.name,
              yLabel: metricLabel,
              yPresentation: metricPresentation,
              yCurrencySymbol: metricCurrency,
            },
          },
          binding: {
            datasetId: ds.id,
            chartKind: "donut",
            dimension: donutDim.name,
            measure: primaryName,
            agg: primaryName !== null ? "sum" : "count",
            sort: "value-desc",
          } as ChartBinding,
          rationale:
            `${metricLabel} split across ${donutDim.distinct} values of ${donutDim.name}` +
            (points.length > DONUT_MAX_SLICES
              ? ` (top ${DONUT_MAX_SLICES - 1} shown, the rest folded into “Others”)`
              : "") +
            `; ${points[0].label} alone carries ${sharePct(points[0].value, total)}.`,
          question: `Where is ${metricLabel} concentrated?`,
        });
      }
    } catch {
      notes.push(`Donut on ${donutDim.name} skipped — the aggregation failed.`);
    }
  }

  if (barDim === null && donutDim === null && dimensionRefs.length > 0) {
    notes.push("No dimension between 2–12 values — comparison bar and donut skipped.");
  } else if (barDim !== null && donutDim === null && geoCandidates.length === 0 && nonGeoCandidates.length === 1) {
    notes.push(
      `Only one comparable dimension (${barDim.name}) — the composition donut was skipped to avoid repeating the bar.`,
    );
  }

  /* -- 4 · Top-N ranking (long-tail dimension) -------------------------------- */
  const hbarCandidate = dimensionRefs
    .map(dimInfo)
    .filter(asDim)
    .filter((d) => d.distinct >= HBAR_MIN_DISTINCT && d.distinct <= HBAR_MAX_DISTINCT)
    .sort((a, b) => b.distinct - a.distinct || (a.name < b.name ? -1 : 1))[0] ?? null;

  let hbarDim: DimRef | null = hbarCandidate;
  if (hbarDim !== null && (hbarDim.name === barDim?.name || hbarDim.name === donutDim?.name)) {
    hbarDim = null; // the bar or donut already covers this dimension
  }

  if (hbarDim !== null) {
    try {
      const points = await aggregateBy(ds, hbarDim.name, primaryName, "sum", HBAR_MAX_DISTINCT);
      if (points.length >= 2) {
        const total = points.reduce((acc, p) => acc + p.value, 0);
        const top = points.slice(0, HBAR_TOP_N);
        const covered = top.reduce((acc, p) => acc + p.value, 0);
        nodes.push({
          id: `hbar-${ds.id}-${hbarDim.name}`,
          kind: "chart",
          title: `Top ${top.length} ${hbarDim.name} by ${metricLabel}`,
          span: 4,
          spec: {
            chart: {
              kind: "hbar",
              points: top,
              xLabel: hbarDim.name,
              yLabel: metricLabel,
              yPresentation: metricPresentation,
              yCurrencySymbol: metricCurrency,
            },
          },
          binding: {
            datasetId: ds.id,
            chartKind: "hbar",
            dimension: hbarDim.name,
            measure: primaryName,
            agg: "sum",
            limit: HBAR_TOP_N,
            sort: "value-desc",
          } as ChartBinding,
          rationale:
            `The ${top.length} highest ${hbarDim.name} by total ${metricLabel} out of ${hbarDim.distinct} — ` +
            `together ${sharePct(covered, total)} of everything; ${top[0].label} alone is ${fmt(
              top[0].value,
              metricPresentation,
              metricCurrency,
            )}.`,
          question: `Which ${hbarDim.name} are the strongest performers?`,
        });
      }
    } catch {
      notes.push(`Top-10 ranking on ${hbarDim.name} skipped — the aggregation failed.`);
    }
  } else if (dimensionRefs.every((n) => (cols.get(n)?.profile?.distinct ?? 0) < HBAR_MIN_DISTINCT)) {
    notes.push("No dimension with 13–300 values — top-10 ranking skipped.");
  }

  /* -- 5 · Correlation scatter ----------------------------------------------- */
  const corr = report.relationships
    .filter(
      (r) =>
        r.type === "measure-measure" &&
        r.correlation !== undefined &&
        Math.abs(r.correlation) >= SCATTER_MIN_R,
    )
    .sort((a, b) => Math.abs(b.correlation ?? 0) - Math.abs(a.correlation ?? 0))[0];

  if (corr !== undefined) {
    const aInfo = cols.get(corr.a);
    const bInfo = cols.get(corr.b);
    if (aInfo !== undefined && bInfo !== undefined) {
      const pairs = stridePairs(ds.rows, aInfo.index, bInfo.index);
      if (pairs.length >= 4) {
        const r = corr.correlation ?? 0;
        nodes.push({
          id: `scatter-${ds.id}-${corr.a}-${corr.b}`,
          kind: "chart",
          title: `${corr.a} vs ${corr.b}`,
          span: 4,
          spec: {
            chart: {
              kind: "scatter",
              points: [],
              xy: pairs,
              xLabel: corr.a,
              yLabel: corr.b,
              xPresentation: aInfo.presentation,
              xCurrencySymbol: aInfo.currencySymbol,
              yPresentation: bInfo.presentation,
              yCurrencySymbol: bInfo.currencySymbol,
            },
          },
          binding: {
            datasetId: ds.id,
            chartKind: "scatter",
            dimension: null,
            measure: corr.b,
            xMeasure: corr.a,
            agg: "sum",
          } as ChartBinding,
          rationale:
            `Pearson r = ${r} over ${pluralize(pairs.length, "paired row")} — a ${correlationLabel(r)} ` +
            `${r > 0 ? "positive" : "negative"} relationship, computed on-device; ${pairs.length} evenly-spaced points plotted.`,
          question: `Do ${corr.a} and ${corr.b} rise and fall together?`,
        });
      }
    }
  } else if (measureNames.length >= 2) {
    notes.push(`No measure pair with |r| ≥ ${SCATTER_MIN_R} — scatter skipped.`);
  }

  /* -- 6 · Best-performers table ----------------------------------------------- */
  const tableDim = hbarDim;
  if (tableDim !== null && measureNames.length >= 2) {
    try {
      const measureCols = measureNames
        .slice(0, TABLE_MEASURES)
        .map((name) => ({ name, info: cols.get(name) }))
        .filter((m): m is { name: string; info: ColInfo } => m.info !== undefined);
      const perMeasure = await Promise.all(
        measureCols.map((m) =>
          aggregateBy(ds, tableDim.name, m.name, "sum", HBAR_MAX_DISTINCT).catch(
            () => [] as AggregatePoint[],
          ),
        ),
      );
      const maps = perMeasure.map((points) => new Map(points.map((p) => [p.label, p.value] as const)));
      const primaryTotal = perMeasure[0]?.reduce((acc, p) => acc + p.value, 0) ?? 0;
      const ranked = (perMeasure[0] ?? [])
        .slice()
        .sort((a, b) => b.value - a.value)
        .slice(0, TABLE_ROWS)
        .map((p) => ({
          label: p.label,
          values: maps.map((m) => m.get(p.label) ?? null) as (number | null)[],
          share: primaryTotal > 0 ? (p.value / primaryTotal) * 100 : 0,
        }));
      if (ranked.length >= 3) {
        const covered = ranked.reduce((acc, r) => acc + r.share, 0);
        const tableSpec: TableNodeSpec = {
          columns: [
            { name: tableDim.name, align: "left" },
            ...measureCols.map((m) => ({
              name: m.name,
              presentation: m.info.presentation,
              currencySymbol: m.info.currencySymbol,
              align: "right" as const,
            })),
            { name: "Share", presentation: "percent" as NumericPresentation, align: "right" as const },
          ],
          rows: ranked.map((r) => [
            r.label,
            ...r.values,
            Math.round(r.share * 10) / 10,
          ]),
        };
        nodes.push({
          id: `table-${ds.id}-${tableDim.name}`,
          kind: "table",
          title: `Best-performing ${tableDim.name}`,
          span: 8,
          spec: tableSpec,
          binding: {
            datasetId: ds.id,
            dimension: tableDim.name,
            measures: measureCols.map((m) => m.name),
            agg: "sum",
            limit: TABLE_ROWS,
            showShare: true,
          } as TableBinding,
          rationale:
            `The top ${ranked.length} ${tableDim.name} by ${measureCols[0]?.name ?? metricLabel} — covering ` +
            `${Math.round(covered * 10) / 10}% of the total — with ${measureCols
              .map((m) => m.name)
              .join(", ")} alongside for comparison.`,
          question: `Which ${tableDim.name} earn the most — and how do the measures compare?`,
        });
      }
    } catch {
      notes.push("Data table skipped — the aggregation failed.");
    }
  } else if (tableDim === null && measureNames.length >= 2) {
    notes.push("Data table needs a long-tail dimension (13–300 values) — skipped.");
  }

  /* -- 7 · Insight card --------------------------------------------------------- */
  const insightLines: string[] = [];
  const leaderPoints = barPoints ?? donutPoints;
  if (leaderPoints !== null && leaderDim !== null && leaderPoints.length >= 2) {
    const total = leaderPoints.reduce((acc, p) => acc + p.value, 0);
    const [first, second] = leaderPoints;
    const lead = `${first.label} leads ${leaderDim.name} with ${fmt(
      first.value,
      metricPresentation,
      metricCurrency,
    )} — ${sharePct(first.value, total)} of total ${metricLabel}`;
    const ratio = second !== undefined && second.value !== 0 ? first.value / second.value : null;
    insightLines.push(
      ratio !== null && ratio >= 1.2
        ? `${lead}, ${Math.round(ratio * 10) / 10}× the runner-up.`
        : `${lead}.`,
    );
  }
  if (trendPoints !== null && trendPoints.length >= 2) {
    const first = trendPoints[0];
    const last = trendPoints[trendPoints.length - 1];
    if (first.value !== 0 && Number.isFinite(first.value)) {
      const change = ((last.value - first.value) / Math.abs(first.value)) * 100;
      if (Math.abs(change) >= 1) {
        insightLines.push(
          `${trendQuestionLabel} ${change > 0 ? "rose" : "fell"} ${Math.abs(
            Math.round(change * 10) / 10,
          )}% from ${first.label} to ${last.label} across ${trendPoints.length} ${GRAIN_NOUN[trendGrain]} periods.`,
        );
      }
    }
  }
  if (corr !== undefined && corr.correlation !== undefined) {
    insightLines.push(
      `${corr.a} and ${corr.b} move ${corr.correlation > 0 ? "together" : "in opposite directions"} (r = ${corr.correlation}).`,
    );
  }
  if (insightLines.length < 3 && report.derivedMeasures.length > 0) {
    const derived = report.derivedMeasures[0];
    insightLines.push(
      `${derived.name} stands at ${fmt(derived.value, derived.presentation, derived.currencySymbol)} (${derived.formula}).`,
    );
  }
  if (insightLines.length > 0) {
    const spec: InsightNodeSpec = {
      heading: "What stands out",
      lines: insightLines.slice(0, 3),
    };
    nodes.push({
      id: `insight-${ds.id}`,
      kind: "text",
      title: "What stands out",
      span: 4,
      spec,
      rationale:
        "Sentences computed deterministically from the aggregates on this board — leaders, direction of travel, relationships. No estimates.",
      question: "What should the reader take away first?",
    });
  }

  /* -- empty guard --------------------------------------------------------------- */
  if (nodes.length === 0) {
    return {
      brief: fallbackBrief(ds, report, nodes),
      nodes: [],
      notes: ["No element produced enough data points to chart — a richer dataset will compose fully."],
      empty: true,
      emptyReason:
        "No element produced enough data points to chart. A date column, a second measure or more varied values unlock the generator.",
    };
  }

  /* -- decisions log --------------------------------------------------------------- */
  const dimParts: string[] = [];
  if (report.dimensions.length > 0) {
    dimParts.push(`${report.dimensions.length} dimension${report.dimensions.length === 1 ? "" : "s"}`);
  }
  if (report.geography.length > 0) {
    dimParts.push(`${report.geography.length} geographic${report.geography.length === 1 ? "" : "s"}`);
  }
  if (report.dateColumns.length > 0) {
    dimParts.push(`${report.dateColumns.length} date${report.dateColumns.length === 1 ? "" : "s"}`);
  }
  const opener =
    `${nodes.length} elements composed from ${ds.columns.length} columns — ` +
    `${measureNames.length} measure${measureNames.length === 1 ? "" : "s"}` +
    (dimParts.length > 0 ? `, ${dimParts.join(", ")}` : "") +
    ".";
  const finalNotes = [opener, ...notes].slice(0, MAX_NOTES);

  return {
    brief: fallbackBrief(ds, report, nodes),
    nodes,
    notes: finalNotes,
    empty: false,
  };
}

/* ------------------------------------------------------------------ *
 * Deterministic naming (the AI-free fallback)
 * ------------------------------------------------------------------ */

/**
 * Compose the fallback dashboard name — used instantly, and whenever the
 * advisory interpreter is unreachable. Grounded in what was actually
 * composed: "Monthly Sales trend, Region mix, Category comparison —
 * composed from 16 columns."
 */
export function fallbackBrief(
  ds: DatasetRecord,
  report: IntelligenceReport,
  nodes: BlueprintNode[],
): DashboardBrief {
  const parts: string[] = [];
  const metricLabel = report.measures[0] ?? "volume";
  for (const node of nodes) {
    if (node.kind === "chart" && node.spec && typeof node.spec === "object" && "chart" in node.spec) {
      const chart = (node.spec as ChartNodeSpec).chart;
      if (chart.kind === "line") parts.push(`${metricLabel} trend`);
      else if (chart.kind === "donut") parts.push(`${chart.xLabel} mix`);
      else if (chart.kind === "bar") parts.push(`${chart.xLabel} comparison`);
      else if (chart.kind === "hbar") parts.push(`top ${chart.xLabel} ranking`);
      else if (chart.kind === "scatter") parts.push(`${chart.xLabel}–${chart.yLabel} relationship`);
    }
  }
  const subtitle =
    parts.length > 0
      ? `${parts.slice(0, 3).join(", ")} — composed from ${ds.columns.length} columns.`
      : `Headline figures drawn from ${ds.columns.length} columns.`;
  return {
    title: `${ds.name} · Overview`,
    subtitle,
    aiAssisted: false,
  };
}
