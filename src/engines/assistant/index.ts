/**
 * ATELIER — THE ANALYST (public surface)
 *
 * Phase 9's conversational analytics layer. Three entry points:
 *   - executePlan / executeChart — run a structured plan on-device and
 *     return grounded facts (the only numbers in the pipeline);
 *   - discoverInsights / executiveFacts — the deterministic battery
 *     behind automatic insight discovery and executive summaries;
 *   - fallbackPlan / fallbackExplain / fallbackCritique — the offline
 *     brain that keeps the assistant alive without the language model.
 */

export { executePlan, executeChart } from "./execute";
export { discoverInsights, executiveFacts } from "./insights";
export {
  fallbackPlan,
  fallbackExplain,
  fallbackCritique,
  sanitizeCritique,
  starterQuestions,
} from "./fallback";
export type { DiscoveredInsight, ExecutedChart, ExecutedPlan, ExecutiveMaterial } from "./types";
