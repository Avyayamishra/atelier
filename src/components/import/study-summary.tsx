"use client";

import {
  ArrowLeftRight,
  CalendarRange,
  Hash,
  Landmark,
  Lightbulb,
  MapPin,
  Sigma,
  Tags,
  TriangleAlert,
} from "lucide-react";

import type { IntelligenceReport } from "@/engines/data/types";
import { cn } from "@/lib/utils";
import { formatByPresentation } from "@/lib/format";

/** Quiet census chips: how the study divided the columns. */
function CensusChips({ report }: { report: IntelligenceReport }) {
  const census: { label: string; n: number; icon: typeof Sigma }[] = [
    { label: "Measures", n: report.measures.length, icon: Sigma },
    { label: "Dimensions", n: report.dimensions.length, icon: Tags },
    { label: "Dates", n: report.dateColumns.length, icon: CalendarRange },
    { label: "Geography", n: report.geography.length, icon: MapPin },
    { label: "Identifiers", n: report.identifiers.length, icon: Hash },
  ].filter((c) => c.n > 0);

  if (census.length === 0) return null;

  return (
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
  );
}

/**
 * "What Atelier noticed" — the compact deterministic study shown while a
 * file waits in the import review. Deep findings live in the workspace's
 * Intelligence panel; this is the first impression of them.
 */
export function StudySummary({
  report,
  className,
}: {
  report: IntelligenceReport;
  className?: string;
}) {
  const kpis = report.kpis.slice(0, 3);
  const suggestions = report.suggestions.slice(0, 3);
  const worstNote = report.quality.notes.find((n) =>
    /missing|duplicate|outlier/i.test(n),
  );

  return (
    <section
      aria-label="What Atelier noticed in this dataset"
      className={cn("rounded-lg border border-border bg-secondary/40 p-4", className)}
    >
      <p className="eyebrow">What Atelier noticed</p>

      <CensusChips report={report} />

      {kpis.length > 0 ? (
        <dl className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {kpis.map((kpi) => (
            <div key={kpi.id} className="min-w-0">
              <dt className="truncate text-[10.5px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                {kpi.label}
              </dt>
              <dd className="mt-0.5 truncate font-display text-lg font-semibold leading-none tabular">
                {formatByPresentation(kpi.value, kpi.presentation, kpi.currencySymbol)}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {suggestions.length > 0 ? (
        <ul className="mt-3.5 space-y-1.5">
          {suggestions.map((s) => (
            <li key={s.id} className="flex items-start gap-2 text-[11.5px] leading-relaxed">
              <Lightbulb className="mt-[3px] size-3 shrink-0 text-gold/80" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="font-medium text-foreground/85">{s.title}</span>
                <span className="text-muted-foreground">
                  {" — "}
                  {s.description}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {worstNote ? (
        <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
          <TriangleAlert className="mt-[2px] size-3 shrink-0 text-gold-strong/80" aria-hidden />
          {worstNote}
        </p>
      ) : null}

      <p className="mt-3 flex items-center gap-1.5 text-[10px] uppercase tracking-[0.14em] text-muted-foreground/70">
        <Landmark className="size-3" aria-hidden />
        Deterministic statistics — computed on this device
      </p>
      {report.relationships.length > 0 ? (
        <p className="mt-1.5 flex items-center gap-1.5 text-[10px] uppercase tracking-[0.14em] text-muted-foreground/70">
          <ArrowLeftRight className="size-3" aria-hidden />
          {report.relationships.length} column relationships mapped
        </p>
      ) : null}
    </section>
  );
}
