"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Check,
  Circle,
  Compass,
  FileSpreadsheet,
  Layers,
  Loader2,
  Network,
  Plus,
  RotateCcw,
  ShieldCheck,
  TriangleAlert,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Monogram } from "@/components/brand/monogram";
import { DataTable } from "@/components/data/data-table";
import { parseFile, createSampleFile, createRelationalSampleFiles } from "@/engines/data";
import type { ParsedDataset } from "@/engines/data/types";
import { SettingsControls } from "@/components/import/settings-controls";
import { StudySummary } from "@/components/import/study-summary";
import { formatBytes, pluralize } from "@/lib/format";
import {
  addDatasetToProject,
  createProjectFromDatasets,
} from "@/lib/projects/manager";
import { newId } from "@/lib/projects/store";
import type { DatasetRecord } from "@/lib/projects/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/stores/use-app-store";
import { useEditorStore } from "@/stores/use-editor-store";
import { useProjectsStore } from "@/stores/use-projects-store";

/* ------------------------------------------------------------------ *
 * Queue model
 * ------------------------------------------------------------------ */

/** Overrides the user set for one file (anything unset is auto-detected). */
interface FileSettings {
  encoding?: string;
  delimiter?: string;
  hasHeader?: boolean;
  sheetName?: string;
}

interface QueueItem {
  key: string;
  file: File;
  status: "queued" | "working" | "ready" | "error";
  progress: number;
  parsed: ParsedDataset | null;
  error: string | null;
  settings: FileSettings;
}

const ACCEPTED = ["csv", "xlsx", "xls"];
const MAX_BYTES = 200 * 1024 * 1024;

let queueSeq = 0;

const WORK_STEPS = [
  { label: "Reading your file", doneAt: 0.45 },
  { label: "Typing & parsing rows", doneAt: 0.85 },
  { label: "Profiling & studying columns", doneAt: 1.01 },
];

/** Validated before it ever joins the queue. */
function fileError(file: File): string | null {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!ACCEPTED.includes(ext)) {
    return "Only CSV and Excel files (.csv, .xlsx, .xls) can be read.";
  }
  if (file.size > MAX_BYTES) {
    return "This file is over 200 MB. Please choose a smaller file for now.";
  }
  return null;
}

/**
 * The import experience — a single composed moment: drop one file or a
 * hundred, watch Atelier study each (encoding, delimiter, header row,
 * types, statistics, intelligence), review and override how every file is
 * read, then commit. All parsing and profiling happens on the device.
 */
export function ImportDialog() {
  const { importOpen, importMode, importSample, closeImport, activeProjectId, openProject } =
    useAppStore();
  const editorAddDataset = useEditorStore((s) => s.addDataset);

  const [items, setItems] = useState<QueueItem[]>([]);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const lockRef = useRef<string | null>(null); // the item being parsed
  const sampleRef = useRef(false); // sample consumed for this opening

  const reset = useCallback(() => {
    setItems([]);
    setActiveKey(null);
    setName("");
    setSaving(false);
    setDragging(false);
    lockRef.current = null;
  }, []);

  const addFiles = useCallback((files: File[] | FileList) => {
    const fresh: QueueItem[] = [];
    for (const file of Array.from(files)) {
      const error = fileError(file);
      fresh.push({
        key: `q${++queueSeq}`,
        file,
        status: error ? "error" : "queued",
        progress: error ? 0 : 0.05,
        parsed: null,
        error,
        settings: {},
      });
    }
    if (fresh.length === 0) return;
    setItems((prev) => {
      const next = [...prev, ...fresh];
      return next;
    });
    setActiveKey((prevActive) => prevActive ?? fresh[0].key);
    if (fresh[0].status === "queued") {
      setName((prevName) => prevName || fresh[0].file.name.replace(/\.[^.]+$/, ""));
    }
  }, []);

  const removeItem = useCallback((key: string) => {
    setItems((prev) => prev.filter((item) => item.key !== key));
    setActiveKey((prev) => {
      if (prev !== key) return prev;
      return null;
    });
  }, []);

  /** Patch one queue item by key. */
  const patchItem = useCallback((key: string, patch: Partial<QueueItem>) => {
    setItems((prev) =>
      prev.map((item) => (item.key === key ? { ...item, ...patch } : item)),
    );
  }, []);

  /** Parse (or re-parse, with overrides) exactly one queue item. */
  const processItem = useCallback(
    async (key: string) => {
      const item = items.find((i) => i.key === key);
      if (!item) return;
      lockRef.current = key;
      patchItem(key, { status: "working", progress: 0.05, error: null });
      try {
        const parsed = await parseFile(item.file, (fraction) => {
          patchItem(key, { progress: Math.min(1, Math.max(0.05, fraction)) });
        }, item.settings);
        patchItem(key, { status: "ready", progress: 1, parsed });
      } catch (e) {
        patchItem(key, {
          status: "error",
          progress: 0,
          parsed: null,
          error:
            e instanceof Error
              ? e.message
              : "The file could not be read. It may be empty or encoded in an unexpected way.",
        });
      } finally {
        lockRef.current = null;
      }
    },
    [items, patchItem]
  );

  /** Sequential pump: one file studied at a time, in arrival order. */
  useEffect(() => {
    if (!importOpen) return;
    if (lockRef.current !== null) return;
    if (items.some((i) => i.status === "working")) return;
    const next = items.find((i) => i.status === "queued");
    if (!next) return;
    void processItem(next.key);
  }, [items, importOpen, processItem]);

  /** When the active file disappears, look at whatever remains. */
  useEffect(() => {
    if (items.length === 0 || activeKey === null) return;
    if (!items.some((i) => i.key === activeKey)) {
      setActiveKey(items[0]?.key ?? null);
    }
  }, [items, activeKey]);

  /** Default the project name to the first ready file's stem. */
  useEffect(() => {
    if (name.trim() !== "") return;
    const firstReady = items.find((i) => i.status === "ready" && i.parsed);
    if (firstReady?.parsed) setName(firstReady.parsed.name);
  }, [items, name]);

  // Consume the "explore a sample" invitation exactly once per opening;
  // reset when the curtain falls.
  useEffect(() => {
    if (!importOpen) {
      reset();
      sampleRef.current = false;
      return;
    }
    if (importSample && !sampleRef.current) {
      sampleRef.current = true;
      addFiles([createSampleFile()]);
    }
  }, [importOpen, importSample, reset, addFiles]);

  const active = items.find((i) => i.key === activeKey) ?? items[0] ?? null;
  const readyItems = items.filter((i) => i.status === "ready" && i.parsed);
  const totalBytes = items.reduce((sum, i) => sum + i.file.size, 0);
  const hasErrors = items.some((i) => i.status === "error");

  const onConfirm = useCallback(async () => {
    if (readyItems.length === 0) return;
    setSaving(true);
    try {
      const records: DatasetRecord[] = readyItems.map((item) => ({
        id: newId(),
        projectId:
          importMode === "append" && activeProjectId ? activeProjectId : "",
        name: item.parsed!.name,
        sourceName: item.parsed!.sourceName,
        kind: item.parsed!.kind,
        sizeBytes: item.parsed!.sizeBytes,
        rowCount: item.parsed!.profile.rowCount,
        columns: item.parsed!.columns,
        profile: item.parsed!.profile,
        rows: item.parsed!.rows,
        diagnostics: item.parsed!.diagnostics,
        intelligence: item.parsed!.intelligence,
      }));

      if (importMode === "append" && activeProjectId) {
        for (const record of records) {
          await addDatasetToProject(record);
          editorAddDataset(record);
        }
        await useProjectsStore.getState().refresh();
        toast.success(
          records.length === 1 ? "Dataset added" : `${records.length} datasets added`,
          {
            description:
              records.length === 1
                ? `“${records[0].name}” joined the project.`
                : "They joined the project's archive.",
          },
        );
        closeImport();
      } else {
        const meta = await createProjectFromDatasets(name.trim() || records[0].name, records);
        toast.success("Project created", {
          description: `“${meta.name}” is ready — the workspace is opening.`,
        });
        closeImport();
        openProject(meta.id);
      }
    } catch {
      toast.error("Could not save", {
        description:
          "The project could not be written to this device’s local storage. Please try again.",
      });
    } finally {
      setSaving(false);
    }
  }, [
    readyItems,
    name,
    importMode,
    activeProjectId,
    editorAddDataset,
    closeImport,
    openProject,
  ]);

  const typedSummary = useMemo(() => {
    if (!active?.parsed) return "";
    const counts = new Map<string, number>();
    for (const col of active.parsed.columns) {
      counts.set(col.type, (counts.get(col.type) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([type, n]) => `${n} ${type === "boolean" ? "true/false" : type}`)
      .join(", ");
  }, [active]);

  /** Phase 8 — every worksheet of the active workbook, when more wait. */
  const fanoutSheets =
    active?.parsed && active.status === "ready" && active.parsed.diagnostics.sheetNames.length > 1
      ? active.parsed.diagnostics.sheetNames
      : null;

  const confirmLabel =
    importMode === "append"
      ? readyItems.length === 1
        ? "Add dataset"
        : `Add ${readyItems.length} datasets`
      : readyItems.length === 1
        ? "Create project"
        : `Create project · ${readyItems.length} datasets`;

  return (
    <Dialog open={importOpen} onOpenChange={(o) => !o && closeImport()}>
      <DialogContent className="max-h-[92vh] gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <div className="max-h-[92vh] overflow-y-auto">
          {/* ---- Choose files ---- */}
          {items.length === 0 ? (
            <div>
              <DialogHeader className="p-6 pb-5">
                <DialogTitle className="font-display text-2xl font-semibold tracking-tight">
                  {importMode === "append" ? "Add datasets" : "Begin a new project"}
                </DialogTitle>
                <DialogDescription>
                  Drop one file or several — each is read, typed and studied
                  entirely on this device.
                </DialogDescription>
              </DialogHeader>

              <div
                role="button"
                tabIndex={0}
                aria-label="Choose CSV or Excel files, or drop them here"
                onClick={() => inputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    inputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  const files = e.dataTransfer.files;
                  if (files && files.length > 0) addFiles(files);
                }}
                className={cn(
                  "group relative mx-6 flex cursor-pointer flex-col items-center rounded-lg border border-dashed p-10 text-center outline-none transition-all duration-300 ease-luxe",
                  dragging
                    ? "border-gold bg-gold-soft/70 shadow-card"
                    : "border-border bg-card/60 hover:border-gold/60 hover:bg-card"
                )}
              >
                <Monogram size={44} />
                <p className="mt-4 font-display text-xl font-semibold">Drop your files here</p>
                <p className="mt-1 text-xs text-muted-foreground">or</p>
                <Button variant="secondary" size="sm" className="mt-3" tabIndex={-1}>
                  Browse files
                </Button>
                <p className="mt-6 text-[10px] font-medium uppercase tracking-[0.2em] text-muted-foreground">
                  CSV · XLSX · XLS — one or many
                </p>
                <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground/80">
                  Large files take a moment — everything stays on this device.
                </p>
              </div>

              <div className="flex flex-col items-center justify-between gap-3 px-6 py-5 text-[11px] text-muted-foreground sm:flex-row">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="size-3.5 text-gold-strong" />
                  Parsed on this device — never uploaded.
                </span>
                <div className="flex flex-col items-center gap-1.5 sm:items-end">
                  <button
                    type="button"
                    onClick={() => addFiles([createSampleFile()])}
                    className="inline-flex items-center gap-1.5 text-gold-strong underline-offset-4 transition hover:underline"
                  >
                    <Compass className="size-3.5" />
                    No file at hand? Explore a sample
                  </button>
                  <button
                    type="button"
                    onClick={() => addFiles(createRelationalSampleFiles())}
                    className="inline-flex items-center gap-1.5 text-gold-strong underline-offset-4 transition hover:underline"
                  >
                    <Network className="size-3.5" />
                    Explore a relational sample — four connected tables
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* ---- Review ---- */
            <div>
              <DialogHeader className="flex flex-row items-start justify-between space-y-0 p-6 pb-4">
                <div>
                  <DialogTitle className="font-display text-2xl font-semibold leading-tight tracking-tight">
                    {importMode === "append" ? "Review these datasets" : "Review your files"}
                  </DialogTitle>
                  <DialogDescription className="mt-1.5">
                    <span className="tabular">
                      {pluralize(items.length, "file")} · {formatBytes(totalBytes)}
                    </span>
                    <span aria-hidden> — </span>
                    <span>
                      {readyItems.length === items.length
                        ? "all studied. Confirm below, or tune how a file is read."
                        : "Atelier is studying them in order…"}
                    </span>
                  </DialogDescription>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-2"
                  onClick={() => inputRef.current?.click()}
                >
                  <Plus className="size-3.5" />
                  More files
                </Button>
              </DialogHeader>

              {/* File queue chips */}
              <div
                role="tablist"
                aria-label="Imported files"
                className="flex flex-wrap gap-2 border-y border-border bg-secondary/40 px-4 py-2.5"
              >
                {items.map((item) => {
                  const isActive = item.key === active?.key;
                  return (
                    <div
                      key={item.key}
                      role="tab"
                      aria-selected={isActive}
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setActiveKey(item.key);
                        }
                      }}
                      onClick={() => setActiveKey(item.key)}
                      className={cn(
                        "group flex max-w-full cursor-pointer items-center gap-2 rounded-full border py-1 pl-2.5 pr-1.5 text-[11.5px] transition-all duration-200 ease-luxe",
                        isActive
                          ? "border-gold/50 bg-gold-soft/70 text-foreground"
                          : "border-border bg-card text-foreground/75 hover:border-gold/30"
                      )}
                    >
                      {item.status === "ready" ? (
                        <Check className="size-3 shrink-0 text-gold-strong" aria-hidden />
                      ) : item.status === "working" ? (
                        <Loader2 className="size-3 shrink-0 animate-spin text-gold" aria-hidden />
                      ) : item.status === "error" ? (
                        <TriangleAlert className="size-3 shrink-0 text-destructive" aria-hidden />
                      ) : (
                        <Circle className="size-3 shrink-0 opacity-40" aria-hidden />
                      )}
                      <span className="max-w-40 truncate font-medium">
                        {item.file.name}
                      </span>
                      {item.status === "ready" ? (
                        <span className="hidden shrink-0 text-[9.5px] tabular text-muted-foreground sm:inline">
                          {pluralize(item.parsed?.profile.rowCount ?? 0, "row")}
                        </span>
                      ) : null}
                      <button
                        type="button"
                        aria-label={`Remove ${item.file.name} from the queue`}
                        onClick={(e) => {
                          e.stopPropagation();
                          removeItem(item.key);
                        }}
                        className="flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground/70 transition-colors duration-150 hover:bg-foreground/10 hover:text-foreground"
                      >
                        <X className="size-2.5" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* The active file */}
              {active ? (
                active.status === "working" ? (
                  <div className="flex flex-col items-center px-6 py-14 text-center">
                    <motion.div
                      animate={{ rotate: 360 }}
                      transition={{ duration: 16, ease: "linear", repeat: Infinity }}
                    >
                      <Monogram size={52} />
                    </motion.div>
                    <p className="mt-5 font-display text-xl font-semibold tracking-tight">
                      Studying “{active.file.name}”
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      <span className="tabular">{formatBytes(active.file.size)}</span>
                      <span aria-hidden> — </span>
                      encoding, structure, types, statistics
                    </p>
                    <div className="mt-7 h-1 w-64 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-gold transition-[width] duration-300 ease-luxe"
                        style={{ width: `${Math.round(active.progress * 100)}%` }}
                        role="progressbar"
                        aria-valuenow={Math.round(active.progress * 100)}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label="Study progress"
                      />
                    </div>
                    <ol className="mt-6 space-y-2.5 text-left text-[13px]">
                      {WORK_STEPS.map((step, i) => {
                        const done = active.progress >= step.doneAt;
                        const activeStep =
                          !done && (i === 0 || active.progress >= WORK_STEPS[i - 1].doneAt);
                        return (
                          <li
                            key={step.label}
                            className={cn(
                              "flex items-center gap-2.5 transition-colors duration-300",
                              done
                                ? "text-foreground/80"
                                : activeStep
                                  ? "text-foreground/60"
                                  : "text-muted-foreground/60"
                            )}
                          >
                            {done ? (
                              <Check className="size-3.5 text-gold-strong" />
                            ) : activeStep ? (
                              <Loader2 className="size-3.5 animate-spin text-gold" />
                            ) : (
                              <Circle className="size-3.5 opacity-40" />
                            )}
                            {step.label}
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                ) : active.status === "error" ? (
                  <div className="px-6 py-10">
                    <div
                      role="alert"
                      className="flex items-start gap-3 rounded-md border border-destructive/30 bg-destructive/[0.06] px-4 py-3"
                    >
                      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium">
                          “{active.file.name}” could not be read
                        </p>
                        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                          {active.error}
                        </p>
                      </div>
                    </div>
                    <div className="mt-4 flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => removeItem(active.key)}
                      >
                        Remove it
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          patchItem(active.key, { status: "queued", error: null })
                        }
                      >
                        Try again
                      </Button>
                      {Object.keys(active.settings).length > 0 ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          title="Clear your overrides and re-read with automatic detection"
                          onClick={() =>
                            setItems((prev) =>
                              prev.map((item) =>
                                item.key === active.key
                                  ? {
                                      ...item,
                                      settings: {},
                                      status: "queued",
                                      parsed: null,
                                      progress: 0.05,
                                      error: null,
                                    }
                                  : item,
                              ),
                            )
                          }
                        >
                          <RotateCcw className="size-3.5" />
                          Reset options
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ) : active.parsed ? (
                  <div className="px-4 py-4 sm:px-6">
                    <p className="eyebrow">How this file is read</p>
                    <SettingsControls
                      className="mt-2.5"
                      diagnostics={active.parsed.diagnostics}
                      overrides={active.settings}
                      onOverride={(patch) => {
                        setItems((prev) =>
                          prev.map((item) =>
                            item.key === active.key
                              ? {
                                  ...item,
                                  settings: { ...item.settings, ...patch },
                                  status: "queued",
                                  parsed: null,
                                  progress: 0.05,
                                  error: null,
                                }
                              : item,
                          ),
                        );
                      }}
                    />

                    {fanoutSheets ? (
                      <div className="mt-2.5 flex justify-end">
                        <Button
                          variant="outline"
                          size="sm"
                          className="gap-2"
                          title="Queue every worksheet as its own dataset"
                          onClick={() => {
                            // Swap this single-sheet item for one queued item
                            // per worksheet — the pump re-parses each in turn.
                            const fresh: QueueItem[] = fanoutSheets.map((sheetName) => ({
                              key: `q${++queueSeq}`,
                              file: active.file,
                              status: "queued",
                              progress: 0.05,
                              parsed: null,
                              error: null,
                              settings: {
                                sheetName,
                                ...(active.settings.hasHeader !== undefined
                                  ? { hasHeader: active.settings.hasHeader }
                                  : {}),
                              },
                            }));
                            setItems((prev) => [
                              ...prev.filter((i) => i.key !== active.key),
                              ...fresh,
                            ]);
                            setActiveKey((prev) => (prev === active.key ? null : prev));
                          }}
                        >
                          <Layers className="size-3.5" />
                          Import all {fanoutSheets.length} worksheets
                        </Button>
                      </div>
                    ) : null}

                    <p className="eyebrow mt-5">Preview</p>
                    <div className="mt-2.5 rounded-lg border border-border bg-card/60">
                      <DataTable
                        columns={active.parsed.columns}
                        rows={active.parsed.rows}
                        maxRows={8}
                      />
                      <p className="border-t border-border/60 px-3 py-2 text-[11px] text-muted-foreground">
                        Showing the first{" "}
                        <span className="tabular">
                          {Math.min(8, active.parsed.profile.rowCount).toLocaleString()}
                        </span>{" "}
                        of{" "}
                        <span className="tabular">
                          {active.parsed.profile.rowCount.toLocaleString()}
                        </span>{" "}
                        rows
                        <span aria-hidden> — </span>
                        {typedSummary ? `typed as ${typedSummary}` : "ready"}
                      </p>
                    </div>

                    {active.parsed.diagnostics.rowErrors > 0 ? (
                      <div
                        role="status"
                        className="mt-3 flex items-start gap-2.5 rounded-md border border-gold/25 bg-gold-soft/40 px-3.5 py-2.5"
                      >
                        <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-gold-strong" />
                        <p className="text-[11.5px] leading-relaxed text-foreground/75">
                          <span className="font-medium tabular">
                            {active.parsed.diagnostics.rowErrors.toLocaleString()}
                          </span>{" "}
                          {active.parsed.diagnostics.rowErrors === 1 ? "row" : "rows"}{" "}
                          {active.parsed.diagnostics.rowErrors === 1
                            ? "has"
                            : "have"}{" "}
                          an unexpected field count and{" "}
                          {active.parsed.diagnostics.rowErrors === 1 ? "was" : "were"}{" "}
                          padded or trimmed.{" "}
                          {active.parsed.diagnostics.warnings[0]
                            ? `First: ${active.parsed.diagnostics.warnings[0].message}.`
                            : ""}
                        </p>
                      </div>
                    ) : null}

                    <StudySummary
                      className="mt-4"
                      report={active.parsed.intelligence}
                    />
                  </div>
                ) : null
              ) : (
                <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
                  <FileSpreadsheet className="size-8 text-muted-foreground/50" aria-hidden />
                  <p className="text-sm text-muted-foreground">
                    Every file was removed. Add one to begin again.
                  </p>
                  <Button variant="outline" size="sm" onClick={() => inputRef.current?.click()}>
                    <Plus className="size-3.5" />
                    Add files
                  </Button>
                </div>
              )}

              {/* Commit */}
              {items.length > 0 ? (
                <div className="flex flex-col gap-4 border-t border-border bg-secondary/30 p-6 sm:flex-row sm:items-end sm:justify-between">
                  <div className="min-w-0 flex-1">
                    {importMode === "create" ? (
                      <>
                        <label htmlFor="atelier-import-name" className="eyebrow">
                          Project name
                        </label>
                        <Input
                          id="atelier-import-name"
                          value={name}
                          maxLength={80}
                          onChange={(e) => setName(e.target.value)}
                          className="mt-2 h-10 max-w-xs"
                          placeholder={readyItems[0]?.parsed?.name ?? "Untitled project"}
                        />
                      </>
                    ) : (
                      <p className="text-[11px] leading-relaxed text-muted-foreground">
                        <span className="tabular">
                          {readyItems.length === 1
                            ? "One dataset joins"
                            : `${readyItems.length} datasets join`}
                        </span>{" "}
                        the current project's archive.
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {hasErrors ? (
                      <span className="mr-1 hidden items-center gap-1.5 text-[11px] text-muted-foreground sm:inline-flex">
                        <TriangleAlert className="size-3.5 text-destructive/80" />
                        {items.filter((i) => i.status === "error").length} unreadable
                      </span>
                    ) : null}
                    <Button
                      variant="outline"
                      onClick={() => {
                        reset();
                      }}
                    >
                      Start over
                    </Button>
                    <Button
                      className="gap-2"
                      disabled={saving || readyItems.length === 0 || (importMode === "create" && !name.trim())}
                      onClick={() => void onConfirm()}
                    >
                      {saving ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <ArrowRight className="size-4" />
                      )}
                      {confirmLabel}
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {/* Picker lives outside both stages so "More files" always works */}
          <input
            ref={inputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
