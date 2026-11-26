/**
 * ATELIER — THE THEME ENGINE
 *
 * Phase 10's design system, end to end:
 *   · types & settings — what a dashboard carries on its canvas
 *   · presets — ten professionally designed styles plus the house
 *   · resolve — settings → the one token set every renderer reads
 *   · restyle — one-click redesign, presentation-only
 *   · audit — the deterministic design review with one-click fixes
 *
 * Nothing here touches data, bindings, filters or calculations. The
 * theme is how the board *looks*; the data engine remains how it
 * *thinks*.
 */

export * from "./types";
export {
  THEME_PRESETS,
  THEME_LIBRARY_ORDER,
  type ThemePresetDef,
  type ThemePresetBody,
} from "./presets";
export {
  resolveTheme,
  paperForCanvas,
  themePaper,
  canvasBackgroundCss,
  fontStackOf,
  legacyBackgroundOf,
  type ThemedPaper,
} from "./resolve";
export { restyleDoc, restyledCanvas, restyleChartConfig } from "./restyle";
export { auditDesign, fixableFindings, type DesignFinding, type DesignFix } from "./audit";
