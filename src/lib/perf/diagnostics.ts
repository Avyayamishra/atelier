/**
 * ATELIER — THE DIAGNOSTICS SUITE (phase 12)
 *
 * The studio keeps a small room of instruments: a CSV writer, an Excel
 * reader, a local database, a worker offloader, a raster export path, a
 * memory conscience, a storage quota and a network journal. This module
 * is the mirror hung in that room — nine quiet self-tests, each timed
 * with performance.now(), each wrapped so that a broken probe becomes an
 * honest "fail" line instead of a thrown error that could unsettle the
 * room it was measuring.
 *
 * A "skip" is not a fault: it is a capability this browser simply does
 * not offer (Web Workers, heap reporting, a storage estimate…), and it
 * is reported with the same calm as a pass. The results are observations,
 * not grades — the room reports what it saw, on this device, and the
 * reader decides. Nothing the suite learns ever leaves the device.
 */

import { parseCsv, rowsToCsv } from "@/engines/data/csv";
import type { CellValue, DataColumn } from "@/engines/data/types";
import { parseXlsx } from "@/engines/data/xlsx";
import { compatDeficits, compatReport, type CompatReport } from "@/lib/perf/compat";
import { perfCacheStats } from "@/lib/perf/caches";
import { heavyStatus } from "@/lib/perf/heavy";
import { formatBytes, readMemory, type MemoryReading } from "@/lib/perf/memory";
import { getNetworkJournal } from "@/lib/privacy/network-journal";

/* ------------------------------------------------------------------ *
 * The report shapes
 * ------------------------------------------------------------------ */

export interface DiagnosticCheck {
  id: string;
  /** human name, e.g. "CSV round-trip" */
  title: string;
  /** one-line result explanation (written AFTER running) */
  detail: string;
  status: "pass" | "warn" | "fail" | "skip";
  durationMs: number;
  /** true when a skip is expected on some browsers (not a fault) */
  optional?: boolean;
}

export interface DiagnosticsReport {
  checks: DiagnosticCheck[];
  ranAt: number;
  memory: MemoryReading;
  compat: CompatReport;
  deficits: string[];
  heavy: "off-thread" | "main-thread";
  cacheTracked: number;
  outboundRequests: number;
  /** one honest sentence, e.g. "8 of 9 checks passed — 1 skipped (…)" */
  summary: string;
}

/** What one probe decided, before timing and identity are attached. */
interface CheckOutcome {
  status: DiagnosticCheck["status"];
  detail: string;
}

/** One probe of the suite: how to describe it, and how to run it. */
interface CheckSpec {
  id: string;
  title: string;
  /** true when a skip is the honest answer on some browsers */
  optional?: boolean;
  run: () => Promise<CheckOutcome>;
}

/* ------------------------------------------------------------------ *
 * Small, calm helpers
 * ------------------------------------------------------------------ */

/** A failure detail never carries a stack trace — one plain sentence. */
function describeError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error.length > 0) return error;
  return "an unexpected failure";
}

/** The first cell at which two string grids disagree, or null when equal. */
function firstTextDifference(expected: string[][], found: string[][]): string | null {
  if (expected.length !== found.length) {
    return `row count differs — expected ${expected.length}, found ${found.length}`;
  }
  for (let r = 0; r < expected.length; r++) {
    for (let c = 0; c < expected[r].length; c++) {
      const want = expected[r][c];
      const got = found[r]?.[c] ?? "<absent>";
      if (want !== got) {
        return `row ${r + 1}, column ${c + 1} differs — expected "${want}", found "${got}"`;
      }
    }
  }
  return null;
}

/* ------------------------------------------------------------------ *
 * The nine probes
 * ------------------------------------------------------------------ */

/**
 * 1. csv-round-trip — the writer and the reader must agree. A tiny grid
 * with the two shapes that break naive CSV code — a quoted value that
 * carries commas, and a null — is serialized, reparsed and compared.
 */
async function checkCsvRoundTrip(): Promise<CheckOutcome> {
  const columns: DataColumn[] = [
    { name: "Region", type: "text" },
    { name: "Sales", type: "number" },
    { name: "Active", type: "boolean" },
  ];
  const rows: CellValue[][] = [
    ["EMEA, North & South", 1250, true],
    ["APAC", null, false],
    ["Americas", 860, null],
  ];

  const text = rowsToCsv(columns, rows);
  const parsed = parseCsv(text, { delimiter: "," });

  const expectedHeaders = columns.map((column) => column.name);
  if (
    parsed.headers.length !== expectedHeaders.length ||
    parsed.headers.some((header, index) => header !== expectedHeaders[index])
  ) {
    return {
      status: "fail",
      detail: `Headers diverged — expected "${expectedHeaders.join(", ")}", found "${parsed.headers.join(", ")}".`,
    };
  }

  const expectedRows = [
    ["EMEA, North & South", "1250", "true"],
    ["APAC", "", "false"],
    ["Americas", "860", ""],
  ];
  const difference = firstTextDifference(expectedRows, parsed.rows);
  if (difference) {
    return { status: "fail", detail: `The round-trip diverged — ${difference}.` };
  }

  return {
    status: "pass",
    detail: `Serialized and reparsed — headers and all ${rows.length} rows match, quoted commas and nulls intact.`,
  };
}

/**
 * 2. xlsx-parse — the studio's Excel path, exercised end to end on this
 * device: a workbook is written with SheetJS, wrapped as a File exactly
 * the way a real import hands it over, and reparsed through the app's
 * own engine. Skips where a File cannot be constructed.
 */
async function checkXlsxParse(): Promise<CheckOutcome> {
  const XLSX = await import("xlsx"); // dynamic: keeps SheetJS out of every bundle that never opens a workbook
  const sheet = XLSX.utils.aoa_to_sheet([
    ["Region", "Sales", "Active"],
    ["EMEA", 1250, true],
    ["APAC", 980, false],
  ]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Probe");
  const written = XLSX.write(workbook, { bookType: "xlsx", type: "array" }) as ArrayBuffer;

  let buffer: ArrayBuffer;
  try {
    // The real import path hands the engine a File; mirror it here.
    const file = new File([written], "probe.xlsx");
    buffer = await file.arrayBuffer();
  } catch {
    return {
      status: "skip",
      detail: "A File could not be constructed in this environment, so the Excel path was not probed.",
    };
  }

  const parsed = await parseXlsx(buffer);
  const expectedHeaders = ["Region", "Sales", "Active"];
  if (
    parsed.headers.length !== expectedHeaders.length ||
    parsed.headers.some((header, index) => header !== expectedHeaders[index])
  ) {
    return {
      status: "fail",
      detail: `Headers diverged — found "${parsed.headers.join(", ")}".`,
    };
  }
  if (parsed.rows.length !== 2) {
    return {
      status: "fail",
      detail: `Row count diverged — expected 2 data rows, found ${parsed.rows.length}.`,
    };
  }
  const [first, second] = parsed.rows;
  if (
    first[0] !== "EMEA" ||
    first[1] !== 1250 ||
    first[2] !== true ||
    second[0] !== "APAC" ||
    second[1] !== 980 ||
    second[2] !== false
  ) {
    return {
      status: "fail",
      detail: "Cell values diverged on reparse — the reader is not returning what was written.",
    };
  }

  return {
    status: "pass",
    detail: `A 3-column workbook was written, wrapped as probe.xlsx and reparsed through the studio's engine — ${parsed.rows.length} data rows, values intact.`,
  };
}

/**
 * 3. indexeddb-cycle — the persistence layer's contract in miniature:
 * write, read back, delete, and confirm the gone. The probe lives in a
 * dedicated database ("atelier-diagnostics") so it never touches project
 * data, and it cleans up after itself either way.
 */
const PROBE_DB = "atelier-diagnostics";
const PROBE_STORE = "probes";
const PROBE_KEY = "self-test";
const PROBE_NOTE = "atelier-self-test-record";

function openProbeDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(PROBE_DB, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(PROBE_STORE)) {
        request.result.createObjectStore(PROBE_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("the probe database could not be opened"));
    request.onblocked = () =>
      reject(new Error("the probe database was blocked by another connection"));
  });
}

/** One request against the probe store, in its own transaction. */
function probeStore<T>(db: IDBDatabase, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(PROBE_STORE, "readwrite");
    const request = run(transaction.objectStore(PROBE_STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("the probe request failed"));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("the probe transaction was aborted"));
  });
}

async function checkIndexedDbCycle(): Promise<CheckOutcome> {
  if (typeof indexedDB === "undefined") {
    return {
      status: "skip",
      detail: "IndexedDB is unavailable — projects cannot be saved on this device.",
    };
  }

  let db: IDBDatabase | null = null;
  try {
    db = await openProbeDatabase();
    await probeStore(db, (store) => store.put({ id: PROBE_KEY, note: PROBE_NOTE }));
    const stored = await probeStore<unknown>(db, (store) => store.get(PROBE_KEY));
    const note = (stored as { note?: unknown } | undefined)?.note;
    if (note !== PROBE_NOTE) {
      return {
        status: "fail",
        detail: "The written record did not read back as it was stored.",
      };
    }
    await probeStore(db, (store) => store.delete(PROBE_KEY));
    const after = await probeStore<unknown>(db, (store) => store.get(PROBE_KEY));
    if (after !== undefined) {
      return {
        status: "fail",
        detail: "The deleted record is still present — the delete did not take.",
      };
    }
    return {
      status: "pass",
      detail: "A record was written, read back and confirmed gone in a dedicated probe database.",
    };
  } finally {
    // Leave the room as it was found, best effort.
    try {
      db?.close();
    } catch {
      /* already closed */
    }
    try {
      void indexedDB.deleteDatabase(PROBE_DB);
    } catch {
      /* cleanup is best-effort */
    }
  }
}

/**
 * 4. worker-spawn — the offloader's promise, proven live: a throwaway
 * data-URL worker echoes a token. The offloader's own status is read
 * beside it (it engages lazily, so "main-thread" before first heavy call
 * is not a fault — the session notes carry the current truth).
 */
const WORKER_TOKEN = "atelier-probe-token";
const WORKER_SOURCE =
  "data:text/javascript;charset=utf-8,self.onmessage=e=>self.postMessage(e.data)";

async function checkWorkerSpawn(): Promise<CheckOutcome> {
  const heavy = heavyStatus();
  if (typeof Worker === "undefined" || !compatReport().workers) {
    return {
      status: "skip",
      detail: "Web Workers are unavailable — calculations stay on the main thread.",
    };
  }

  return new Promise<CheckOutcome>((resolve) => {
    const started = performance.now();
    let worker: Worker | null = null;
    let settled = false;
    const timer = setTimeout(() => {
      finish("fail", "The probe worker was spawned but did not echo within 800 ms.");
    }, 800);

    const finish = (status: "pass" | "fail", detail: string): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        worker?.terminate();
      } catch {
        /* already gone */
      }
      resolve({ status, detail });
    };

    try {
      worker = new Worker(WORKER_SOURCE);
    } catch (error) {
      finish("fail", `The probe worker could not be spawned (${describeError(error)}).`);
      return;
    }

    worker.addEventListener("message", (event: MessageEvent) => {
      if (event.data === WORKER_TOKEN) {
        finish(
          "pass",
          `The probe worker echoed the token in ${Math.max(1, Math.round(performance.now() - started))} ms; the offloader reports "${heavy}".`,
        );
      } else {
        finish("fail", "The probe worker replied with something other than the token.");
      }
    });
    worker.addEventListener("error", () => {
      finish("fail", "The probe worker raised an error before echoing.");
    });
    worker.postMessage(WORKER_TOKEN);
  });
}

/**
 * 5. memory-reporting — the conscience's own line: an honest heap reading
 * where the browser offers one (Chromium family), a plain skip elsewhere.
 */
async function checkMemoryReporting(): Promise<CheckOutcome> {
  const reading = readMemory();
  if (reading.usedJSHeapSize === null) {
    return {
      status: "skip",
      detail: "This browser does not report JS heap usage — the memory line stays honest about that.",
    };
  }
  const limit =
    reading.jsHeapSizeLimit !== null ? ` of a ${formatBytes(reading.jsHeapSizeLimit)} limit` : "";
  const device =
    reading.deviceMemory !== null ? `; device reports about ${reading.deviceMemory} GiB of RAM` : "";
  return {
    status: "pass",
    detail: `JS heap in use: ${formatBytes(reading.usedJSHeapSize)}${limit}${device}.`,
  };
}

/**
 * 6. export-urls — the raster path's two crutches: a canvas that yields a
 * PNG data URL (html-to-image hands its result to the download path as
 * one), and URL.createObjectURL for blob-backed downloads.
 */
async function checkExportUrls(): Promise<CheckOutcome> {
  const canvas = document.createElement("canvas");
  canvas.width = 2;
  canvas.height = 2;
  const context = canvas.getContext("2d");
  if (!context) {
    return {
      status: "fail",
      detail: "A 2D canvas context could not be created, so rasters cannot be exported on this device.",
    };
  }

  context.fillStyle = "#a4863c"; // the studio's gold, as a 2x2 swatch
  context.fillRect(0, 0, 2, 2);

  let dataUrl = "";
  try {
    dataUrl = canvas.toDataURL("image/png");
  } catch {
    return {
      status: "fail",
      detail: "canvas.toDataURL threw — the raster export path is unavailable here.",
    };
  }

  const hasPng = typeof dataUrl === "string" && dataUrl.startsWith("data:image/png");
  const hasObjectUrls = typeof URL !== "undefined" && typeof URL.createObjectURL === "function";
  if (!hasPng) {
    return {
      status: "fail",
      detail: "The canvas did not produce a PNG data URL — the raster export path is broken here.",
    };
  }
  if (!hasObjectUrls) {
    return {
      status: "warn",
      detail: "PNG data URLs work; URL.createObjectURL is missing, so blob-backed downloads degrade.",
    };
  }
  return {
    status: "pass",
    detail: "A 2x2 raster exported as a PNG data URL; object URLs are available for file downloads.",
  };
}

/**
 * 7. storage-quota — how much of the origin's allowance the studio's
 * projects are occupying, when the browser volunteers the number.
 */
async function checkStorageQuota(): Promise<CheckOutcome> {
  const storage = (navigator as Navigator & { storage?: StorageManager }).storage;
  if (!storage || typeof storage.estimate !== "function") {
    return {
      status: "skip",
      detail: "This browser does not report storage quota.",
    };
  }

  const estimate = await storage.estimate();
  const usage = estimate.usage ?? 0;
  const quota = estimate.quota ?? 0;
  if (quota > 0) {
    const percent = Math.min(100, Math.round((usage / quota) * 100));
    return {
      status: "pass",
      detail: `Origin storage: ${formatBytes(usage)} used of ${formatBytes(quota)} available (${percent}% taken).`,
    };
  }
  return {
    status: "pass",
    detail: `Origin storage: ${formatBytes(usage)} used; the quota itself was not reported.`,
  };
}

/**
 * 8. privacy-network-journal — an observation, not a test: what the
 * journal has seen leave the app this session. It always passes, because
 * it is the studio reporting on itself.
 */
async function checkPrivacyJournal(): Promise<CheckOutcome> {
  const journal = getNetworkJournal();
  const requests = journal.outboundCount;
  const aiCalls = journal.entries.filter((entry) => entry.ai).length;
  const noun = requests === 1 ? "request" : "requests";
  const consent = aiCalls > 0 ? ", made with consent" : "";
  return {
    status: "pass",
    detail: `${requests} outbound ${noun} this session (${aiCalls} AI${consent}).`,
  };
}

/**
 * 9. cache-occupancy — how many datasets currently hold derived views in
 * the performance caches. An observation, not a test.
 */
async function checkCacheOccupancy(): Promise<CheckOutcome> {
  const datasets = perfCacheStats().datasetsTracked;
  return {
    status: "pass",
    detail: `${datasets} ${datasets === 1 ? "dataset holds" : "datasets hold"} cached derived views (column maps, filtered rows).`,
  };
}

/* ------------------------------------------------------------------ *
 * The suite, and its execution
 * ------------------------------------------------------------------ */

/** The nine probes, in reading order. */
const SUITE: CheckSpec[] = [
  { id: "csv-round-trip", title: "CSV round-trip", run: checkCsvRoundTrip },
  { id: "xlsx-parse", title: "XLSX parse", optional: true, run: checkXlsxParse },
  { id: "indexeddb-cycle", title: "IndexedDB cycle", optional: true, run: checkIndexedDbCycle },
  { id: "worker-spawn", title: "Worker spawn", optional: true, run: checkWorkerSpawn },
  { id: "memory-reporting", title: "Memory reporting", optional: true, run: checkMemoryReporting },
  { id: "export-urls", title: "Export URLs", run: checkExportUrls },
  { id: "storage-quota", title: "Storage quota", optional: true, run: checkStorageQuota },
  { id: "privacy-network-journal", title: "Network journal", run: checkPrivacyJournal },
  { id: "cache-occupancy", title: "Cache occupancy", run: checkCacheOccupancy },
];

/**
 * The ordered roster (id + title only), so the room can list the suite by
 * name while it is still running and no result exists yet.
 */
export const DIAGNOSTIC_CHECK_LIST: ReadonlyArray<{ id: string; title: string }> = SUITE.map(
  ({ id, title }) => ({ id, title }),
);

/** Run one probe, timed; a thrown error becomes a calm "fail" line. */
async function executeCheck(spec: CheckSpec): Promise<DiagnosticCheck> {
  const started = performance.now();
  let outcome: CheckOutcome;
  try {
    outcome = await spec.run();
  } catch (error) {
    outcome = { status: "fail", detail: `The check could not complete (${describeError(error)}).` };
  }
  return {
    id: spec.id,
    title: spec.title,
    status: outcome.status,
    detail: outcome.detail,
    durationMs: Math.max(0, Math.round(performance.now() - started)),
    ...(spec.optional === true ? { optional: true } : {}),
  };
}

/** One honest sentence about what the suite just saw. */
function composeSummary(checks: DiagnosticCheck[]): string {
  const passed = checks.filter((check) => check.status === "pass").length;
  const failed = checks.filter((check) => check.status === "fail").length;
  const warned = checks.filter((check) => check.status === "warn").length;
  const skipped = checks.filter((check) => check.status === "skip").length;

  let summary = `${passed} of ${checks.length} checks passed`;
  if (failed > 0) summary += ` — ${failed} failed`;
  if (warned > 0) summary += ` — ${warned} warned`;
  if (skipped > 0) {
    const names = checks
      .filter((check) => check.status === "skip")
      .map((check) => check.title.toLowerCase())
      .join(", ");
    summary += ` — ${skipped} skipped (${names})`;
  }
  return summary;
}

/**
 * Run the whole suite, sequentially and on this device. Resolves with the
 * report — never rejects: every failure was already caught and filed as
 * an honest line in it. Alongside the checks the report carries a fresh
 * snapshot of the session's memory, compatibilities, caches, the
 * offloader's state and the network journal's count.
 */
export async function runDiagnostics(): Promise<DiagnosticsReport> {
  const checks: DiagnosticCheck[] = [];
  for (const spec of SUITE) {
    checks.push(await executeCheck(spec));
  }

  const journal = getNetworkJournal();
  return {
    checks,
    ranAt: Date.now(),
    memory: readMemory(),
    compat: compatReport(),
    deficits: compatDeficits(),
    heavy: heavyStatus(),
    cacheTracked: perfCacheStats().datasetsTracked,
    outboundRequests: journal.outboundCount,
    summary: composeSummary(checks),
  };
}
