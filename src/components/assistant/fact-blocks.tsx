"use client";

/**
 * ATELIER — THE ANALYST · FACT RENDERERS
 *
 * Every number the analyst shows is rendered here, straight from a typed
 * fact the deterministic engine computed. The blocks are deliberately
 * ledger-like: label, value, provenance note — nothing decorated beyond
 * what the number itself says.
 */

import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  GitCompare,
  Sigma,
  TrendingUp,
  TriangleAlert,
} from "lucide-react";

import type { AssistantFactDto } from "@/lib/ai/types";
import type { NumericPresentation } from "@/engines/data/types";
import { correlationLabel, formatByPresentation, formatMetricValue } from "@/lib/format";
import { cn } from "@/lib/utils";

type Fact = AssistantFactDto;

function fmt(n: number, fact: { presentation?: string; currencySymbol?: string }): string {
  return formatByPresentation(n, fact.presentation as NumericPresentation | undefined, fact.currencySymbol);
}

function PctBadge({ pct, invert = false }: { pct: number; invert?: boolean }) {
  const up = pct >= 0;
  const good = invert ? !up : up;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium tabular",
        good ? "bg-chart-3/10 text-chart-3" : "bg-destructive/10 text-destructive",
      )}
    >
      <Icon className="size-3" aria-hidden />
      {`${up ? "+" : ""}${pct.toFixed(1)}%`}
    </span>
  );
}

function BlockShell({
  icon,
  label,
  note,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-md border border-border bg-card/60 px-3 py-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <p className="flex min-w-0 items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
          {icon}
          <span className="truncate">{label}</span>
        </p>
        {note ? <span className="shrink-0 text-[9.5px] tabular text-muted-foreground/70">{note}</span> : null}
      </div>
      <div className="mt-1.5">{children}</div>
    </section>
  );
}

/* ---- one renderer per fact kind ---- */

function MetricFact({ fact }: { fact: Extract<Fact, { kind: "metric" }> }) {
  return (
    <BlockShell
      icon={<Sigma className="size-3 text-gold-strong" aria-hidden />}
      label={fact.label}
      note={fact.sub}
    >
      <p className="font-display text-[19px] font-semibold leading-none tabular">
        {formatByPresentation(fact.value, fact.presentation as NumericPresentation | undefined, fact.currencySymbol)}
      </p>
    </BlockShell>
  );
}

function PointsFact({ fact }: { fact: Extract<Fact, { kind: "points" }> }) {
  const shown = fact.points.slice(0, 6);
  const max = Math.max(...shown.map((p) => Math.abs(p.value)), 1);
  return (
    <BlockShell
      icon={<BarChart3 className="size-3 text-gold-strong" aria-hidden />}
      label={fact.label}
      note={fact.note}
    >
      <ul className="space-y-1.5">
        {shown.map((point, i) => (
          <li key={point.label} className="flex items-center gap-2">
            <span className="flex w-[42%] shrink-0 items-baseline justify-between gap-1">
              <span className="truncate text-[11.5px] font-medium text-foreground/85">{point.label}</span>
              {i === 0 ? (
                <span className="shrink-0 text-[9px] font-medium uppercase tracking-[0.1em] text-gold-strong">lead</span>
              ) : null}
            </span>
            <span className="min-w-0 flex-1">
              <span
                className="block h-1.5 rounded-full bg-gold/45"
                style={{ width: `${Math.max(3, (Math.abs(point.value) / max) * 100)}%` }}
                aria-hidden
              />
            </span>
            <span className="w-16 shrink-0 text-right text-[11.5px] font-medium tabular text-foreground/85">
              {fmt(point.value, fact)}
            </span>
          </li>
        ))}
      </ul>
    </BlockShell>
  );
}

function TrendFact({ fact }: { fact: Extract<Fact, { kind: "trend" }> }) {
  return (
    <BlockShell
      icon={<TrendingUp className="size-3 text-gold-strong" aria-hidden />}
      label={fact.label}
      note={fact.note}
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1.5">
        <span className="text-[11px] text-muted-foreground">{fact.first.label}</span>
        <span className="text-[11.5px] font-medium tabular text-foreground/80">{fmt(fact.first.value, fact)}</span>
        <span className="text-muted-foreground/60" aria-hidden>→</span>
        <span className="text-[11px] text-muted-foreground">{fact.last.label}</span>
        <span className="text-[11.5px] font-semibold tabular">{fmt(fact.last.value, fact)}</span>
        {fact.changePct !== undefined ? <PctBadge pct={fact.changePct} /> : null}
      </div>
      <p className="mt-1.5 text-[10.5px] text-muted-foreground/85">
        peak {fmt(fact.peak.value, fact)} ({fact.peak.label}) · low {fmt(fact.trough.value, fact)} ({fact.trough.label})
      </p>
    </BlockShell>
  );
}

function ComparisonFact({ fact }: { fact: Extract<Fact, { kind: "comparison" }> }) {
  return (
    <BlockShell
      icon={<GitCompare className="size-3 text-gold-strong" aria-hidden />}
      label={fact.label}
      note={fact.note}
    >
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <div className="min-w-0">
          <p className="truncate text-[10.5px] text-muted-foreground">{fact.fromLabel}</p>
          <p className="text-[13px] font-medium tabular text-foreground/75">{fmt(fact.fromValue, fact)}</p>
        </div>
        <span className="text-muted-foreground/60" aria-hidden>→</span>
        <div className="min-w-0 text-right">
          <p className="truncate text-[10.5px] text-muted-foreground">{fact.toLabel}</p>
          <p className="text-[13px] font-semibold tabular">{fmt(fact.toValue, fact)}</p>
        </div>
      </div>
      {fact.changePct !== undefined ? (
        <div className="mt-1.5">
          <PctBadge pct={fact.changePct} />
        </div>
      ) : null}
    </BlockShell>
  );
}

function ContributionFact({ fact }: { fact: Extract<Fact, { kind: "contribution" }> }) {
  return (
    <BlockShell
      icon={<GitCompare className="size-3 text-gold-strong" aria-hidden />}
      label={fact.label}
      note={fact.note}
    >
      <ul className="space-y-1.5">
        {fact.movers.slice(0, 5).map((mover) => {
          const up = mover.delta >= 0;
          return (
            <li key={mover.name} className="flex items-baseline gap-2 text-[11.5px]">
              <span className="w-[38%] shrink-0 truncate font-medium text-foreground/85">{mover.name}</span>
              <span className="min-w-0 flex-1 truncate text-[10.5px] tabular text-muted-foreground/85">
                {fmt(mover.from, fact)} → {fmt(mover.to, fact)}
              </span>
              <span
                className={cn("shrink-0 text-[11px] font-medium tabular", up ? "text-chart-3" : "text-destructive")}
              >
                {`${up ? "+" : "−"}${formatMetricValue(Math.abs(mover.delta))}`}
                {mover.deltaPct !== undefined ? (
                  <span className="ml-1 text-[9.5px] text-muted-foreground/70">
                    {up ? "+" : "−"}{Math.abs(mover.deltaPct).toFixed(0)}%
                  </span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>
    </BlockShell>
  );
}

function CorrelationFact({ fact }: { fact: Extract<Fact, { kind: "correlation" }> }) {
  return (
    <BlockShell
      icon={<GitCompare className="size-3 text-gold-strong" aria-hidden />}
      label={fact.label}
      note={fact.note}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-[11.5px] text-foreground/85">
          {fact.a} <span className="text-gold-strong" aria-hidden>↔</span> {fact.b}
        </span>
        <span className="shrink-0 font-display text-[15px] font-semibold tabular">
          r = {fact.r.toFixed(2)}
        </span>
      </div>
      <p className="mt-0.5 text-[10.5px] text-muted-foreground/85">
        a {correlationLabel(fact.r)} relationship over {fact.n.toLocaleString()} paired rows
      </p>
    </BlockShell>
  );
}

function AnomaliesFact({ fact }: { fact: Extract<Fact, { kind: "anomalies" }> }) {
  return (
    <BlockShell
      icon={<TriangleAlert className="size-3 text-gold-strong" aria-hidden />}
      label={fact.label}
      note={fact.note}
    >
      {fact.anomalies.length === 0 ? (
        <p className="text-[11.5px] leading-relaxed text-foreground/75">{fact.note ?? "Nothing unusual."}</p>
      ) : (
        <ul className="space-y-1.5">
          {fact.anomalies.map((anomaly) => (
            <li key={`${anomaly.label}-${anomaly.value}`} className="flex items-baseline gap-2 text-[11.5px]">
              <span className="w-[38%] shrink-0 truncate font-medium text-foreground/85">{anomaly.label}</span>
              <span className="min-w-0 flex-1 text-[10.5px] tabular text-muted-foreground/85">
                baseline {fmt(fact.baseline, fact)}
              </span>
              <span className="shrink-0 font-medium tabular text-foreground/85">{fmt(anomaly.value, fact)}</span>
              <span
                className={cn(
                  "shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-medium tabular",
                  Math.abs(anomaly.z) >= 3 ? "bg-destructive/10 text-destructive" : "bg-gold-soft text-gold-strong",
                )}
              >
                {anomaly.z.toFixed(1)}σ
              </span>
            </li>
          ))}
        </ul>
      )}
    </BlockShell>
  );
}

function DistributionFact({ fact }: { fact: Extract<Fact, { kind: "distribution" }> }) {
  const chips: { label: string; value: string }[] = [
    { label: "n", value: fact.stats.n.toLocaleString() },
    { label: "mean", value: fmt(fact.stats.mean, fact) },
    { label: "median", value: fmt(fact.stats.median, fact) },
    { label: "σ", value: fmt(fact.stats.stdDev, fact) },
    { label: "min", value: fmt(fact.stats.min, fact) },
    { label: "max", value: fmt(fact.stats.max, fact) },
    { label: "IQR", value: `${fmt(fact.stats.p25, fact)} – ${fmt(fact.stats.p75, fact)}` },
    { label: "outliers", value: fact.stats.outliers.toLocaleString() },
  ];
  return (
    <BlockShell
      icon={<Activity className="size-3 text-gold-strong" aria-hidden />}
      label={fact.label}
      note={fact.note}
    >
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
        {chips.map((chip) => (
          <div key={chip.label} className="flex items-baseline justify-between gap-2">
            <dt className="text-[10px] uppercase tracking-[0.1em] text-muted-foreground/80">{chip.label}</dt>
            <dd className="text-[11px] font-medium tabular text-foreground/85">{chip.value}</dd>
          </div>
        ))}
      </dl>
    </BlockShell>
  );
}

/** Render the computed facts of one analyst message, in order. */
export function FactBlocks({ facts }: { facts: Fact[] }) {
  if (facts.length === 0) return null;
  return (
    <div className="space-y-2">
      {facts.map((fact, i) => {
        switch (fact.kind) {
          case "metric":
            return <MetricFact key={i} fact={fact} />;
          case "points":
            return <PointsFact key={i} fact={fact} />;
          case "trend":
            return <TrendFact key={i} fact={fact} />;
          case "comparison":
            return <ComparisonFact key={i} fact={fact} />;
          case "contribution":
            return <ContributionFact key={i} fact={fact} />;
          case "correlation":
            return <CorrelationFact key={i} fact={fact} />;
          case "anomalies":
            return <AnomaliesFact key={i} fact={fact} />;
          case "distribution":
            return <DistributionFact key={i} fact={fact} />;
          default:
            return null;
        }
      })}
    </div>
  );
}
