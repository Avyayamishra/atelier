/**
 * ATELIER — PROJECT MANAGEMENT TYPES
 * The layer that connects the three engines and handles local persistence.
 * Projects and datasets are stored in IndexedDB on the user's device.
 */

import type { CanvasDoc, DashboardDoc } from "@/engines/editor/types";
import type {
  CalculatedField,
  CellValue,
  DataColumn,
  DatasetProfile,
  DerivationRecipe,
  ImportDiagnostics,
  IntelligenceReport,
  Relationship,
  TransformStep,
} from "@/engines/data/types";

/** Lightweight dataset descriptor carried on the project record. */
export interface DatasetSummary {
  id: string;
  name: string;
  kind: "csv" | "xlsx" | "derived";
  rowCount: number;
  sizeBytes: number;
}

export interface ProjectMeta {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  datasetIds: string[];
  datasetSummaries: DatasetSummary[];
  canvas: CanvasDoc;
  /** Phase 3 — the generated dashboard (null until the first generation). */
  dashboard?: DashboardDoc | null;
  /** Phase 8 — the project's data model: relationship edges between datasets. */
  relationships?: Relationship[];
  /** Phase 8 — where each dataset sits in the visual model editor. */
  modelLayout?: Record<string, { x: number; y: number }>;
}

/** Full dataset as stored in IndexedDB (includes the row data). */
export interface DatasetRecord {
  id: string;
  projectId: string;
  name: string;
  sourceName: string;
  kind: "csv" | "xlsx" | "derived";
  sizeBytes: number;
  rowCount: number;
  /** the RAW imported columns + rows — the transform pipeline is derived, never destructive */
  columns: DataColumn[];
  profile: DatasetProfile;
  rows: CellValue[][];
  /** Phase 2 — how the file was read (encoding, delimiter, header…). */
  diagnostics?: ImportDiagnostics;
  /** Phase 2 — the deterministic intelligence study (lazily recomputed). */
  intelligence?: IntelligenceReport;
  /** Phase 6 — reusable calculated fields (formulas) authored on this dataset. */
  calculatedFields?: CalculatedField[];
  /** Phase 6 — the transformation pipeline (rename, filter, pivot…). */
  transforms?: TransformStep[];
  /** Phase 8 — how this derived (blended) dataset was made, when it is one. */
  derivation?: DerivationRecipe;
  /** Phase 8 — bumped every time a derived dataset's grid is recomputed. */
  revision?: number;
}

/** Dataset without the (potentially large) row payload, for list UIs. */
export type DatasetMeta = Omit<DatasetRecord, "rows">;

export type { CalculatedField, TransformStep, Relationship, DerivationRecipe };
