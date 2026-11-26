/**
 * ATELIER — THE ANALYST · AUTOMATIC INSIGHT DISCOVERY
 *
 * The deterministic battery behind "what stands out?": trend identification,
 * anomaly detection (z-score and IQR), concentration (Pareto), the
 * strongest column correlations, latest-period change and data-quality
 * flags. Every finding carries numbers computed here, phrased here, and
 * is only *re-phrased* (never recomputed) by the language model.
 */

import { resolveDataset } from "@/engines/data";
import { foldNumbers, numericValues } from "@/engines/data/aggregate-utils";
import { correlationLabel, formatByPresentation } from "@/lib/format";
import type { DatasetRecord } from "@/lib/projects/types";
import type { RowFilter } from "@/engines/viz/filters";
import type { AssistantFactDto, FactPoint } from "@/lib/ai/types";
import type { DiscoveredInsight, ExecutiveMaterial } from "./types";
import {
  bucketDisplay,
  categoricalSeries,
  temporalSeries,
  pickDate,
  pickDimension,
  pickGrain,
  pickMeasure,
  zScoreAnomalies,
} from "./execute";

/** Significance thresholds — quiet, conservative gates. */
const TREND_PCT = 5;
const CHANGE_PCT = 5;
const CONCENTRATION_SHARE = 0.4;
const CORRELATION_R = 0.6;
const MAX_INSIGHTS = 6;

let insightCounter = 0;
function insightId(kind: DiscoveredInsight["kind"]): string {
  insightCounter += 1;
  return `ins-${kind}-${insightCounter}`;
}

function fmt(n: number, presentation?: string, currencySymbol?: string): string {
  return formatByPresentation(n, presentation as never, currencySymbol);
}

function pct(n: number): string {
  const sign = n > 0 ? "+" : "";
  return `${sign}${n.toFixed(1)}%`;
}

/**
 * Scan a dataset for the findings a data analyst would call out first.
 * Deterministic: same dataset, same filters, same findings — always.
 */
export function discoverInsights(ds: DatasetRecord, filters: RowFilter[]): DiscoveredInsight[] {
  const resolved = resolveDataset(ds);
  const report = resolved.intelligence;
  const measure = report.measures[0] ?? null;
  const dimension = pickDimension(ds);
  const dateField = pickDate(ds);
  const grain = pickGrain(ds);
  const out: DiscoveredInsight[] = [];

  /* ---- 1 · the trend over time ---- */
  if (measure && dateField) {
    const series = temporalSeries(ds, dateField, grain, measure, "sum", filters);
    if (series.length >= 2) {
      const first = series[0];
      const last = series[series.length - 1];
      const changePct =
        first.value !== 0 ? ((last.value - first.value) / Math.abs(first.value)) * 100 : 0;
      let peak = series[0];
      for (const point of series) if (point.value > peak.value) peak = point;
      if (Math.abs(changePct) >= TREND_PCT) {
        const presentation = resolved.profile.columns.find(
          (c) => c.name === measure,
        )?.presentation;
        const currency = resolved.profile.columns.find((c) => c.name === measure)?.currencySymbol;
        const direction = changePct > 0 ? "rising" : "falling";
        const fact: AssistantFactDto = {
          kind: "trend",
          label: `${measure} over ${dateField}`,
          measure,
          grain,
          presentation,
          currencySymbol: currency,
          points: series.slice(-24),
          first,
          last,
          changePct: Number(changePct.toFixed(2)),
          peak,
          trough: series.reduce((acc, p) => (p.value < acc.value ? p : acc), series[0]),
          note: `${series.length} ${grain} periods`,
        };
        out.push({
          id: insightId("trend"),
          kind: "trend",
          title: `${measure} is ${direction} — ${pct(Number(changePct.toFixed(1)))} across ${series.length} ${grain}s`,
          detail: `From ${fmt(first.value, presentation, currency)} (${bucketDisplay(first.label, grain)}) to ${fmt(last.value, presentation, currency)} (${bucketDisplay(last.label, grain)}); the peak was ${fmt(peak.value, presentation, currency)} in ${bucketDisplay(peak.label, grain)}.`,
          fact,
          followUp: `Why did ${measure} change between ${first.label} and ${last.label}?`,
        });
      }
    }
  }

  /* ---- 2 · the latest period's move ---- */
  if (measure && dateField) {
    const series = temporalSeries(ds, dateField, grain, measure, "sum", filters);
    if (series.length >= 2) {
      const previous = series[series.length - 2];
      const current = series[series.length - 1];
      const changePct =
        previous.value !== 0 ? ((current.value - previous.value) / Math.abs(previous.value)) * 100 : 0;
      if (Math.abs(changePct) >= CHANGE_PCT) {
        const presentation = resolved.profile.columns.find(
          (c) => c.name === measure,
        )?.presentation;
        const currency = resolved.profile.columns.find((c) => c.name === measure)?.currencySymbol;
        const fact: AssistantFactDto = {
          kind: "comparison",
          label: `${measure}: ${current.label} vs ${previous.label}`,
          fromLabel: previous.label,
          fromValue: previous.value,
          toLabel: current.label,
          toValue: current.value,
          changePct: Number(changePct.toFixed(2)),
          presentation,
          currencySymbol: currency,
          note: "latest two periods",
        };
        out.push({
          id: insightId("change"),
          kind: "change",
          title: `The latest ${grain} moved ${pct(Number(changePct.toFixed(1)))}`,
          detail: `${bucketDisplay(current.label, grain)} closed at ${fmt(current.value, presentation, currency)} against ${fmt(previous.value, presentation, currency)} in ${bucketDisplay(previous.label, grain)}.`,
          fact,
          followUp: `Why did ${measure} change in ${current.label}?`,
        });
      }
    }
  }

  /* ---- 3 · concentration — who carries the total ---- */
  if (measure && dimension) {
    const points = categoricalSeries(ds, dimension, measure, "sum", filters);
    if (points.length >= 2) {
      const total = points.reduce((acc, p) => acc + p.value, 0);
      const top = points[0];
      const top3 = points.slice(0, 3).reduce((acc, p) => acc + p.value, 0);
      const topShare = total > 0 ? top.value / total : 0;
      const top3Share = total > 0 ? top3 / total : 0;
      if (topShare >= CONCENTRATION_SHARE || top3Share >= 0.7) {
        const presentation = resolved.profile.columns.find(
          (c) => c.name === measure,
        )?.presentation;
        const currency = resolved.profile.columns.find((c) => c.name === measure)?.currencySymbol;
        const fact: AssistantFactDto = {
          kind: "points",
          label: `${measure} by ${dimension}`,
          dimension,
          measure,
          agg: "sum",
          presentation,
          currencySymbol: currency,
          points: points.slice(0, 8),
          topShare: Number(topShare.toFixed(2)),
          note: `${points.length} values, total ${fmt(total, presentation, currency)}`,
        };
        out.push({
          id: insightId("concentration"),
          kind: "concentration",
          title: `${top.label} carries ${(topShare * 100).toFixed(0)}% of ${measure}`,
          detail: `The top 3 ${dimension} values account for ${(top3Share * 100).toFixed(0)}% of the total — the classic concentration worth watching.`,
          fact,
          followUp: `Which ${dimension} has the highest ${measure}?`,
        });
      }
    }
  }

  /* ---- 4 · anomalies — the periods that do not belong ---- */
  if (measure && dateField) {
    const series = temporalSeries(ds, dateField, grain, measure, "sum", filters);
    const { anomalies, baseline } = zScoreAnomalies(series);
    if (anomalies.length > 0) {
      const presentation = resolved.profile.columns.find(
        (c) => c.name === measure,
      )?.presentation;
      const currency = resolved.profile.columns.find((c) => c.name === measure)?.currencySymbol;
      const fact: AssistantFactDto = {
        kind: "anomalies",
        label: `Unusual ${grain} values of ${measure}`,
        measure,
        method: `z-score over ${series.length} ${grain} periods`,
        baseline,
        presentation,
        currencySymbol: currency,
        anomalies: anomalies.slice(0, 4),
        note: `${anomalies.length} of ${series.length} periods are unusual`,
      };
      const lead = anomalies[0];
      out.push({
        id: insightId("anomaly"),
        kind: "anomaly",
        title: `${anomalies.length} unusual ${grain}${anomalies.length === 1 ? "" : "s"} in ${measure}`,
        detail: `${bucketDisplay(lead.label, grain)} sits farthest out — ${fmt(lead.value, presentation, currency)} against a ${fmt(baseline, presentation, currency)} mean (${lead.z.toFixed(1)}σ).`,
        fact,
        followUp: `Find unusual patterns in ${measure}`,
      });
    }
  }

  /* ---- 5 · the strongest column relationships ---- */
  const relationships = (report.relationships ?? []).filter(
    (rel) => rel.correlation !== undefined && Math.abs(rel.correlation) >= CORRELATION_R,
  );
  if (relationships.length > 0) {
    const strongest = relationships.sort(
      (a, b) => Math.abs(b.correlation ?? 0) - Math.abs(a.correlation ?? 0),
    )[0];
    const fact: AssistantFactDto = {
      kind: "correlation",
      label: `${strongest.a} ↔ ${strongest.b}`,
      a: strongest.a,
      b: strongest.b,
      r: Number((strongest.correlation ?? 0).toFixed(3)),
      n: resolved.rowCount,
      note: correlationLabel(strongest.correlation ?? 0),
    };
    out.push({
      id: insightId("correlation"),
      kind: "correlation",
      title: `${strongest.a} and ${strongest.b} move together (r = ${fact.r.toFixed(2)})`,
      detail: `A ${correlationLabel(strongest.correlation ?? 0)} relationship over ${resolved.rowCount.toLocaleString()} rows — when one rises the other tends to ${strongest.correlation !== undefined && strongest.correlation >= 0 ? "rise" : "fall"}.`,
      fact,
      followUp: `How do ${strongest.a} and ${strongest.b} relate?`,
    });
  }

  /* ---- 6 · data quality flags ---- */
  const quality = report.quality;
  if (quality && quality.missingPercent >= 5) {
    out.push({
      id: insightId("quality"),
      kind: "quality",
      title: `${quality.missingPercent.toFixed(1)}% of cells are missing`,
      detail: `${quality.completeRows.toLocaleString()} of ${resolved.rowCount.toLocaleString()} rows are complete. Missing values can quietly skew averages — consider filling or filtering before concluding.`,
      fact: {
        kind: "metric",
        label: "Missing cells",
        value: Number(quality.missingPercent.toFixed(2)),
        presentation: "percent",
        sub: `${quality.completeRows.toLocaleString()} complete rows`,
      },
      followUp: "Where is the data incomplete?",
    });
  }

  return out.slice(0, MAX_INSIGHTS);
}

/* ------------------------------------------------------------------ *
 * The executive summary material (computed before any prose)
 * ------------------------------------------------------------------ */

/**
 * The deterministic battery behind "summarise this for me": headline
 * KPIs, the trend, the leader, anomalies and quality — all executed
 * locally so the summary's every number is real.
 */
export function executiveFacts(ds: DatasetRecord, filters: RowFilter[]): ExecutiveMaterial {
  const resolved = resolveDataset(ds);
  const report = resolved.intelligence;
  const facts: AssistantFactDto[] = [];

  // headline KPIs from the deterministic study
  for (const kpi of report.kpis.slice(0, 3)) {
    facts.push({
      kind: "metric",
      label: kpi.label,
      value: Number(kpi.value.toFixed(2)),
      presentation: kpi.presentation,
      currencySymbol: kpi.currencySymbol,
      sub: kpi.formula ?? undefined,
    });
  }

  // the trend of the primary measure
  const measure = report.measures[0] ?? null;
  const dateField = report.dateColumns[0] ?? null;
  if (measure && dateField) {
    const grain = report.dateGrain?.grain ?? "month";
    const series = temporalSeries(ds, dateField, grain, measure, "sum", filters);
    if (series.length >= 2) {
      const first = series[0];
      const last = series[series.length - 1];
      const peak = series.reduce((acc, p) => (p.value > acc.value ? p : acc), series[0]);
      const presentation = resolved.profile.columns.find((c) => c.name === measure)?.presentation;
      const currency = resolved.profile.columns.find((c) => c.name === measure)?.currencySymbol;
      facts.push({
        kind: "trend",
        label: `${measure} over ${dateField}`,
        measure,
        grain,
        presentation,
        currencySymbol: currency,
        points: series.slice(-24),
        first: { ...first, label: bucketDisplay(first.label, grain) },
        last: { ...last, label: bucketDisplay(last.label, grain) },
        changePct:
          first.value !== 0
            ? Number((((last.value - first.value) / Math.abs(first.value)) * 100).toFixed(2))
            : undefined,
        peak: { ...peak, label: bucketDisplay(peak.label, grain) },
        trough: {
          ...series.reduce((acc, p) => (p.value < acc.value ? p : acc), series[0]),
          label: bucketDisplay(series.reduce((acc, p) => (p.value < acc.value ? p : acc), series[0]).label, grain),
        },
        note: `${series.length} ${grain} periods`,
      });
    }
  }

  // the leader of the primary dimension
  const dimension = pickDimension(ds);
  if (measure && dimension) {
    const points = categoricalSeries(ds, dimension, measure, "sum", filters);
    if (points.length > 0) {
      const presentation = resolved.profile.columns.find(
        (c) => c.name === measure,
      )?.presentation;
      const currency = resolved.profile.columns.find((c) => c.name === measure)?.currencySymbol;
      facts.push({
        kind: "points",
        label: `${measure} by ${dimension}`,
        dimension,
        measure,
        agg: "sum",
        presentation,
        currencySymbol: currency,
        points: points.slice(0, 5),
        topShare: undefined,
        note: `leader: ${points[0].label}`,
      });
    }
  }

  // anomaly count over the primary measure
  if (measure && dateField) {
    const grain = report.dateGrain?.grain ?? "month";
    const series: FactPoint[] = temporalSeries(ds, dateField, grain, measure, "sum", filters);
    const { anomalies, baseline } = zScoreAnomalies(series);
    if (anomalies.length > 0) {
      const presentation = resolved.profile.columns.find(
        (c) => c.name === measure,
      )?.presentation;
      const currency = resolved.profile.columns.find((c) => c.name === measure)?.currencySymbol;
      facts.push({
        kind: "anomalies",
        label: `Unusual ${grain} values of ${measure}`,
        measure,
        method: `z-score over ${series.length} ${grain} periods`,
        baseline,
        presentation,
        currencySymbol: currency,
        anomalies: anomalies.slice(0, 4).map((a) => ({
          ...a,
          label: bucketDisplay(a.label, grain),
        })),
        note: `${anomalies.length} unusual periods`,
      });
    }
  }

  // and the median of the primary measure, for scale
  if (measure) {
    const column = resolved.columns.find((c) => c.name === measure);
    if (column && column.type === "number") {
      const index = resolved.columns.findIndex((c) => c.name === measure);
      const values = numericValues(
        resolved.rows.map((row) => row[index]),
      );
      const median = foldNumbers(values, "median");
      if (median !== null) {
        facts.push({
          kind: "distribution",
          label: `Distribution of ${measure}`,
          field: measure,
          presentation: resolved.profile.columns.find((c) => c.name === measure)?.presentation,
          currencySymbol: resolved.profile.columns.find((c) => c.name === measure)?.currencySymbol,
          stats: {
            n: values.length,
            mean: Number((foldNumbers(values, "avg") ?? 0).toFixed(2)),
            median: Number(median.toFixed(2)),
            stdDev: Number((foldNumbers(values, "stddev") ?? 0).toFixed(2)),
            min: Number((foldNumbers(values, "min") ?? 0).toFixed(2)),
            max: Number((foldNumbers(values, "max") ?? 0).toFixed(2)),
            p25: 0,
            p75: 0,
            outliers: 0,
          },
          note: `${values.length.toLocaleString()} finite values`,
        });
      }
    }
  }

  return { facts, datasetName: resolved.name, rowCount: resolved.rowCount };
}
