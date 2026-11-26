"use client";

/**
 * ATELIER — THE DIAGNOSTICS ROOM
 *
 * The quiet mirror, opened: nine timed self-tests of the instruments the
 * studio depends on, run on demand and reported honestly — passes,
 * warnings, failures and skips alike. Nothing is graded, nothing is sent
 * anywhere; the results are a conversation between the app and the device
 * it is standing on, and they stay on it. The room opens through the
 * workspace chrome (the parent wires the trigger); results persist for
 * the session, and "Run again" repeats the suite in place.
 */

import { useRef, useState } from "react";
import { Activity, Play, RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import {
  DIAGNOSTIC_CHECK_LIST,
  runDiagnostics,
  type DiagnosticCheck,
  type DiagnosticsReport,
} from "@/lib/perf/diagnostics";
import { formatBytes } from "@/lib/perf/memory";

/** The status chips — small, quiet, honest. */
const STATUS_CHIP: Record<DiagnosticCheck["status"], { label: string; dot: string }> = {
  pass: { label: "Pass", dot: "bg-emerald-600" },
  fail: { label: "Fail", dot: "bg-destructive" },
  warn: { label: "Warn", dot: "bg-gold" },
  skip: { label: "Skip", dot: "border border-muted-foreground/50 bg-muted" },
};

type Phase = "idle" | "running" | "done";

export function DiagnosticsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [report, setReport] = useState<DiagnosticsReport | null>(null);
  const runningRef = useRef(false); // the suite is not re-entrant

  const onRun = () => {
    if (runningRef.current) return;
    runningRef.current = true;
    setPhase("running");
    setReport(null);
    void runDiagnostics()
      .then((result) => {
        setReport(result);
        setPhase("done");
      })
      .catch(() => {
        // runDiagnostics files its own failures as honest lines; this is
        // only the last guard so the room never gets stuck mid-pulse.
        setPhase("idle");
      })
      .finally(() => {
        runningRef.current = false;
      });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-0 sm:max-w-lg">
        <DialogHeader className="border-b border-border px-5 pb-3 pt-4">
          <DialogTitle className="flex items-center gap-2 font-display text-[17px] font-semibold">
            <Activity className="size-4 text-gold-strong" aria-hidden />
            Diagnostics
          </DialogTitle>
          <DialogDescription className="text-[11.5px] leading-relaxed">
            A self-test of the studio's instruments — run on this device, results stay on it.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[70vh] overflow-y-auto px-5 py-4">
          {phase === "running" ? (
            /* ---------------- while running ---------------- */
            <div className="flex flex-col gap-4">
              <Progress value={14} className="h-1.5 animate-pulse" />
              <ul className="space-y-1.5">
                {DIAGNOSTIC_CHECK_LIST.map((check) => (
                  <li
                    key={check.id}
                    className="flex items-center gap-2.5 text-[11.5px] text-muted-foreground"
                  >
                    <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-gold" />
                    {check.title}
                  </li>
                ))}
              </ul>
              <p className="text-center text-[11px] text-muted-foreground">
                Running on this device — each probe is timed.
              </p>
            </div>
          ) : report ? (
            /* ---------------- after running ---------------- */
            <div aria-live="polite" className="flex flex-col gap-4">
              <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                {report.summary}.
              </p>

              <ul className="space-y-3.5">
                {report.checks.map((check) => (
                  <li
                    key={check.id}
                    className="grid grid-cols-[1fr_auto] items-start gap-x-4"
                  >
                    <div className="min-w-0">
                      <p className="font-display text-[13px] font-semibold">
                        {check.title}
                        <span className="ml-1.5 text-[10px] font-normal tabular text-muted-foreground/70">
                          {check.durationMs} ms
                        </span>
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                        {check.detail}
                      </p>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1.5 text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                      <span
                        aria-hidden
                        className={cn("size-1.5 rounded-full", STATUS_CHIP[check.status].dot)}
                      />
                      {STATUS_CHIP[check.status].label}
                    </span>
                  </li>
                ))}
              </ul>

              {/* Session notes — what the room knows about the room. */}
              <div className="border-t border-border pt-3">
                <p className="font-display text-[12px] font-semibold uppercase tracking-[0.12em] text-foreground/70">
                  Session notes
                </p>
                <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[11px]">
                  <dt className="text-muted-foreground">Heap in use</dt>
                  <dd className="tabular">
                    {report.memory.usedJSHeapSize === null
                      ? "Not reported by this browser"
                      : `${formatBytes(report.memory.usedJSHeapSize)}${
                          report.memory.jsHeapSizeLimit !== null
                            ? ` of a ${formatBytes(report.memory.jsHeapSizeLimit)} limit`
                            : ""
                        }`}
                  </dd>
                  <dt className="text-muted-foreground">Capability tier</dt>
                  <dd>
                    {report.compat.tier === "full" ? "Full" : "Degraded"}
                    {report.deficits.length > 0 ? ` — ${report.deficits.join("; ")}` : ""}
                  </dd>
                  <dt className="text-muted-foreground">Calculations</dt>
                  <dd>{report.heavy === "off-thread" ? "off-thread" : "on the main thread"}</dd>
                  <dt className="text-muted-foreground">Outbound requests</dt>
                  <dd className="tabular">{report.outboundRequests} this session</dd>
                </dl>
              </div>

              <div className="flex justify-center pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-[11.5px]"
                  onClick={onRun}
                >
                  <RotateCcw className="size-3.5" />
                  Run again
                </Button>
              </div>
            </div>
          ) : (
            /* ---------------- before running ---------------- */
            <div className="flex flex-col items-center gap-4 py-6 text-center">
              <p className="max-w-[360px] text-[11.5px] leading-relaxed text-muted-foreground">
                Nine quiet probes — the CSV writer, the Excel reader, the local
                database, workers, memory, the export path, the storage quota
                and the network journal — each timed on this device. A skip is
                an honest answer about the browser, not a fault; nothing the
                suite learns leaves the device.
              </p>
              <Button
                type="button"
                variant="default"
                size="sm"
                className="h-8 gap-1.5 text-[11.5px]"
                onClick={onRun}
              >
                <Play className="size-3.5" />
                Run the suite
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
