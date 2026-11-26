/**
 * ATELIER — VISUALIZATION ENGINE · RECOMMENDATIONS
 *
 * Studies a dataset profile + rows and recommends the most insightful
 * visualizations: key figures, category breakdowns, trends over time and
 * distributions. Rule-based, transparent, and computed entirely on-device
 * through the data engine's aggregation interface.
 */

import type { AggregatePoint } from "@/engines/data/types";
import { aggregate } from "@/engines/data";
import type { DatasetRecord } from "@/lib/projects/types";
import { formatCompact, formatMetricValue } from "@/lib/format";
import type { ChartSpec, MetricSpec, Recommendation } from "./types";

interface ColumnProfile {
  name: string;
  type: string;
  distinct: number | null;
  distinctCapped: boolean;
  min?: number;
  max?: number;
  mean?: number;
  sum?: number;
}

function isGoodCategorical(c: ColumnProfile): boolean {
  return (
    (c.type === "text" || c.type === "boolean") &&
    c.distinct !== null &&
    c.distinct >= 2 &&
    c.distinct <= 12
  );
}

async function aggregateBy(
  ds: DatasetRecord,
  groupBy: string,
  metric: string | null,
  op: "sum" | "avg" | "count",
  limit: number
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

/** Bucket daily points into monthly points, preserving chronology. */
function monthlyBuckets(points: AggregatePoint[]): AggregatePoint[] {
  const buckets = new Map<string, number>();
  for (const p of points) {
    const key = p.label.slice(0, 7); // "YYYY-MM"
    buckets.set(key, (buckets.get(key) ?? 0) + p.value);
  }
  return [...buckets.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([label, value]) => ({ label, value }));
}

/**
 * Recommend up to four visualizations for a dataset.
 * Order: key figures → category breakdown → trend → distribution.
 */
export async function recommendDataset(ds: DatasetRecord): Promise<Recommendation[]> {
  const recs: Recommendation[] = [];
  const profiles = ds.profile.columns as ColumnProfile[];
  const numericCols = profiles.filter((c) => c.type === "number");
  const categorical = profiles.filter(isGoodCategorical);
  const dateCol = profiles.find((c) => c.type === "date");
  const primaryNumeric = numericCols[0];

  // ---- Key figures --------------------------------------------------
  if (numericCols.length > 0) {
    const metrics: MetricSpec[] = numericCols.slice(0, 3).map((c) => ({
      label: c.name,
      value: c.sum ?? 0,
      sub: `avg ${formatMetricValue(c.mean ?? 0)} · max ${formatCompact(c.max ?? 0)}`,
    }));
    recs.push({
      id: `metrics-${ds.id}`,
      kind: "metrics",
      title: "Key figures",
      rationale:
        numericCols.length === 1
          ? `Sums and averages of ${numericCols[0].name}`
          : `Sums and averages of ${Math.min(numericCols.length, 3)} numeric columns`,
      metrics,
    });
  }

  // ---- Category breakdown (bar) --------------------------------------
  let barCatName: string | null = null;
  if (categorical.length > 0) {
    const cat = categorical.find((c) => (c.distinct ?? 0) >= 3) ?? categorical[0];
    barCatName = cat.name;
    const metric = primaryNumeric?.name ?? null;
    const op: "sum" | "count" = primaryNumeric ? "sum" : "count";
    const points = await aggregateBy(ds, cat.name, metric, op, 8);
    if (points.length >= 2) {
      const chart: ChartSpec = {
        kind: "bar",
        points,
        xLabel: cat.name,
        yLabel: primaryNumeric ? primaryNumeric.name : "Rows",
      };
      recs.push({
        id: `bar-${ds.id}-${cat.name}`,
        kind: "chart",
        title: primaryNumeric ? `${primaryNumeric.name} by ${cat.name}` : `Rows by ${cat.name}`,
        rationale: primaryNumeric
          ? `Sum of ${primaryNumeric.name} across ${cat.distinct} values of ${cat.name}`
          : `Row count across ${cat.distinct} values of ${cat.name}`,
        chart,
      });
    }
  }

  // ---- Trend over time (line) -----------------------------------------
  if (dateCol) {
    const metric = primaryNumeric?.name ?? null;
    const op: "sum" | "count" = primaryNumeric ? "sum" : "count";
    let points = await aggregateBy(ds, dateCol.name, metric, op, 100_000);
    points = points.sort((a, b) => a.label.localeCompare(b.label));
    let bucketed = false;
    if (points.length > 60) {
      points = monthlyBuckets(points);
      bucketed = true;
    }
    if (points.length >= 2) {
      const chart: ChartSpec = {
        kind: "line",
        points,
        xLabel: dateCol.name,
        yLabel: primaryNumeric ? primaryNumeric.name : "Rows",
      };
      recs.push({
        id: `line-${ds.id}-${dateCol.name}`,
        kind: "chart",
        title: primaryNumeric
          ? `${primaryNumeric.name} over ${dateCol.name}`
          : `Volume over ${dateCol.name}`,
        rationale: `${op === "sum" ? "Total" : "Count"} per ${
          bucketed ? "month" : "date"
        }, ${points.length} points`,
        chart,
      });
    }
  }

  // ---- Distribution (donut) --------------------------------------------
  const donutCol =
    profiles.find((c) => c.type === "boolean" && (c.distinct ?? 0) >= 2) ??
    categorical.find(
      (c) => c.name !== barCatName && (c.distinct ?? 0) >= 2 && (c.distinct ?? 0) <= 6
    );
  if (donutCol) {
    const points = await aggregateBy(ds, donutCol.name, null, "count", 6);
    if (points.length >= 2) {
      const chart: ChartSpec = {
        kind: "donut",
        points,
        xLabel: donutCol.name,
        yLabel: "Rows",
      };
      recs.push({
        id: `donut-${ds.id}-${donutCol.name}`,
        kind: "chart",
        title: `${donutCol.name} mix`,
        rationale: `Share of rows across ${donutCol.distinct} values`,
        chart,
      });
    }
  }

  return recs.slice(0, 4);
}
