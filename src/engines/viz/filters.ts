/**
 * ATELIER — THE FILTER MODEL
 *
 * Phase 7's contract between the design editor and the compute engine:
 * what a live filter *is*, how controls and chart clicks write them, how
 * they combine across dashboard pages, and how a temporal chart drills.
 *
 * Design principles, kept from the earlier phases:
 *  - Deterministic. Every transformation here is pure and synchronous —
 *    no engine calls, no async. Filters recompute the board instantly.
 *  - One truth per field. Filter state is keyed `datasetId::field`, so
 *    two controls over the same field (on the same page or on different
 *    pages) are always in agreement — this is what synchronises filters
 *    across dashboard pages.
 *  - Two origins. A filter is written either by a *control* (an explicit
 *    element the author placed) or *cross-filtered* (a reader clicked a
 *    value in a chart). Charts whose own encoding field carries a cross
 *    filter exempt themselves and highlight the selection instead —
 *    the classic reading-room behaviour — while every other element
 *    filters to it.
 */

import type { DateGrain } from "@/engines/data/types";
import { formatIsoDate } from "@/lib/format";
import type { DashboardDoc, FilterBinding } from "@/engines/editor/types";

/* ------------------------------------------------------------------ *
 * Row filters — what the compute engine receives
 * ------------------------------------------------------------------ */

/** One active row filter. Constraints AND across filters, OR within one. */
export interface RowFilter {
  field: string;
  /** exact-match cell values (OR within) */
  values?: string[];
  /** inclusive numeric window */
  min?: number;
  max?: number;
  /** inclusive date window (ISO yyyy-mm-dd) */
  from?: string;
  to?: string;
  /** who wrote it — charts self-exempt their own "cross" fields */
  origin?: "control" | "cross" | "drill";
}

/** Does the filter actually constrain anything? */
export function rowFilterActive(f: RowFilter): boolean {
  return (
    (f.values?.length ?? 0) > 0 ||
    f.min !== undefined ||
    f.max !== undefined ||
    f.from !== undefined ||
    f.to !== undefined
  );
}

/* ------------------------------------------------------------------ *
 * Live filters — the session's filter state
 * ------------------------------------------------------------------ */

/**
 * The value of one field's filter at runtime. Keyed by `filterKey` so
 * controls and clicks over the same field share one truth.
 */
export interface LiveFilter {
  datasetId: string;
  field: string;
  /** "all-pages" applies on every sheet; "page" only while a control for the field is on view */
  scope: "page" | "all-pages";
  /** who wrote the current value */
  origin: "control" | "cross";
  values?: string[];
  min?: number;
  max?: number;
  from?: string;
  to?: string;
}

export type FilterState = Record<string, LiveFilter>;

/** The state key of a field's filter. */
export function filterKey(datasetId: string, field: string): string {
  return `${datasetId}::${field}`;
}

/** Does a live filter constrain anything? */
export function liveFilterActive(live: LiveFilter): boolean {
  return rowFilterActive(live);
}

/** The row filter a live filter hands the compute engine. */
export function liveToRowFilter(live: LiveFilter): RowFilter {
  return {
    field: live.field,
    values: live.values,
    min: live.min,
    max: live.max,
    from: live.from,
    to: live.to,
    origin: live.origin,
  };
}

/**
 * The filters in force while a given page is on view: every all-pages
 * filter (controls and cross-filters), plus the page-scoped ones whose
 * field has a control somewhere on this sheet. Fields a dataset does not
 * carry are dropped later by the compute engine, naturally.
 */
export function effectiveFilters(
  doc: DashboardDoc | null,
  state: FilterState,
  page: number,
): RowFilter[] {
  if (!doc) return [];
  const pageNodes = doc.pages[page]?.nodes ?? [];
  const keysHere = new Set<string>();
  for (const node of pageNodes) {
    if (node.kind !== "filter" || !node.binding || node.hidden) continue;
    const binding = node.binding as FilterBinding;
    if ((binding.scope ?? "all-pages") === "page") {
      keysHere.add(filterKey(binding.datasetId, binding.field));
    }
  }
  const out: RowFilter[] = [];
  for (const [key, live] of Object.entries(state)) {
    if (!liveFilterActive(live)) continue;
    if (live.scope !== "all-pages" && !keysHere.has(key)) continue;
    out.push(liveToRowFilter(live));
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * Chips — how a filter reads on the bar
 * ------------------------------------------------------------------ */

function chipNumber(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 10_000) return v.toLocaleString("en", { notation: "compact", maximumFractionDigits: 1 });
  return v.toLocaleString("en", { maximumFractionDigits: 2 });
}

function chipDate(iso: string): string {
  return formatIsoDate(iso, true);
}

/** One line of prose describing what a live filter constrains. */
export function describeFilter(live: LiveFilter): string {
  if (live.from !== undefined || live.to !== undefined) {
    const from = live.from;
    const to = live.to;
    if (from !== undefined && to !== undefined) {
      return `${chipDate(from)} → ${chipDate(to)}`;
    }
    return from !== undefined ? `from ${chipDate(from)}` : `through ${chipDate(to as string)}`;
  }
  if (live.min !== undefined || live.max !== undefined) {
    const min = live.min;
    const max = live.max;
    if (min !== undefined && max !== undefined) {
      return `${chipNumber(min)} – ${chipNumber(max)}`;
    }
    return min !== undefined ? `≥ ${chipNumber(min)}` : `≤ ${chipNumber(max as number)}`;
  }
  const values = live.values ?? [];
  const shown = values.slice(0, 3).join(", ");
  return values.length > 3 ? `${shown} +${values.length - 3}` : shown;
}

/* ------------------------------------------------------------------ *
 * Temporal drill — the grain ladder
 * ------------------------------------------------------------------ */

/** One step of a chart's drill path — a clicked period and its window. */
export interface DrillCrumb {
  /** human label of the clicked bucket, e.g. "2024" or "Mar 24" */
  label: string;
  /** inclusive ISO date window of that bucket */
  from: string;
  to: string;
  /** the grain the chart now reads at */
  grain: DateGrain;
}

const FINER: Partial<Record<DateGrain, DateGrain>> = {
  year: "quarter",
  quarter: "month",
  month: "day",
  week: "day",
};

/** The grain one level finer, or null at the floor (day). */
export function finerGrain(grain: DateGrain | null | undefined): DateGrain | null {
  if (!grain) return null;
  return FINER[grain] ?? null;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * The inclusive date window a grain key covers — "2025-Q2" →
 * 2025-04-01…2025-06-30; a week key (its Monday) → that day…+6.
 * Null when the label is not a temporal bucket at all.
 */
export function bucketRange(
  label: string,
  grain: DateGrain | null | undefined,
): { from: string; to: string } | null {
  if (/^\d{4}$/.test(label)) {
    return { from: `${label}-01-01`, to: `${label}-12-31` };
  }
  if (/^\d{4}-Q\d$/.test(label)) {
    const year = Number(label.slice(0, 4));
    const quarter = Number(label.slice(6));
    const firstMonth = (quarter - 1) * 3 + 1;
    const lastMonth = quarter * 3;
    const lastDay = new Date(Date.UTC(year, lastMonth, 0)).getUTCDate();
    return { from: `${label.slice(0, 4)}-${pad2(firstMonth)}-01`, to: `${label.slice(0, 4)}-${pad2(lastMonth)}-${pad2(lastDay)}` };
  }
  if (/^\d{4}-\d{2}$/.test(label)) {
    const year = Number(label.slice(0, 4));
    const month = Number(label.slice(5, 7));
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return { from: `${label}-01`, to: `${label.slice(0, 7)}-${pad2(lastDay)}` };
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(label)) {
    if (grain === "week") {
      return { from: label, to: addDays(label, 6) };
    }
    return { from: label, to: label };
  }
  return null;
}
