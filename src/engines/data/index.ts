/**
 * ATELIER — DATA ENGINE FACADE
 * Layer 1 of the architecture (import / parse / profile / aggregate).
 *
 * The ONLY module the UI is meant to talk to. It keeps a tiny engine
 * state machine (JS engine always available; DuckDB-Wasm as an optional
 * accelerator), routes aggregation to the active engine with a
 * deterministic JS fallback, and re-exports the profiler and shared
 * types. Nothing here touches React, styling or the network.
 */

import { duckEngine } from "./duck-engine";
import { profileDataset } from "./infer";
import { jsEngine } from "./js-engine";
import type {
  AggregateParams,
  AggregatePoint,
  CellValue,
  DataColumn,
  DataEngine,
  ParseOptions,
  ParsedDataset,
} from "./types";

/* ------------------------------------------------------------------ *
 * Engine state
 * ------------------------------------------------------------------ */

export interface EngineState {
  active: "js" | "duckdb";
  duckdb: "idle" | "loading" | "ready" | "unavailable";
}

let state: EngineState = { active: "js", duckdb: "idle" };
const listeners = new Set<(s: EngineState) => void>();

/** Mutate the state and notify subscribers (listener errors are contained). */
function setState(patch: Partial<EngineState>): void {
  state = { ...state, ...patch };
  for (const fn of listeners) {
    try {
      fn(state);
    } catch {
      /* a broken listener must never break the engine */
    }
  }
}

/** Current engine state snapshot. */
export function getEngineState(): EngineState {
  return state;
}

/** Subscribe to engine state changes; returns the unsubscribe function. */
export function subscribeEngineState(fn: (s: EngineState) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/* ------------------------------------------------------------------ *
 * DuckDB warm-up
 * ------------------------------------------------------------------ */

/**
 * Fire-and-forget DuckDB-Wasm initialisation: idle/loading → ready or
 * unavailable. Idempotent (no double init); never throws.
 */
export function warmUpDuck(): void {
  if (state.duckdb === "loading" || state.duckdb === "ready") return; // guard double-init
  setState({ duckdb: "loading" });
  void duckEngine
    .ensureInit()
    .then((ok) => {
      if (ok) {
        setState({ active: "duckdb", duckdb: "ready" });
        console.info("[atelier] DuckDB-Wasm ready — SQL acceleration enabled.");
      } else {
        setState({ active: "js", duckdb: "unavailable" });
        console.info("[atelier] DuckDB-Wasm unavailable — using the built-in engine.");
      }
    })
    .catch(() => {
      setState({ active: "js", duckdb: "unavailable" });
    });
}

/** Error recovery: tear DuckDB down and return to the idle state. */
export function resetDuck(): void {
  setState({ active: "js", duckdb: "idle" });
  void duckEngine.reset();
}

/* ------------------------------------------------------------------ *
 * Routing
 * ------------------------------------------------------------------ */

/** The active engine (DuckDB once ready, otherwise the JS engine). */
export function getActiveEngine(): DataEngine {
  return state.duckdb === "ready" ? duckEngine : jsEngine;
}

/**
 * Import a file — ALWAYS through the JS engine: it is the reliable path
 * with streaming progress (DuckDB does not participate in parsing).
 * Options override the automatic encoding / delimiter / header / sheet
 * detection; anything undefined is auto-detected.
 */
export function parseFile(
  file: File,
  onProgress?: (fraction: number) => void,
  options?: ParseOptions,
): Promise<ParsedDataset> {
  return jsEngine.parse(file, onProgress, options);
}

/**
 * Aggregate via the ACTIVE engine. When DuckDB is ready AND the dataset
 * is registered there, SQL answers first; any doubt (throw, empty
 * result, failed query) falls back to the JS engine. Deterministic
 * correctness beats which engine replies.
 */
export async function aggregate(params: AggregateParams): Promise<AggregatePoint[]> {
  if (state.duckdb === "ready" && duckEngine.isRegistered(params.datasetId)) {
    try {
      const points = await duckEngine.aggregate(params);
      if (points.length > 0 && !duckEngine.lastQueryFailed) return points;
    } catch {
      /* fall through to the JS engine */
    }
  }
  return jsEngine.aggregate(params);
}

/**
 * Best-effort dataset registration for DuckDB acceleration. Initialises
 * DuckDB when needed, marks it ready, and swallows every error.
 */
export async function registerDatasetForDuck(ds: {
  id: string;
  name: string;
  columns: DataColumn[];
  rows: CellValue[][];
}): Promise<void> {
  try {
    const ok = await duckEngine.ensureInit();
    if (!ok) return;
    if (state.duckdb !== "ready") setState({ active: "duckdb", duckdb: "ready" });
    await duckEngine.registerDataset(ds);
  } catch {
    /* best effort by contract */
  }
}

/* ------------------------------------------------------------------ *
 * Re-exports (single import surface for the UI)
 * ------------------------------------------------------------------ */

/** The JS profiler (used for live profiling of edited datasets). */
export { profileDataset };
export { createSampleFile, createRelationalSampleFiles } from "./sample";
export type {
  CellValue,
  ColumnType,
  DataColumn,
  DataEngine,
  DatasetProfile,
  ParsedDataset,
  AggregateParams,
  AggregatePoint,
} from "./types";

/* ------------------------------------------------------------------ *
 * Phase 2 — deterministic dataset intelligence & import detection
 * ------------------------------------------------------------------ */

/** Recompute the intelligence report (also for persisted phase-1 datasets). */
export { buildIntelligence } from "./intelligence";
export type {
  ParseOptions,
  ImportDiagnostics,
  ImportWarning,
  SemanticRole,
  NumericPresentation,
  DateGrain,
  SuggestionKind,
  KpiCandidate,
  AnalysisSuggestion,
  ColumnRelationship,
  DerivedMeasure,
  DataQualityReport,
  IntelligenceReport,
} from "./types";

/* ------------------------------------------------------------------ *
 * PHASE 6 — calculated fields, transformations & resolution
 * ------------------------------------------------------------------ */

export { resolveDataset, invalidateResolution, nameConflicts } from "./resolve";
export { applyTransforms, uniqueColumnName } from "./transform";
export { foldCells, foldNumbers, aggregateLabel } from "./aggregate-utils";
export type { TransformReport, TransformState } from "./transform";
export type {
  CalculatedField,
  TransformStep,
  FilterOperator,
  MissingStrategy,
  DatePart,
} from "./types";
export {
  parseFormula,
  validateFormula,
  referencedColumns,
  runAggregateFormula,
  runRowFormula,
  functionCatalogue,
  lookupFunction,
  buildColumnIndex,
  evaluateRow,
  evaluateAggregate,
} from "./formula";
export type {
  ValidationResult,
  ValidationContext,
  ParseResult,
  ColumnIndex,
  EvalResult,
  FormulaError,
  FormulaType,
  FormulaValue,
  Token,
} from "./formula";

/* ------------------------------------------------------------------ *
 * PHASE 8 — data relationships & multi-table analytics
 * ------------------------------------------------------------------ */

export {
  computeJoin,
  computeJoinChain,
  computeUnion,
  detectRelationshipCandidates,
  planUnifiedWorkspace,
  blendName,
  describeRecipe,
  BLEND_ROW_CAP,
} from "./relationships";
export type {
  GridLike,
  JoinResult,
  UnionResult,
  UnionStats,
  ColumnSource,
  ResolvedJoinHop,
  WorkspacePlan,
} from "./relationships";
export type {
  JoinType,
  JoinHop,
  JoinHopStats,
  Relationship,
  RelationshipCardinality,
  RelationshipCandidate,
  DerivationRecipe,
} from "./types";
