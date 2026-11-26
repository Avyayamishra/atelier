"use client";

import { useMemo } from "react";
import { motion } from "framer-motion";
import { useTheme } from "next-themes";

import { fadeRise } from "@/components/motion";
import { buildChartOption } from "@/engines/viz";
import type { Recommendation } from "@/engines/viz/types";
import { formatMetricValue } from "@/lib/format";
import { EChart } from "@/components/workspace/echart";

const KIND_LABELS: Record<string, string> = {
  bar: "Bar chart",
  line: "Trend",
  donut: "Distribution",
};

/**
 * A recommended visual, framed like a study hanging in the atelier —
 * preview only in phase 1; placement on the canvas arrives in phase 2.
 */
export function SuggestionCard({ rec }: { rec: Recommendation }) {
  const { resolvedTheme } = useTheme();

  const option = useMemo(
    () =>
      rec.chart
        ? buildChartOption(rec.chart, resolvedTheme === "dark" ? "dark" : "light")
        : null,
    [rec.chart, resolvedTheme]
  );

  const kindLabel = rec.chart ? (KIND_LABELS[rec.chart.kind] ?? "Chart") : "Key figures";

  return (
    <motion.article
      variants={fadeRise}
      className="w-[300px] shrink-0 snap-start rounded-lg border border-border bg-card p-4 shadow-card transition-colors duration-300 ease-luxe hover:border-gold/40"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="eyebrow !text-[9px] !tracking-[0.22em]">Recommended</span>
        <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
          {kindLabel}
        </span>
      </div>
      <h4 className="mt-2.5 truncate font-display text-[15px] font-semibold leading-snug">
        {rec.title}
      </h4>
      <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
        {rec.rationale}
      </p>

      <div className="mt-3.5 border-t border-border/70 pt-3.5">
        {rec.kind === "metrics" && rec.metrics && rec.metrics.length > 0 ? (
          <dl className="divide-y divide-border/60">
            {rec.metrics.map((m) => (
              <div key={m.label} className="flex items-baseline justify-between gap-3 py-2 first:pt-0 last:pb-0">
                <dt className="min-w-0">
                  <span className="block truncate text-[11px] font-medium text-foreground/85">
                    {m.label}
                  </span>
                  {m.sub ? (
                    <span className="mt-0.5 block text-[9.5px] tabular text-muted-foreground">
                      {m.sub}
                    </span>
                  ) : null}
                </dt>
                <dd className="tabular shrink-0 font-display text-lg font-semibold leading-none">
                  {formatMetricValue(m.value)}
                </dd>
              </div>
            ))}
          </dl>
        ) : option ? (
          <EChart
            option={option}
            className={rec.chart?.kind === "donut" ? "h-44 w-full" : "h-36 w-full"}
          />
        ) : null}
      </div>
    </motion.article>
  );
}
