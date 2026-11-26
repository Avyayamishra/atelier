# Task 2-a — Viz engine: area / pie / heatmap / treemap option builders

Agent: viz-options (chart-options.ts extension)
Scope: single file — `src/engines/viz/chart-options.ts`. No other file touched. No lint/build run (per task instructions).

## Functions added (exported, same signature pattern as existing builders)

1. `buildAreaOption(spec, theme = "light", opts?)` — line-chart skeleton reused verbatim
   (grid/tooltip/xAxis/yAxis identical to `buildLineOption`); series `"line"` with
   `areaStyle: toRgba(t.green, 0.14)`, `smooth: 0.2`, `showSymbol: false`,
   `lineStyle { width: 1.6, color: t.green }`, gold emphasis, `animationDuration: 700`.
2. `buildPieOption(spec, theme = "light", opts?)` — full pie, `radius: "72%"`,
   `center ["50%","44%"]`, per-datum palette colors, `label: { show: false }`,
   emphasis scale, donut-identical tooltip (`name: value · percent`) and legend
   (honours `spec.showLegend !== false`), `animationDuration: 550`.
3. `buildHeatmapOption(spec, theme = "light", opts?)` — cartesian heatmap from
   `spec.matrix` (empty-matrix fallback); cells flattened to `[colIdx, rowIdx, value]`
   skipping NaN; hairline category axes (muted 9.5px labels); grid
   `{ left: 8, right: 8, top: 10, bottom: 34, containLabel: true }`; continuous
   `visualMap` (horizontal, bottom-center, quiet ramp `toRgba(t.foreground, 0.06)` →
   `t.green`); item tooltip `row · col: value` via `byPresentation`;
   `animationDuration: 480`.
4. `buildTreemapOption(spec, theme = "light", opts?)` — treemap from `spec.points`,
   per-datum `itemStyle { color: palette, borderRadius: 3, gapWidth: 2 }`,
   `breadcrumb: { show: false }`, series label `show: points.length <= 12`
   (muted 10px, truncate), per-datum `label: { show: false }` when a point's share
   of the total is under 8%; item tooltip `name: value` via `byPresentation`;
   `animationDuration: 550`.

## Dispatcher

`buildChartOption` now routes `area | pie | heatmap | treemap` in addition to the
existing `bar | line | hbar | scatter` routes; `donut` remains the default.

## Existing builders updated (minimal, spec-mandated only)

- `buildBarOption` — series label `show: spec.showLabels !== false && labels.length <= 6`.
- `buildHBarOption` — series label `show: spec.showLabels !== false`.
- `buildDonutOption` — legend gained `show: spec.showLegend !== false` (visuals unchanged).

## Deliberate micro-deviations (all type-safety / degenerate-data guards)

- Heatmap `visualMap` uses `text: ["", ""]` instead of `showLabel: false` — echarts v6
  types only define `showLabel` on *piecewise* visualMap; empty `text` hides the end
  labels on the continuous one, same quiet result.
- Heatmap `visualMap.max` falls back to `lo + 1` when all finite cells are equal
  (or the matrix is empty) so the continuous ramp never divides by zero.
- Treemap adds `nodeClick: false` (not in spec): default `zoomToNode` with the
  breadcrumb hidden would trap the viewer zoomed into a leaf with no way back.

## Notes for downstream agents (2-b renderer etc.)

- All four builders resolve tokens through `resolveTokens(theme, opts)` — they render
  correctly on both `chrome` and `paper` surfaces (`ChartThemeOpts`).
- `ChartSpec.matrix` is only consumed by `heatmap`; `points` drives `area/pie/treemap`.
- `spec.showLegend` currently gates pie/donut legends; `spec.showLabels` gates bar/hbar
  value labels — wire those flags from the editor when constructing ChartSpecs.

## Environment note (pre-existing, not mine)

`dev.log` shows a turbopack `next/font/google` (Playfair Display) module-not-found
error from `src/app/layout.tsx` — unrelated to this change; left untouched per scope.
