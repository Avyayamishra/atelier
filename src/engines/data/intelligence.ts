/**
 * ATELIER — DATASET INTELLIGENCE
 * Layer 1 (data engine), pure TypeScript, browser-side only.
 *
 * The deterministic study of a parsed dataset: buckets columns by semantic
 * role, ranks measures by name keywords, computes headline KPIs and
 * derived measures (profit margin, gross margin, average order value,
 * return on cost), describes column relationships (dimensions, dates,
 * Pearson correlations) and analysis suggestions, and assesses data
 * quality. No AI, no randomness, no clock — the same input always yields
 * the same report. Never throws; empty datasets yield an empty report.
 *
 * Columns of phase-1 profiles (persisted before roles existed) get their
 * role derived on the fly, so lazy recompute works on old records.
 */

import { decideSemanticRole } from "./infer";
import type {
  AnalysisSuggestion,
  CellValue,
  ColumnProfile,
  ColumnRelationship,
  DataColumn,
  DataQualityReport,
  DatasetProfile,
  DateGrain,
  DerivedMeasure,
  IntelligenceReport,
  KpiCandidate,
  NumericPresentation,
  SemanticRole,
} from "./types";

/* ------------------------------------------------------------------ *
 * Constants
 * ------------------------------------------------------------------ */

/** KPI candidates surfaced at the top of the report. */
const MAX_KPI_COUNT = 6;
/** Measures turned into headline KPIs (after "Records"). */
const TOP_MEASURE_KPI_COUNT = 3;
/** Analysis suggestions surfaced to the user. */
const MAX_SUGGESTIONS = 8;
/** Column relationships described in the report. */
const MAX_RELATIONSHIPS = 10;
/** Quality notes (deterministic sentences). */
const MAX_QUALITY_NOTES = 5;
/** Measures charted per date column in trend suggestions. */
const TREND_MEASURE_COUNT = 2;
/** Dimension cardinality window used for comparisons / slices. */
const COMPARISON_MIN_DISTINCT = 2;
const COMPARISON_MAX_DISTINCT = 25;
/** Cardinality window used for composition (share-of-rows) suggestions. */
const COMPOSITION_MAX_DISTINCT = 7;
/** Measures entered into pairwise correlation. */
const CORRELATION_MEASURE_COUNT = 4;
/** Row cap for correlation sampling (deterministic: the FIRST rows). */
const CORRELATION_ROW_SAMPLE = 100000;
/** Minimum |r| for a measure-measure relationship. */
const CORRELATION_MIN_R = 0.45;
/** Duplicate-row detection is skipped above this dataset size. */
const DUPLICATE_ROW_LIMIT = 200000;
/** First non-null values probed for UUID shape (legacy profiles). */
const UUID_PROBE_LIMIT = 20;

/** Date-grain thresholds, in days of span. */
const GRAIN_DAY_MAX_DAYS = 90;
const GRAIN_MONTH_MAX_DAYS = 730;
const GRAIN_QUARTER_MAX_DAYS = 2920;

/** Measure importance keywords (word-boundary, case-insensitive). */
const MEASURE_KEYWORD_WEIGHTS: Array<{ pattern: RegExp; weight: number }> = [
  { pattern: /\b(sales|revenue|turnover|income|gross)\b/i, weight: 5 },
  { pattern: /\b(profit|margin|earnings)\b/i, weight: 4 },
  { pattern: /\b(amount|total|value)\b/i, weight: 3 },
  { pattern: /\b(cost|expense|spend)\b/i, weight: 3 },
  { pattern: /\b(price|rate)\b/i, weight: 2 },
  { pattern: /\b(quantity|units|volume|count|orders)\b/i, weight: 2 },
];

/** Keyword classes used to pair measures into derived metrics. */
const REVENUE_LIKE_RE = /\b(sales|revenue|turnover|gross)\b/i;
const PROFIT_LIKE_RE = /\b(profit|earnings)\b/i;
const COST_LIKE_RE = /\b(cost|expense|spend)\b/i;
const UNITS_LIKE_RE = /\b(units|quantity|volume|orders|count)\b/i;
/** Additive-sounding names sum; everything else averages. */
const ADDITIVE_NAME_RE = /\b(sales|revenue|profit|cost|amount|total|units|quantity|count)\b/i;

const ISO_DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/* ------------------------------------------------------------------ *
 * Small helpers
 * ------------------------------------------------------------------ */

/** A column reference: name, position, resolved role, profile, presentation. */
interface ColumnRef {
  name: string;
  index: number;
  role: SemanticRole;
  profile?: ColumnProfile;
  presentation?: NumericPresentation;
  currencySymbol?: string;
}

/** Deterministic identifier slug for KPI / suggestion ids. */
function slug(name: string): string {
  const s = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return s === "" ? "col" : s;
}

/** Round to two decimals (deterministic display values). */
function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

/** Round to one decimal (percentages). */
function round1(x: number): number {
  return Math.round(x * 10) / 10;
}

/** Importance score of a measure by its name (other numeric names = 1). */
function measureScore(name: string): number {
  let score = 1;
  for (const { pattern, weight } of MEASURE_KEYWORD_WEIGHTS) {
    if (weight > score && pattern.test(name)) score = weight;
  }
  return score;
}

/** Recommended grain from the day span (unknown span defaults to month). */
function grainForDays(days: number | undefined): DateGrain {
  if (days === undefined) return "month";
  if (days <= GRAIN_DAY_MAX_DAYS) return "day";
  if (days <= GRAIN_MONTH_MAX_DAYS) return "month";
  if (days <= GRAIN_QUARTER_MAX_DAYS) return "quarter";
  return "year";
}

/** Days between two ISO dates via Date.UTC (timezone-safe). */
function spanInDays(a: string, b: string): number | undefined {
  const ma = ISO_DAY_RE.exec(a);
  const mb = ISO_DAY_RE.exec(b);
  if (ma === null || mb === null) return undefined;
  const ta = Date.UTC(Number(ma[1]), Number(ma[2]) - 1, Number(ma[3]));
  const tb = Date.UTC(Number(mb[1]), Number(mb[2]) - 1, Number(mb[3]));
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return undefined;
  return Math.round((tb - ta) / 86400000);
}

/** Day span of a date column, from the profile or its date bounds. */
function daysOfColumn(ref: ColumnRef): number | undefined {
  const p = ref.profile;
  if (p === undefined) return undefined;
  if (p.dateSpanDays !== undefined) return p.dateSpanDays;
  if (p.minDate !== undefined && p.maxDate !== undefined) {
    return spanInDays(p.minDate, p.maxDate);
  }
  return undefined;
}

/** First non-null string values of a column — the UUID shape probe. */
function probeUuids(rows: CellValue[][], index: number): string[] {
  const probe: string[] = [];
  for (let r = 0; r < rows.length && probe.length < UUID_PROBE_LIMIT; r++) {
    const v = rows[r][index] ?? null;
    if (typeof v === "string") probe.push(v);
  }
  return probe;
}

/** Pearson r over paired samples; null when undefined / degenerate. */
function pearson(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  if (n < 2) return null;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let numerator = 0;
  let squaresX = 0;
  let squaresY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    numerator += dx * dy;
    squaresX += dx * dx;
    squaresY += dy * dy;
  }
  const denominator = Math.sqrt(squaresX * squaresY);
  if (denominator === 0) return null;
  const r = numerator / denominator;
  return Number.isFinite(r) ? Math.max(-1, Math.min(1, r)) : null;
}

/** Paired numeric samples for two columns (both non-null), first N rows. */
function collectPairs(
  rows: CellValue[][],
  a: number,
  b: number,
): { xs: number[]; ys: number[] } {
  const xs: number[] = [];
  const ys: number[] = [];
  const limit = Math.min(rows.length, CORRELATION_ROW_SAMPLE);
  for (let r = 0; r < limit; r++) {
    const row = rows[r];
    const va = row[a] ?? null;
    const vb = row[b] ?? null;
    if (
      typeof va === "number" &&
      Number.isFinite(va) &&
      typeof vb === "number" &&
      Number.isFinite(vb)
    ) {
      xs.push(va);
      ys.push(vb);
    }
  }
  return { xs, ys };
}

/** Sensible empty report for empty datasets (never throws). */
function emptyReport(rowCount: number): IntelligenceReport {
  return {
    measures: [],
    dimensions: [],
    dateColumns: [],
    identifiers: [],
    geography: [],
    flags: [],
    kpis: [],
    suggestions: [],
    relationships: [],
    derivedMeasures: [],
    dateGrain: null,
    quality: {
      totalRows: rowCount,
      completeRows: 0,
      duplicateRows: 0,
      missingCells: 0,
      missingPercent: 0,
      outlierColumns: [],
      notes: [rowCount === 0 ? "Dataset has no rows" : "Dataset has no columns"],
    },
  };
}

/* ------------------------------------------------------------------ *
 * The intelligence engine
 * ------------------------------------------------------------------ */

/**
 * Build the deterministic intelligence report of a dataset: role buckets,
 * ranked measures, KPIs, derived measures, relationships, suggestions,
 * the recommended date grain and the quality assessment.
 */
export function buildIntelligence(
  profile: DatasetProfile,
  columns: DataColumn[],
  rows: CellValue[][],
): IntelligenceReport {
  const rowCount = rows.length;
  const columnCount = columns.length;
  if (rowCount === 0 || columnCount === 0) return emptyReport(rowCount);

  // -- roles: from the profile, or derived on the fly (phase-1 records) --
  const refs: ColumnRef[] = columns.map((col, i) => {
    const p: ColumnProfile | undefined = profile.columns[i];
    const role: SemanticRole =
      p !== undefined && p.role !== undefined
        ? p.role
        : decideSemanticRole({
            name: col.name,
            type: col.type,
            rowCount,
            distinct: p !== undefined ? (p.distinct ?? null) : null,
            topValues: p !== undefined ? (p.topValues ?? []).map((t) => t.value) : [],
            uuidProbe: probeUuids(rows, i),
          });
    return {
      name: col.name,
      index: i,
      role,
      profile: p,
      presentation: p?.presentation ?? col.presentation,
      currencySymbol: p?.currencySymbol ?? col.currencySymbol,
    };
  });

  // -- role buckets (column order preserved) --------------------------------
  const measures: ColumnRef[] = [];
  const dimensions: ColumnRef[] = [];
  const dateColumns: ColumnRef[] = [];
  const identifiers: ColumnRef[] = [];
  const geography: ColumnRef[] = [];
  const flags: ColumnRef[] = [];
  for (const ref of refs) {
    switch (ref.role) {
      case "measure":
        measures.push(ref);
        break;
      case "dimension":
        dimensions.push(ref);
        break;
      case "date":
        dateColumns.push(ref);
        break;
      case "identifier":
        identifiers.push(ref);
        break;
      case "geography":
        geography.push(ref);
        break;
      case "flag":
        flags.push(ref);
        break;
      default:
        break; // "text" / "unknown": no analysis bucket
    }
  }

  // -- measures ranked by name importance (ties keep column order) ---------
  const ranked = measures.map((ref) => ({ ref, score: measureScore(ref.name) }));
  ranked.sort((a, b) => b.score - a.score || a.ref.index - b.ref.index);
  const orderedMeasures = ranked.map((entry) => entry.ref);
  const primary: ColumnRef | undefined = orderedMeasures[0];
  const second: ColumnRef | undefined = orderedMeasures[1];

  // -- column sums / counts from the rows (nulls skipped), one pass -------
  const measureSums = new Map<number, { sum: number; count: number }>();
  for (const ref of measures) measureSums.set(ref.index, { sum: 0, count: 0 });
  for (const row of rows) {
    for (const ref of measures) {
      const v = row[ref.index] ?? null;
      if (typeof v !== "number" || !Number.isFinite(v)) continue;
      const acc = measureSums.get(ref.index);
      if (acc === undefined) continue;
      acc.sum += v;
      acc.count++;
    }
  }
  const sumOf = (ref: ColumnRef): number | null => {
    if (ref.profile !== undefined && ref.profile.sum !== undefined) return ref.profile.sum;
    const acc = measureSums.get(ref.index);
    return acc !== undefined && acc.count > 0 ? acc.sum : null;
  };
  const meanOf = (ref: ColumnRef): number | null => {
    if (ref.profile !== undefined && ref.profile.mean !== undefined) return ref.profile.mean;
    const acc = measureSums.get(ref.index);
    return acc !== undefined && acc.count > 0 ? acc.sum / acc.count : null;
  };

  // -- derived measures (deterministic keyword pairs among measures) ------
  const findMeasure = (pattern: RegExp): ColumnRef | undefined =>
    orderedMeasures.find((ref) => pattern.test(ref.name));
  const revenueLike = findMeasure(REVENUE_LIKE_RE);
  const profitLike = findMeasure(PROFIT_LIKE_RE);
  const costLike = findMeasure(COST_LIKE_RE);
  const unitsLike = findMeasure(UNITS_LIKE_RE);
  const sumOrNull = (ref: ColumnRef | undefined): number | null =>
    ref !== undefined ? sumOf(ref) : null;

  const derivedMeasures: DerivedMeasure[] = [];
  if (revenueLike !== undefined && profitLike !== undefined && revenueLike.index !== profitLike.index) {
    const sRev = sumOrNull(revenueLike);
    const sProf = sumOrNull(profitLike);
    if (sRev !== null && sRev !== 0 && sProf !== null && Number.isFinite(sProf / sRev)) {
      derivedMeasures.push({
        name: "Profit margin",
        formula: `${profitLike.name} ÷ ${revenueLike.name}`,
        columns: [profitLike.name, revenueLike.name],
        value: (sProf / sRev) * 100,
        presentation: "percent",
        note: "Share of revenue kept as profit",
      });
    }
  }
  if (revenueLike !== undefined && costLike !== undefined && revenueLike.index !== costLike.index) {
    const sRev = sumOrNull(revenueLike);
    const sCost = sumOrNull(costLike);
    if (sRev !== null && sRev !== 0 && sCost !== null && Number.isFinite((sRev - sCost) / sRev)) {
      derivedMeasures.push({
        name: "Gross margin",
        formula: `(${revenueLike.name} − ${costLike.name}) ÷ ${revenueLike.name}`,
        columns: [revenueLike.name, costLike.name],
        value: ((sRev - sCost) / sRev) * 100,
        presentation: "percent",
        note: "Share of revenue left after cost",
      });
    }
  }
  if (revenueLike !== undefined && unitsLike !== undefined && revenueLike.index !== unitsLike.index) {
    const sRev = sumOrNull(revenueLike);
    const sUnits = sumOrNull(unitsLike);
    if (sRev !== null && sUnits !== null && sUnits !== 0 && Number.isFinite(sRev / sUnits)) {
      derivedMeasures.push({
        name: "Average order value",
        formula: `${revenueLike.name} ÷ ${unitsLike.name}`,
        columns: [revenueLike.name, unitsLike.name],
        value: sRev / sUnits,
        presentation: revenueLike.presentation === "currency" ? "currency" : "decimal",
        currencySymbol: revenueLike.currencySymbol,
        note: "Revenue per unit sold",
      });
    }
  }
  if (profitLike !== undefined && costLike !== undefined && profitLike.index !== costLike.index) {
    const sProf = sumOrNull(profitLike);
    const sCost = sumOrNull(costLike);
    if (sCost !== null && sCost !== 0 && sProf !== null && Number.isFinite(sProf / sCost)) {
      derivedMeasures.push({
        name: "Return on cost",
        formula: `${profitLike.name} ÷ ${costLike.name}`,
        columns: [profitLike.name, costLike.name],
        value: (sProf / sCost) * 100,
        presentation: "percent",
        note: "Profit generated per unit of cost",
      });
    }
  }

  // -- KPI candidates ------------------------------------------------------
  const kpis: KpiCandidate[] = [
    {
      id: "kpi-records",
      label: "Records",
      column: "",
      agg: "count",
      value: rowCount,
      presentation: "integer",
      formula: "COUNT(*)",
    },
  ];
  for (const ref of orderedMeasures.slice(0, TOP_MEASURE_KPI_COUNT)) {
    const useAverage =
      ref.presentation === "percent" ||
      (ref.presentation !== "currency" && !ADDITIVE_NAME_RE.test(ref.name));
    const value = useAverage ? meanOf(ref) : sumOf(ref);
    kpis.push({
      id: `kpi-${useAverage ? "avg" : "sum"}-${slug(ref.name)}`,
      label: `${useAverage ? "Average" : "Total"} ${ref.name}`,
      column: ref.name,
      agg: useAverage ? "avg" : "sum",
      value: value ?? 0,
      presentation: ref.presentation,
      currencySymbol: ref.currencySymbol,
      formula: `${useAverage ? "AVG" : "SUM"}(${ref.name})`,
    });
  }
  for (const derived of derivedMeasures) {
    if (kpis.length >= MAX_KPI_COUNT) break;
    kpis.push({
      id: `kpi-derived-${slug(derived.name)}`,
      label: derived.name,
      column: "",
      agg: "derived",
      value: derived.value,
      presentation: derived.presentation,
      currencySymbol: derived.currencySymbol,
      formula: derived.formula,
    });
  }
  const cappedKpis = kpis.slice(0, MAX_KPI_COUNT);

  // -- relationships ---------------------------------------------------------
  const relationships: ColumnRelationship[] = [];

  // primary measure × each date column
  if (primary !== undefined) {
    for (const dateRef of dateColumns) {
      const p = dateRef.profile;
      const n = p !== undefined ? (p.distinct ?? rowCount - p.nulls) : rowCount;
      const note =
        p !== undefined && p.minDate !== undefined && p.maxDate !== undefined
          ? `${n} distinct dates between ${p.minDate} and ${p.maxDate} — ready for time series`
          : `${n} distinct dates — ready for time series`;
      relationships.push({ a: primary.name, b: dateRef.name, type: "measure-date", note });
    }
  }

  // primary (and second) measure × slicable dimensions and geographies
  const comparisonDims = [...dimensions, ...geography]
    .map((ref) => ({ ref, distinct: ref.profile?.distinct ?? null }))
    .filter(
      (d): d is { ref: ColumnRef; distinct: number } =>
        d.distinct !== null &&
        d.distinct >= COMPARISON_MIN_DISTINCT &&
        d.distinct <= COMPARISON_MAX_DISTINCT,
    );
  for (const measure of [primary, second]) {
    if (measure === undefined) continue;
    for (const dim of comparisonDims) {
      relationships.push({
        a: measure.name,
        b: dim.ref.name,
        type: dim.ref.role === "geography" ? "measure-geography" : "measure-dimension",
        note: `Slices ${measure.name} across ${dim.distinct} values of ${dim.ref.name}`,
      });
    }
  }

  // pairwise Pearson r among the top measures (first 100k rows, both non-null)
  const correlationPairCounts = new Map<string, number>();
  const correlationMeasures = orderedMeasures.slice(0, CORRELATION_MEASURE_COUNT);
  for (let i = 0; i < correlationMeasures.length; i++) {
    for (let j = i + 1; j < correlationMeasures.length; j++) {
      const pair = collectPairs(rows, correlationMeasures[i].index, correlationMeasures[j].index);
      const r = pearson(pair.xs, pair.ys);
      if (r === null || Math.abs(r) < CORRELATION_MIN_R) continue;
      const rounded = round2(r);
      correlationPairCounts.set(
        `${correlationMeasures[i].name}\u001f${correlationMeasures[j].name}`,
        pair.xs.length,
      );
      relationships.push({
        a: correlationMeasures[i].name,
        b: correlationMeasures[j].name,
        type: "measure-measure",
        correlation: rounded,
        note: `r = ${rounded} — ${r > 0 ? "moves together" : "moves opposite"}`,
      });
    }
  }
  const cappedRelationships = relationships.slice(0, MAX_RELATIONSHIPS);

  // -- suggestions ------------------------------------------------------------
  const suggestions: AnalysisSuggestion[] = [];

  // trend: each date column × the top measures
  if (primary !== undefined) {
    const trendMeasures = orderedMeasures.slice(0, TREND_MEASURE_COUNT);
    for (const dateRef of dateColumns) {
      const p = dateRef.profile;
      const grain = grainForDays(daysOfColumn(dateRef));
      const n = p !== undefined ? (p.distinct ?? rowCount - p.nulls) : rowCount;
      for (let i = 0; i < trendMeasures.length; i++) {
        const measure = trendMeasures[i];
        suggestions.push({
          id: `sug-trend-${slug(measure.name)}-${slug(dateRef.name)}`,
          kind: "trend",
          title: `${measure.name} over time`,
          description: `Aggregate by ${grain} across ${n} distinct dates`,
          measure: measure.name,
          dimension: dateRef.name,
          dateGrain: grain,
          strength: i === 0 ? 0.9 : 0.85,
        });
      }
    }
  }

  // comparison: the primary measure across slicable dimensions
  if (primary !== undefined) {
    for (const dim of comparisonDims) {
      suggestions.push({
        id: `sug-compare-${slug(primary.name)}-${slug(dim.ref.name)}`,
        kind: "comparison",
        title: `${primary.name} by ${dim.ref.name}`,
        description: `Compare ${dim.distinct} ${dim.ref.name} values by total ${primary.name}`,
        measure: primary.name,
        dimension: dim.ref.name,
        strength: dim.ref.role === "geography" ? 0.82 : 0.8,
      });
    }
  }

  // composition: boolean / low-cardinality columns
  const compositionDims = [...dimensions, ...geography, ...flags]
    .map((ref) => ({ ref, distinct: ref.profile?.distinct ?? null }))
    .filter(
      (d): d is { ref: ColumnRef; distinct: number } =>
        d.distinct !== null &&
        d.distinct >= COMPARISON_MIN_DISTINCT &&
        d.distinct <= COMPOSITION_MAX_DISTINCT,
    );
  for (const dim of compositionDims) {
    suggestions.push({
      id: `sug-share-${slug(dim.ref.name)}`,
      kind: "composition",
      title: `Share of rows by ${dim.ref.name}`,
      description: `Row counts across ${dim.distinct} values`,
      dimension: dim.ref.name,
      strength: 0.6,
    });
  }

  // correlation: from the measure-measure relationships
  for (const rel of relationships) {
    if (rel.type !== "measure-measure") continue;
    const n = correlationPairCounts.get(`${rel.a}\u001f${rel.b}`) ?? 0;
    suggestions.push({
      id: `sug-corr-${slug(rel.a)}-${slug(rel.b)}`,
      kind: "correlation",
      title: `${rel.a} vs ${rel.b}`,
      description: `r = ${rel.correlation} over ${n} paired rows`,
      measure: rel.a,
      secondMeasure: rel.b,
      strength: 0.55,
    });
  }

  // distribution: measures with outliers or a wide spread
  for (const ref of orderedMeasures) {
    const p = ref.profile;
    const outliers = p?.outlierCount ?? 0;
    const range = (p?.max ?? 0) - (p?.min ?? 0);
    const iqr = p?.iqr ?? 0;
    const spread = iqr > 0 && range > 8 * iqr;
    if (outliers <= 0 && !spread) continue;
    suggestions.push({
      id: `sug-dist-${slug(ref.name)}`,
      kind: "distribution",
      title: `Distribution of ${ref.name}`,
      description:
        outliers > 0 ? `${outliers} outliers beyond 1.5×IQR` : `Wide spread across ${round2(range)}`,
      measure: ref.name,
      strength: 0.5,
    });
  }

  // derived: each computed derived measure
  for (const derived of derivedMeasures) {
    suggestions.push({
      id: `sug-derived-${slug(derived.name)}`,
      kind: "derived",
      title: `${derived.name} — available as a metric`,
      description: derived.formula,
      measure: derived.name,
      strength: 0.65,
    });
  }

  suggestions.sort((a, b) => b.strength - a.strength); // stable: ties keep order
  const cappedSuggestions = suggestions.slice(0, MAX_SUGGESTIONS);

  // -- temporal grain ---------------------------------------------------------
  let dateGrain: IntelligenceReport["dateGrain"] = null;
  if (dateColumns.length > 0) {
    const dateRef = dateColumns[0];
    const days = daysOfColumn(dateRef);
    const grain = grainForDays(days);
    dateGrain = {
      column: dateRef.name,
      grain,
      reason:
        days !== undefined
          ? `${days} days of data → ${grain} grain`
          : `Date span unknown → ${grain} grain`,
    };
  }

  // -- quality -----------------------------------------------------------------
  let completeRows = 0;
  let missingCells = 0;
  for (const row of rows) {
    let complete = true;
    for (let c = 0; c < columnCount; c++) {
      const v = row[c] ?? null;
      if (v === null) {
        complete = false;
        missingCells++;
      }
    }
    if (complete) completeRows++;
  }
  const missingPercent =
    rowCount > 0 && columnCount > 0
      ? round1((missingCells / (rowCount * columnCount)) * 100)
      : 0;

  let duplicateRows = -1;
  if (rowCount <= DUPLICATE_ROW_LIMIT) {
    const seen = new Map<string, number>();
    for (const row of rows) {
      const key = row.map((v) => `${typeof v}:${String(v)}`).join("\u001f");
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    let duplicates = 0;
    for (const count of seen.values()) duplicates += count - 1;
    duplicateRows = duplicates;
  }

  const outlierColumns: string[] = [];
  let outlierWorstName = "";
  let outlierWorstCount = 0;
  for (const col of profile.columns) {
    const count = col.outlierCount ?? 0;
    const percent = col.outlierPercent ?? 0;
    if (count > 0 && percent >= 0.5) {
      outlierColumns.push(col.name);
      if (count > outlierWorstCount) {
        outlierWorstName = col.name;
        outlierWorstCount = count;
      }
    }
  }

  const notes: string[] = [];
  const columnsWithMissing = profile.columns.filter((col) => col.nulls > 0);
  if (columnsWithMissing.length > 0 && missingCells > 0) {
    const worst = columnsWithMissing.reduce((a, b) => (b.nulls > a.nulls ? b : a));
    notes.push(
      `${columnsWithMissing.length} columns contain missing values (${worst.name} is ${round1((worst.nulls / rowCount) * 100)}% empty)`,
    );
  } else {
    notes.push(`All ${columnCount} columns are fully populated`);
  }
  if (duplicateRows === -1) {
    notes.push("Duplicate-row check skipped — dataset larger than 200,000 rows");
  } else if (duplicateRows > 0) {
    notes.push(`${duplicateRows} rows are exact duplicates`);
  }
  if (outlierWorstCount > 0) {
    notes.push(`${outlierWorstName} carries ${outlierWorstCount} outliers beyond 1.5×IQR`);
  }
  if (dateColumns.length > 0) {
    const p = dateColumns[0].profile;
    if (p !== undefined && p.minDate !== undefined && p.maxDate !== undefined) {
      notes.push(`Dates span ${p.minDate} → ${p.maxDate} (${daysOfColumn(dateColumns[0]) ?? "?"} days)`);
    }
  }

  const quality: DataQualityReport = {
    totalRows: rowCount,
    completeRows,
    duplicateRows,
    missingCells,
    missingPercent,
    outlierColumns,
    notes: notes.slice(0, MAX_QUALITY_NOTES),
  };

  return {
    measures: orderedMeasures.map((ref) => ref.name),
    dimensions: dimensions.map((ref) => ref.name),
    dateColumns: dateColumns.map((ref) => ref.name),
    identifiers: identifiers.map((ref) => ref.name),
    geography: geography.map((ref) => ref.name),
    flags: flags.map((ref) => ref.name),
    kpis: cappedKpis,
    suggestions: cappedSuggestions,
    relationships: cappedRelationships,
    derivedMeasures,
    dateGrain,
    quality,
  };
}
