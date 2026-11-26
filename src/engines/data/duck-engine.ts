/**
 * ATELIER — DUCKDB ENGINE
 * Layer 1 (data engine), browser-side only.
 *
 * Optional SQL accelerator backed by DuckDB-Wasm (loaded lazily from the
 * local /public/duckdb directory — zero network access). It never
 * participates in import parsing or profiling (both delegate to the JS
 * engine); it answers aggregate queries over datasets that the facade
 * registered as DuckDB tables. Every failure is silent: the engine
 * reports `lastQueryFailed` / returns empty results so the facade can
 * fall back to the deterministic JS path.
 *
 * The library is imported DYNAMICALLY inside ensureInit() so it never
 * loads during SSR; only type imports sit at module scope (erased at
 * compile time).
 */

import { rowsToCsv } from "./csv";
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
import type { AsyncDuckDB, AsyncDuckDBConnection } from "@duckdb/duckdb-wasm";

/** Served from /public/duckdb (copied at scaffold time). */
const WORKER_URL = "/duckdb/duckdb-browser-mvp.worker.js";
const WASM_URL = "/duckdb/duckdb-mvp.wasm";

/** Small tolerance on top of the requested limit so ties survive trimming. */
const LIMIT_TOLERANCE = 10;
/** Labels are truncated to keep chart axes readable (matches js-engine). */
const LABEL_MAX = 40;

/** Dataset registration payload (mirrors the facade signature). */
export interface RegisterDatasetArgs {
  id: string;
  name: string;
  columns: DataColumn[];
  rows: CellValue[][];
}

/** Map an arbitrary dataset id onto a safe SQL table name. */
function sanitizeTableName(id: string): string {
  let t = id.replace(/[^a-zA-Z0-9_]/g, "_");
  if (!/^[a-zA-Z_]/.test(t)) t = "t" + t; // must start with a letter or _
  return t === "" ? "t" : t;
}

/** Double-quote a SQL identifier, doubling embedded quotes. */
function sqlQuote(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/**
 * Map an aggregation op onto its DuckDB SQL expression (phase 6 adds
 * distinct counts, medians, deviations, variances and percentiles; the
 * JS fallback covers anything SQL cannot express).
 */
function sqlAggregate(op: AggregateParams["op"], metric: string, percentileP: number): string {
  const col = sqlQuote(metric);
  switch (op) {
    case "sum":
      return `SUM(${col})`;
    case "avg":
      return `AVG(${col})`;
    case "min":
      return `MIN(${col})`;
    case "max":
      return `MAX(${col})`;
    case "count-distinct":
      return `COUNT(DISTINCT ${col})`;
    case "median":
      return `MEDIAN(${col})`;
    case "stddev":
      return `STDDEV_SAMP(${col})`;
    case "variance":
      return `VAR_SAMP(${col})`;
    case "percentile":
      return `QUANTILE_CONT(${col}, ${(Math.max(0, Math.min(100, percentileP)) / 100).toFixed(4)})`;
    default:
      return `COUNT(*)`;
  }
}

/**
 * DuckDB returns Date objects for DATE columns — normalise every label
 * to a string and ISO-format dates so they match the JS engine output.
 */
function labelOf(raw: unknown): string {
  if (raw instanceof Date) {
    try {
      return raw.toISOString().slice(0, 10);
    } catch {
      return String(raw); // invalid date objects
    }
  }
  return raw === null || raw === undefined ? "" : String(raw);
}

export class DuckDataEngine implements DataEngine {
  readonly name = "DuckDB-Wasm";
  readonly id = "duckdb" as const;

  private db: AsyncDuckDB | null = null;
  private conn: AsyncDuckDBConnection | null = null;
  private initPromise: Promise<boolean> | null = null;
  private tables = new Map<string, string>(); // datasetId → table name
  private lastFailed = false;

  /** True when the most recent aggregate query hit an anomaly. */
  get lastQueryFailed(): boolean {
    return this.lastFailed;
  }

  /**
   * Lazily create the worker, instantiate the wasm module and open a
   * connection. Idempotent: concurrent callers share one attempt.
   * Never throws — answers false when DuckDB is unavailable.
   */
  ensureInit(): Promise<boolean> {
    if (!this.initPromise) this.initPromise = this.init();
    return this.initPromise;
  }

  private async init(): Promise<boolean> {
    if (typeof Worker === "undefined") return false; // SSR / non-browser
    let worker: Worker | null = null;
    try {
      const duckdb = await import("@duckdb/duckdb-wasm"); // dynamic only
      worker = new Worker(WORKER_URL);
      const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
      await db.instantiate(WASM_URL);
      this.conn = await db.connect();
      this.db = db;
      return true;
    } catch {
      this.db = null;
      this.conn = null;
      if (worker) {
        try {
          worker.terminate();
        } catch {
          /* best effort cleanup */
        }
      }
      return false;
    }
  }

  // -- DataEngine: parsing & profiling always go through the JS engine ----

  parse(
    file: File,
    onProgress?: (fraction: number) => void,
    options?: ParseOptions,
  ): Promise<ParsedDataset> {
    return jsEngine.parse(file, onProgress, options);
  }

  profile(
    columns: DataColumn[],
    rows: CellValue[][],
  ): ReturnType<DataEngine["profile"]> {
    return jsEngine.profile(columns, rows);
  }

  // -- Dataset registration ------------------------------------------------

  /** True when the given dataset id currently has a DuckDB table. */
  isRegistered(datasetId?: string | null): boolean {
    return datasetId != null && datasetId !== "" && this.tables.has(datasetId);
  }

  /**
   * Register a parsed dataset as a DuckDB table (CSV round-trip).
   * Must be called only after ensureInit() resolved to true.
   * Returns false on any error; never throws.
   */
  async registerDataset(ds: RegisterDatasetArgs): Promise<boolean> {
    if (!this.db || !this.conn) return false;
    try {
      const tableName = sanitizeTableName(ds.id);
      const fileName = `${tableName}_data.csv`;
      await this.db.registerFileText(fileName, rowsToCsv(ds.columns, ds.rows));
      await this.conn.query(
        `CREATE OR REPLACE TABLE ${sqlQuote(tableName)} AS ` +
          `SELECT * FROM read_csv_auto('${fileName}', header=true)`,
      );
      this.tables.set(ds.id, tableName);
      return true;
    } catch {
      return false;
    }
  }

  // -- Aggregation ---------------------------------------------------------

  /**
   * Aggregate via SQL when the dataset is registered. Returns [] when
   * unregistered or on ANY anomaly (also flags lastQueryFailed) so the
   * facade can fall back to the JS engine.
   */
  async aggregate(params: AggregateParams): Promise<AggregatePoint[]> {
    this.lastFailed = false;
    const table = params.datasetId ? this.tables.get(params.datasetId) : undefined;
    if (!this.conn || !table) return [];

    try {
      const limit = Math.max(1, params.limit ?? 8);
      const metricExpr =
        params.metric != null && params.op !== "count"
          ? sqlAggregate(params.op, params.metric, params.percentileP ?? 50)
          : "COUNT(*)";
      // The group label is CAST to VARCHAR so DATE columns serialise as
      // ISO text ("2026-07-25") instead of arrow epoch numbers — the JS
      // engine's label form, which every consumer upstream expects.
      const sql =
        `SELECT CAST(${sqlQuote(params.groupBy)} AS VARCHAR) AS label, ${metricExpr} AS value ` +
        `FROM ${sqlQuote(table)} GROUP BY 1 ` +
        `ORDER BY value DESC, label ASC LIMIT ${limit + LIMIT_TOLERANCE}`;

      const result = await this.conn.query(sql);
      const rawRows: unknown[] = result.toArray() as unknown[];

      const points: AggregatePoint[] = [];
      for (const row of rawRows) {
        const record = row as { label?: unknown; value?: unknown };
        const value = Number(record.value); // aggregates may arrive as BigInt
        if (!Number.isFinite(value)) throw new Error("non-finite aggregate value");
        const label = labelOf(record.label);
        points.push({
          label: label.length > LABEL_MAX ? label.slice(0, LABEL_MAX) : label,
          value,
        });
      }

      // DuckDB found nothing although rows exist → something is off.
      if (points.length === 0 && params.rows.length > 0) {
        this.lastFailed = true;
        return [];
      }

      // Deterministic ordering (value DESC, label ASC) then trim to limit.
      points.sort(
        (a, b) => b.value - a.value || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0),
      );
      return points.slice(0, limit);
    } catch {
      this.lastFailed = true;
      return [];
    }
  }

  // -- Recovery --------------------------------------------------------------

  /** Tear down the worker and clear all registrations. */
  async reset(): Promise<void> {
    const db = this.db;
    this.db = null;
    this.conn = null;
    this.initPromise = null;
    this.tables.clear();
    this.lastFailed = false;
    if (db) {
      try {
        await db.terminate();
      } catch {
        /* best effort cleanup */
      }
    }
  }
}

/** Shared DuckDB engine instance. */
export const duckEngine = new DuckDataEngine();

/** Error recovery hook: kills the worker so a later warm-up can retry. */
export function resetDuck(): void {
  void duckEngine.reset();
}
