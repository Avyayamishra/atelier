"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  Activity,
  BarChart3,
  Calculator,
  CalendarRange,
  CircleCheck,
  FileSpreadsheet,
  GitCompare,
  Hash,
  Lightbulb,
  Loader2,
  MapPin,
  PieChart,
  Sigma,
  Sparkles,
  Tags,
  TrendingUp,
  TriangleAlert,
} from "lucide-react";

import type {
  AnalysisSuggestion,
  IntelligenceReport,
  SuggestionKind,
} from "@/engines/data/types";
import type { AiInterpretation, InterpretRequest } from "@/lib/ai/types";
import {
  correlationLabel,
  formatByPresentation,
  formatCompact,
  pluralize,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { aiFetch, AiDisabledError, AI_OFF_MESSAGE } from "@/lib/privacy/ai-gate";
import { useEditorStore } from "@/stores/use-editor-store";

/* ------------------------------------------------------------------ *
 * Presentation helpers
 * ------------------------------------------------------------------ */

const KIND_META: Record<SuggestionKind, { icon: typeof TrendingUp; label: string }> = {
  trend: { icon: TrendingUp, label: "Trend" },
  comparison: { icon: BarChart3, label: "Comparison" },
  composition: { icon: PieChart, label: "Composition" },
  distribution: { icon: Activity, label: "Distribution" },
  correlation: { icon: GitCompare, label: "Correlation" },
  derived: { icon: Calculator, label: "Derived metric" },
};

function RelationshipNote({ a, b, note, correlation }: { a: string; b: string; note: string; correlation?: number }) {
  return (
    <li className="flex items-start gap-2 text-[11.5px] leading-relaxed">
      <GitCompare className="mt-[3px] size-3 shrink-0 text-muted-foreground/60" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="font-medium text-foreground/85">
          {a}
          <span className="mx-1 text-gold-strong" aria-hidden>
            ↔
          </span>
          {b}
        </span>
        {correlation !== undefined ? (
          <span className="ml-1 tabular text-muted-foreground">
            (r = {correlation.toFixed(2)} · {correlationLabel(correlation)})
          </span>
        ) : null}
        <span className="block text-muted-foreground/85">{note}</span>
      </span>
    </li>
  );
}

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <div className="border-t border-border px-4 pb-2 pt-3.5">
      <p className="eyebrow">{children}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * The AI interpreter — advisory layer, strictly opt-in
 * ------------------------------------------------------------------ */

type AiState = "idle" | "loading" | "ready" | "error";

function InterpreterCard({ dataset }: { dataset: {
  name: string;
  rowCount: number;
  columns: { name: string; type: string; role?: string; presentation?: string; distinct?: number | null; nulls?: number; sample: (number | string | boolean | null)[] }[];
} }) {
  const [state, setState] = useState<AiState>("idle");
  const [result, setResult] = useState<AiInterpretation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const interpret = useCallback(async () => {
    const token = ++requestRef.current;
    setState("loading");
    setError(null);
    try {
      const payload: InterpretRequest = {
        datasetName: dataset.name,
        rowCount: dataset.rowCount,
        columns: dataset.columns.slice(0, 60).map((col) => ({
          name: col.name,
          type: col.type,
          role: col.role,
          presentation: col.presentation,
          distinct: col.distinct,
          nulls: col.nulls,
          sample: col.sample.slice(0, 3),
        })),
      };
      const res = await aiFetch("/api/interpret", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(`The interpreter returned ${res.status}.`);
      const data = (await res.json()) as { interpretation?: AiInterpretation; error?: string };
      if (!data.interpretation) throw new Error(data.error ?? "The interpreter returned nothing.");
      if (token !== requestRef.current) return;
      setResult(data.interpretation);
      setState("ready");
    } catch (e) {
      if (token !== requestRef.current) return;
      setResult(null);
      setError(
        e instanceof AiDisabledError
          ? AI_OFF_MESSAGE
          : e instanceof Error
            ? e.message
            : "The interpreter could not be reached.",
      );
      setState("error");
    }
  }, [dataset]);

  return (
    <section
      aria-label="AI interpretation, advisory"
      className="mx-4 mb-6 mt-5 rounded-lg border border-gold/25 bg-gold-soft/30 p-4"
    >
      <p className="eyebrow">The interpreter · advisory</p>

      {state === "idle" ? (
        <>
          <p className="mt-2 text-[12px] leading-relaxed text-foreground/75">
            A language model reads this dataset's column names, types and a
            few sample values to suggest what the data is{" "}
            <em>about</em> — a domain, column meanings, questions worth asking.
          </p>
          <Button variant="secondary" size="sm" className="mt-3 gap-2" onClick={() => void interpret()}>
            <Sparkles className="size-3.5 text-gold-strong" />
            Interpret this dataset
          </Button>
          <p className="mt-2.5 flex items-start gap-1.5 text-[10px] leading-relaxed text-muted-foreground">
            <FileSpreadsheet className="mt-[1px] size-3 shrink-0" aria-hidden />
            Shares column names, types and up to three sample values — never your
            full data. All statistics elsewhere in this panel are computed
            deterministically on this device.
          </p>
        </>
      ) : state === "loading" ? (
        <div className="mt-3 space-y-2.5">
          {[3, 5, 4].map((w, i) => (
            <div key={i} className="shimmer h-3 rounded bg-muted" style={{ width: `${w * 16}%` }} />
          ))}
          <p className="flex items-center gap-1.5 pt-1 text-[11px] text-muted-foreground">
            <Loader2 className="size-3 animate-spin text-gold" aria-hidden />
            Reading the column ledger…
          </p>
        </div>
      ) : state === "error" ? (
        <>
          <p className="mt-2 flex items-start gap-1.5 text-[12px] leading-relaxed text-foreground/75">
            <TriangleAlert className="mt-[3px] size-3.5 shrink-0 text-destructive/80" aria-hidden />
            {error}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            The deterministic study below stands on its own.
          </p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => void interpret()}>
            Try again
          </Button>
        </>
      ) : result ? (
        <div className="mt-2.5 space-y-3.5">
          <div>
            <p className="font-display text-lg font-semibold leading-tight">{result.domain}</p>
            <p className="mt-1 text-[12px] leading-relaxed text-foreground/75">{result.summary}</p>
          </div>

          {result.columnMeanings.length > 0 ? (
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                Column meanings
              </p>
              <ul className="mt-1.5 max-h-44 space-y-1.5 overflow-y-auto pr-1">
                {result.columnMeanings.map((m) => (
                  <li key={m.column} className="text-[11.5px] leading-relaxed">
                    <span className="font-medium text-foreground/85">{m.column}</span>
                    <span className="text-muted-foreground"> — {m.meaning}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {result.insights.length > 0 ? (
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                Observations
              </p>
              <ul className="mt-1.5 space-y-1.5">
                {result.insights.map((insight, i) => (
                  <li key={i} className="flex items-start gap-1.5 text-[11.5px] leading-relaxed">
                    <Lightbulb className="mt-[3px] size-3 shrink-0 text-gold-strong/80" aria-hidden />
                    <span className="text-foreground/75">{insight}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {result.questions.length > 0 ? (
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                Questions it could answer
              </p>
              <ul className="mt-1.5 space-y-1">
                {result.questions.map((q, i) => (
                  <li key={i} className="text-[11.5px] italic leading-relaxed text-muted-foreground">
                    “{q}”
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <p className="text-[10px] leading-relaxed text-muted-foreground/70">
            AI interpretation is advisory and can be wrong; every figure on this
            page is computed locally by Atelier's deterministic engine.
          </p>
          <Button variant="outline" size="sm" onClick={() => setState("idle")}>
            Dismiss
          </Button>
        </div>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------ *
 * The panel
 * ------------------------------------------------------------------ */

/**
 * The intelligence panel — the deterministic study of the active dataset:
 * what the columns are, which figures matter, how columns relate, and how
 * clean the data is. The interpreter (AI) sits below, clearly advisory.
 */
export function InsightsPanel() {
  const { datasets, activeDatasetId, insights, insightsState, dashboard } = useEditorStore();
  const active = datasets.find((d) => d.id === activeDatasetId) ?? null;

  // Reset the interpreter when the dataset changes (keyed remount).
  const interpreterKey = active?.id ?? "none";

  if (insightsState === "loading" || !active) {
    return (
      <div className="flex h-full flex-col">
        <div className="border-b border-border px-4 py-3.5">
          <p className="eyebrow">Intelligence</p>
          <h3 className="mt-1 font-display text-lg font-semibold leading-none">The study</h3>
        </div>
        <div className="space-y-3 p-4">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="shimmer h-4 rounded bg-muted" style={{ width: `${58 + (i % 3) * 12}%` }} />
          ))}
        </div>
      </div>
    );
  }

  if (!insights) {
    return (
      <div className="flex h-full flex-col">
        <div className="border-b border-border px-4 py-3.5">
          <p className="eyebrow">Intelligence</p>
          <h3 className="mt-1 font-display text-lg font-semibold leading-none">The study</h3>
        </div>
        <p className="px-4 py-8 text-xs leading-relaxed text-muted-foreground">
          The study returned nothing for this dataset. Its statistics remain
          available in the Data panel.
        </p>
      </div>
    );
  }

  const report = insights;
  const census: { label: string; n: number; icon: typeof Sigma }[] = [
    { label: "Measures", n: report.measures.length, icon: Sigma },
    { label: "Dimensions", n: report.dimensions.length, icon: Tags },
    { label: "Dates", n: report.dateColumns.length, icon: CalendarRange },
    { label: "Geography", n: report.geography.length, icon: MapPin },
    { label: "Identifiers", n: report.identifiers.length, icon: Hash },
  ].filter((c) => c.n > 0);

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-border px-4 py-3.5">
        <p className="eyebrow">Intelligence</p>
        <h3 className="mt-1 font-display text-lg font-semibold leading-none">The study</h3>
        <p className="mt-1.5 truncate text-[10.5px] text-muted-foreground">
          {active.name}
          <span aria-hidden> · </span>
          <span className="tabular">{pluralize(active.rowCount, "row")}</span>
          {active.diagnostics?.encoding ? (
            <>
              <span aria-hidden> · </span>
              <span>
                read as {active.diagnostics.encoding}
                {active.diagnostics.delimiter
                  ? `, ${active.diagnostics.delimiter === "\t" ? "tab" : `"${active.diagnostics.delimiter}"`}-delimited`
                  : ""}
              </span>
            </>
          ) : null}
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {/* Census */}
        {census.length > 0 ? (
          <div className="px-4 pt-4">
            <ul className="flex flex-wrap gap-1.5">
              {census.map((c) => {
                const Icon = c.icon;
                return (
                  <li
                    key={c.label}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.08em] text-muted-foreground"
                  >
                    <Icon className="size-3 text-gold-strong" aria-hidden />
                    {c.label}
                    <span className="tabular text-foreground/80">{c.n}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {/* Headline figures */}
        {report.kpis.length > 0 ? (
          <>
            <SectionHeading>Headline figures</SectionHeading>
            <dl className="space-y-3 px-4">
              {report.kpis.map((kpi) => (
                <div key={kpi.id} className="flex items-baseline justify-between gap-3">
                  <dt className="min-w-0">
                    <span className="block truncate text-[12px] font-medium text-foreground/85">
                      {kpi.label}
                    </span>
                    {kpi.formula ? (
                      <span className="block truncate text-[10px] tabular text-muted-foreground/80">
                        {kpi.formula}
                      </span>
                    ) : null}
                  </dt>
                  <dd className="shrink-0 font-display text-[17px] font-semibold leading-none tabular">
                    {formatByPresentation(kpi.value, kpi.presentation, kpi.currencySymbol)}
                  </dd>
                </div>
              ))}
            </dl>
          </>
        ) : null}

        {/* Derived measures */}
        {report.derivedMeasures.length > 0 ? (
          <>
            <SectionHeading>Computed from your columns</SectionHeading>
            <ul className="space-y-2.5 px-4">
              {report.derivedMeasures.map((m) => (
                <li
                  key={m.name}
                  className="rounded-md border border-border bg-card/60 px-3 py-2.5"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[12px] font-medium text-foreground/85">{m.name}</span>
                    <span className="shrink-0 font-display text-[15px] font-semibold leading-none tabular text-gold-strong">
                      {formatByPresentation(m.value, m.presentation, m.currencySymbol)}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-[10px] tabular text-muted-foreground/85">
                    {m.formula}
                  </p>
                  <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted-foreground">
                    {m.note}
                  </p>
                </li>
              ))}
            </ul>
          </>
        ) : null}

        {/* Suggested analyses */}
        {report.suggestions.length > 0 ? (
          <>
            <SectionHeading>Where to look first</SectionHeading>
            <ul className="space-y-3 px-4">
              {report.suggestions.map((s: AnalysisSuggestion) => {
                const meta = KIND_META[s.kind];
                const Icon = meta.icon;
                return (
                  <li key={s.id} className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md border border-border bg-card">
                      <Icon className="size-3.5 text-gold-strong" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] font-medium leading-snug text-foreground/90">
                        {s.title}
                      </p>
                      <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted-foreground">
                        {s.description}
                      </p>
                      <p className="mt-1 text-[9px] font-medium uppercase tracking-[0.14em] text-muted-foreground/60">
                        {meta.label}
                        {s.dateGrain ? ` · by ${s.dateGrain}` : ""}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}

        {/* Relationships */}
        {report.relationships.length > 0 ? (
          <>
            <SectionHeading>How columns relate</SectionHeading>
            <ul className="space-y-2 px-4">
              {report.relationships.map((rel, i) => (
                <RelationshipNote
                  key={`${rel.a}-${rel.b}-${i}`}
                  a={rel.a}
                  b={rel.b}
                  note={rel.note}
                  correlation={rel.correlation}
                />
              ))}
            </ul>
          </>
        ) : null}

        {/* The board's composition decisions */}
        {dashboard && dashboard.notes.length > 0 ? (
          <>
            <SectionHeading>The board · composition decisions</SectionHeading>
            <ul className="space-y-1.5 px-4">
              {dashboard.notes.map((note, i) => (
                <li key={i} className="flex items-start gap-1.5 text-[11px] leading-relaxed">
                  <Sparkles className="mt-[2px] size-3 shrink-0 text-gold-strong/70" aria-hidden />
                  <span className="text-foreground/70">{note}</span>
                </li>
              ))}
            </ul>
          </>
        ) : null}

        {/* Quality */}
        {report.quality.notes.length > 0 ? (
          <>
            <SectionHeading>Data quality</SectionHeading>
            <ul className="space-y-1.5 px-4">
              {report.quality.notes.map((note, i) => {
                const isIssue = /missing|duplicate|outlier|skipped/i.test(note);
                return (
                  <li key={i} className="flex items-start gap-1.5 text-[11px] leading-relaxed">
                    {isIssue ? (
                      <TriangleAlert className="mt-[2px] size-3 shrink-0 text-gold-strong/80" aria-hidden />
                    ) : (
                      <CircleCheck className="mt-[2px] size-3 shrink-0 text-chart-3" aria-hidden />
                    )}
                    <span className={cn("text-foreground/70")}>{note}</span>
                  </li>
                );
              })}
            </ul>
            <div className="px-4 pt-3">
              <div className="flex items-center justify-between rounded-md border border-border bg-card/60 px-3 py-2 text-[10px] tabular text-muted-foreground">
                <span>{formatCompact(report.quality.completeRows)} complete rows</span>
                <span>{report.quality.missingPercent.toFixed(1)}% cells missing</span>
              </div>
            </div>
          </>
        ) : null}

        {/* The AI interpreter */}
        <InterpreterCard
          key={interpreterKey}
          dataset={{
            name: active.name,
            rowCount: active.rowCount,
            columns: active.profile.columns.map((col) => ({
              name: col.name,
              type: col.type,
              role: col.role,
              presentation: col.presentation,
              distinct: col.distinct,
              nulls: col.nulls,
              sample: col.sample,
            })),
          }}
        />
      </div>
    </div>
  );
}
