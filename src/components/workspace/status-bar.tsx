"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { useEngineStatus } from "@/hooks/use-engine-status";
import { formatCompact } from "@/lib/format";
import { useEditorStore } from "@/stores/use-editor-store";
import { useDesignStore } from "@/stores/use-design-store";
import { usePrivacyStore } from "@/stores/use-privacy-store";
import { heavyStatus, subscribeHeavyStatus } from "@/lib/perf/heavy";
import { readMemory, formatBytes } from "@/lib/perf/memory";
import { countNodes } from "@/engines/editor/types";

/**
 * ATELIER — THE STATUS RAIL (phase 12 widened)
 *
 * The studio's honest caption line: which engine is on duty, where the
 * heavy calculations run, the session's privacy mode, the memory the
 * browser admits to, what data is on the bench, and the canvas
 * dimensions. Everything shown is read from the device itself — nothing
 * is estimated, nothing is sent.
 */

export function StatusBar() {
  const engine = useEngineStatus();
  const { project, datasets, activeDatasetId, dashboard } = useEditorStore();
  const design = useDesignStore((s) => s.doc);
  const selection = useDesignStore((s) => s.selection);
  const saveState = useDesignStore((s) => s.saveState);
  const aiEnabled = usePrivacyStore((s) => s.aiEnabled);
  const offline = usePrivacyStore((s) => s.offline);
  const active = datasets.find((d) => d.id === activeDatasetId) ?? null;

  /* The heap reading refreshes politely (Chromium reports it; others
   * stay silent and the segment simply does not appear). */
  const [heapLabel, setHeapLabel] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const read = (): void => {
      if (!alive) return;
      const reading = readMemory();
      setHeapLabel(reading.usedJSHeapSize !== null ? formatBytes(reading.usedJSHeapSize) : null);
    };
    read();
    const timer = setInterval(read, 15_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  /* Where the heavy calculations run — announced the moment the worker
   * takes its post (or falls back). */
  const [heavyLabel, setHeavyLabel] = useState<"off-thread" | "main-thread">(() =>
    heavyStatus(),
  );
  useEffect(
    () => subscribeHeavyStatus(() => setHeavyLabel(heavyStatus())),
    [],
  );

  const engineLabel = engine.active === "duckdb" ? "DuckDB-Wasm" : "Local engine";
  const board = design ?? dashboard;

  return (
    <footer
      role="contentinfo"
      className="flex h-7 shrink-0 items-center justify-between gap-4 border-t border-border bg-background px-3 text-[11px] text-foreground/55"
    >
      <span className="inline-flex min-w-0 items-center gap-2 truncate">
        <span
          aria-hidden
          className={cn(
            "size-1.5 shrink-0 rounded-full",
            engine.duckdb === "loading"
              ? "animate-pulse bg-gold"
              : engine.active === "duckdb"
                ? "bg-primary"
                : "bg-gold/60",
          )}
        />
        <span className="shrink-0 uppercase tracking-[0.14em]">{engineLabel}</span>
        <span aria-hidden className="hidden shrink-0 sm:inline">·</span>
        <span className="hidden shrink-0 sm:inline" title="Where the heavy calculations run">
          {heavyLabel === "off-thread" ? "calculations off-thread" : "on-device"}
        </span>
        <span aria-hidden className="hidden shrink-0 lg:inline">·</span>
        <span
          className={cn(
            "hidden shrink-0 lg:inline",
            aiEnabled ? "text-primary/70" : "text-gold/80",
          )}
          title={
            aiEnabled
              ? "AI advisory on — calls are counted and shown on the badge"
              : "Local-only mode — nothing leaves this device"
          }
        >
          {aiEnabled ? "AI advisory on" : "local-only"}
        </span>
        {offline ? (
          <>
            <span aria-hidden className="hidden shrink-0 lg:inline">·</span>
            <span className="hidden shrink-0 lg:inline">offline — all features local</span>
          </>
        ) : null}
        {heapLabel !== null ? (
          <>
            <span aria-hidden className="hidden shrink-0 xl:inline">·</span>
            <span className="hidden shrink-0 tabular xl:inline" title="JS heap in use, as reported by this browser">
              {heapLabel}
            </span>
          </>
        ) : null}
      </span>

      {active ? (
        <span className="hidden min-w-0 items-center gap-2 md:inline-flex">
          <span className="max-w-48 truncate">{active.name}</span>
          <span aria-hidden>·</span>
          <span className="tabular">
            {formatCompact(active.rowCount)} rows · {active.columns.length} cols
          </span>
        </span>
      ) : null}

      <span className="inline-flex min-w-0 shrink-0 items-center gap-2">
        {board && selection.length > 0 ? (
          <>
            <span className="tabular">
              {selection.length} selected
            </span>
            <span aria-hidden>·</span>
          </>
        ) : null}
        {project ? (
          <span
            aria-live="polite"
            className="tabular truncate"
            title={
              saveState === "dirty"
                ? "Unsaved edits — autosave is moments away"
                : saveState === "saving"
                  ? "Saving…"
                  : undefined
            }
          >
            {board
              ? `${project.canvas.width}×${project.canvas.height} · ${countNodes(board)} elements`
              : `Canvas ${project.canvas.width}×${project.canvas.height}`}
            {design && saveState === "dirty" ? " · unsaved" : ""}
          </span>
        ) : null}
      </span>
    </footer>
  );
}
