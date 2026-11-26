/**
 * ATELIER — VISUALIZATION ENGINE (public surface)
 * Layer 2 of the architecture. Turns data-engine results into
 * presentational specs, chart compositions and — as of phase 3 — the
 * deterministic dashboard blueprint. No layout concerns here.
 */

export * from "./types";
export { recommendDataset } from "./recommend";
export {
  buildChartOption,
  buildBarOption,
  buildLineOption,
  buildDonutOption,
  buildHBarOption,
  buildScatterOption,
  type ChartThemeOpts,
} from "./chart-options";
export { composeDashboard, fallbackBrief } from "./compose";
export {
  bucketRange,
  describeFilter,
  effectiveFilters,
  finerGrain,
  filterKey,
  liveFilterActive,
  liveToRowFilter,
  rowFilterActive,
  type DrillCrumb,
  type FilterState,
  type LiveFilter,
  type RowFilter,
} from "./filters";
