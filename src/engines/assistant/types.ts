/**
 * ATELIER — THE ANALYST · EXECUTION TYPES
 *
 * Phase 9's runtime contract. The wire types in `@/lib/ai/types` describe
 * what crosses the network; these describe what the deterministic
 * executor returns after running a plan against the resolved dataset:
 * typed FACTS (the only numbers anywhere in the pipeline), the chart
 * it produced, and the notes about any repairs it had to make.
 */

import type { ChartBinding } from "@/engines/editor/types";
import type { ChartSpec } from "@/engines/viz/types";
import type { AssistantFactDto } from "@/lib/ai/types";

/** A chart the analyst created, ready to preview and place on the board. */
export interface ExecutedChart {
  binding: ChartBinding;
  /** pre-computed preview spec (the placed node recomputes live) */
  preview: ChartSpec;
  title: string;
}

/** The result of executing a structured plan on-device. */
export interface ExecutedPlan {
  facts: AssistantFactDto[];
  chart: ExecutedChart | null;
  /** repairs made (unknown columns replaced, impossible ops skipped) */
  notes: string[];
  /** rows the facts considered, after the dashboard's filters */
  rowCount: number;
}

/** One deterministic finding of the automatic insight scan. */
export interface DiscoveredInsight {
  id: string;
  kind: "trend" | "anomaly" | "concentration" | "correlation" | "change" | "quality";
  /** grounded title with real numbers, deterministic */
  title: string;
  /** one or two sentences, deterministic */
  detail: string;
  /** the typed fact (numbers) for rendering and AI phrasing */
  fact: AssistantFactDto;
  /** the natural next question */
  followUp: string;
}

/** Executive summary material, computed before any prose exists. */
export interface ExecutiveMaterial {
  facts: AssistantFactDto[];
  /** the dataset the summary speaks for */
  datasetName: string;
  rowCount: number;
}
