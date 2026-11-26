"use client";

/**
 * ATELIER — THE ANALYST · MESSAGE CARD
 *
 * One grounded answer: the phrased explanation, the computed facts, the
 * chart it built (previewable, placeable on the board), critique
 * suggestions with deterministic apply buttons, and the follow-up
 * questions. The provenance footer states the house rule out loud —
 * the model words the findings, the engine computes them.
 */

import { useMemo } from "react";
import { useTheme } from "next-themes";
import { motion } from "framer-motion";
import {
  BadgeCheck,
  CircleCheck,
  Info,
  Loader2,
  Plus,
  Sparkles,
  WandSparkles,
} from "lucide-react";

import { buildChartOption } from "@/engines/viz";
import { EChart } from "@/components/workspace/echart";
import { Button } from "@/components/ui/button";
import { CHART_LABEL } from "@/engines/editor/factory";
import { fadeRise } from "@/components/motion";
import { pluralize } from "@/lib/format";
import { useAssistantStore, type ChatAnalystMessage } from "@/stores/use-assistant-store";
import { FactBlocks } from "./fact-blocks";
import type { ChartBinding } from "@/engines/editor/types";

function SuggestionCard({
  message,
  suggestion,
}: {
  message: ChatAnalystMessage;
  suggestion: ChatAnalystMessage["suggestions"][number];
}) {
  const applySuggestion = useAssistantStore((s) => s.applySuggestion);
  const applied = message.appliedSuggestionIds.includes(suggestion.id);
  const isRegenerate = suggestion.action.type === "regenerate";

  return (
    <li className="rounded-md border border-border bg-card/60 px-3 py-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-medium leading-snug text-foreground/90">{suggestion.title}</p>
          <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted-foreground">{suggestion.reason}</p>
        </div>
        {applied ? (
          <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-medium text-chart-3">
            <CircleCheck className="size-3.5" aria-hidden />
            Applied
          </span>
        ) : (
          <Button
            variant={isRegenerate ? "default" : "secondary"}
            size="sm"
            className="h-7 shrink-0 gap-1.5 px-2.5 text-[11px]"
            onClick={() => applySuggestion(message.id, suggestion.id)}
          >
            {isRegenerate ? (
              <WandSparkles className="size-3.5" aria-hidden />
            ) : (
              <Plus className="size-3.5" aria-hidden />
            )}
            {isRegenerate ? "Generate" : "Apply"}
          </Button>
        )}
      </div>
    </li>
  );
}

/** The analyst's answer card — prose, facts, chart, suggestions, follow-ups. */
export function AnalystMessage({ message }: { message: ChatAnalystMessage }) {
  const { resolvedTheme } = useTheme();
  const addChartToBoard = useAssistantStore((s) => s.addChartToBoard);
  const generateBoard = useAssistantStore((s) => s.generateBoard);
  const addSummaryCard = useAssistantStore((s) => s.addSummaryCard);
  const applyAllSuggestions = useAssistantStore((s) => s.applyAllSuggestions);
  const ask = useAssistantStore((s) => s.ask);
  const busy = useAssistantStore((s) => s.busy);

  const option = useMemo(
    () =>
      message.chart
        ? buildChartOption(message.chart.preview, resolvedTheme === "dark" ? "dark" : "light")
        : null,
    [message.chart, resolvedTheme],
  );

  const pendingSuggestions = message.suggestions.filter(
    (sug) =>
      !message.appliedSuggestionIds.includes(sug.id) && sug.action.type !== "regenerate",
  );

  return (
    <motion.article
      variants={fadeRise}
      className="rounded-lg border border-gold/25 bg-card p-3.5 shadow-card"
      aria-label="The analyst's answer"
    >
      {/* the phrasing header */}
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow !text-[9px] !tracking-[0.22em]">The analyst</p>
        <span className="inline-flex items-center gap-1 text-[9px] font-medium uppercase tracking-[0.14em] text-muted-foreground/70">
          {message.phrasedByAi ? (
            <>
              <BadgeCheck className="size-3 text-gold-strong/80" aria-hidden />
              grounded phrasing
            </>
          ) : (
            "local phrasing"
          )}
        </span>
      </div>

      <h4 className="mt-2 font-display text-[15px] font-semibold leading-snug">{message.headline}</h4>

      {message.paragraphs.length > 0 ? (
        <div className="mt-1.5 space-y-1.5">
          {message.paragraphs.map((paragraph, i) => (
            <p key={i} className="text-[12px] leading-relaxed text-foreground/75">
              {paragraph}
            </p>
          ))}
        </div>
      ) : null}

      {message.bullets.length > 0 ? (
        <ul className="mt-2 space-y-1.5">
          {message.bullets.map((bullet, i) => (
            <li key={i} className="flex items-start gap-1.5 text-[11.5px] leading-relaxed">
              <span className="mt-[6px] size-1.5 shrink-0 rounded-full bg-gold" aria-hidden />
              <span className="min-w-0 flex-1 text-foreground/75">{bullet}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {/* repairs the executor reported */}
      {message.notes.length > 0 ? (
        <ul className="mt-2 space-y-1">
          {message.notes.map((note, i) => (
            <li key={i} className="flex items-start gap-1.5 text-[10.5px] leading-relaxed text-muted-foreground/85">
              <Info className="mt-[2px] size-3 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1">{note}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {/* the computed facts */}
      {message.facts.length > 0 ? (
        <div className="mt-2.5">
          <FactBlocks facts={message.facts} />
        </div>
      ) : null}

      {/* the chart it built */}
      {message.chart && option ? (
        <div className="mt-2.5 rounded-md border border-border bg-background/40 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="min-w-0 truncate text-[11px] font-medium text-foreground/85">{message.chart.title}</p>
            <span className="shrink-0 text-[9px] font-medium uppercase tracking-[0.12em] text-muted-foreground/70">
              {CHART_LABEL[message.chart.binding.chartKind as ChartBinding["chartKind"]] ?? "Chart"}
            </span>
          </div>
          <EChart option={option} className="h-40 w-full" />
          <div className="mt-2">
            {message.addedNodeId ? (
              <p className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-chart-3">
                <CircleCheck className="size-3.5" aria-hidden />
                On the board — live and editable
              </p>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                className="w-full gap-1.5"
                disabled={busy.active}
                onClick={() => addChartToBoard(message.id)}
              >
                <Plus className="size-3.5" aria-hidden />
                Add to the board
              </Button>
            )}
          </div>
        </div>
      ) : null}

      {/* the board offer (management board asks) */}
      {message.offerGenerate ? (
        <Button
          size="sm"
          className="mt-2.5 w-full gap-1.5"
          onClick={generateBoard}
        >
          <WandSparkles className="size-3.5" aria-hidden />
          Generate the board
        </Button>
      ) : null}

      {/* the executive summary pin */}
      {message.offerSummaryCard ? (
        <Button
          variant="secondary"
          size="sm"
          className="mt-2.5 w-full gap-1.5"
          disabled={busy.active}
          onClick={() => addSummaryCard(message.id)}
        >
          <Plus className="size-3.5" aria-hidden />
          Pin this summary to the board
        </Button>
      ) : null}

      {/* critique suggestions */}
      {message.suggestions.length > 0 ? (
        <div className="mt-2.5">
          {pendingSuggestions.length >= 2 ? (
            <Button
              variant="outline"
              size="sm"
              className="mb-2 w-full gap-1.5"
              onClick={() => applyAllSuggestions(message.id)}
            >
              <WandSparkles className="size-3.5 text-gold-strong" aria-hidden />
              Apply the redesign ({pendingSuggestions.length})
            </Button>
          ) : null}
          <ul className="space-y-2">
            {message.suggestions.map((suggestion) => (
              <SuggestionCard key={suggestion.id} message={message} suggestion={suggestion} />
            ))}
          </ul>
        </div>
      ) : null}

      {/* follow-up questions */}
      {message.followUps.length > 0 ? (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {message.followUps.map((followUp) => (
            <button
              key={followUp}
              type="button"
              disabled={busy.active}
              onClick={() => void ask(followUp)}
              className="rounded-full border border-border bg-background/60 px-2.5 py-1 text-[10.5px] text-foreground/75 transition-all duration-200 ease-luxe hover:border-gold/40 hover:text-foreground disabled:opacity-50"
            >
              {followUp}
            </button>
          ))}
        </div>
      ) : null}

      {/* provenance — the house rule, stated plainly */}
      <p className="mt-3 border-t border-border/70 pt-2 text-[9.5px] leading-relaxed text-muted-foreground/70">
        Computed locally from “{message.provenance.datasetName}” ·{" "}
        {pluralize(message.provenance.rowCount, "row")}
        {message.provenance.filters > 0
          ? ` · ${message.provenance.filters} active filter${message.provenance.filters === 1 ? "" : "s"}`
          : ""}
        . The model words the findings; every number is the engine’s.
      </p>
    </motion.article>
  );
}

/** The busy indicator between a question and its answer. */
export function ThinkingCard({ label }: { label: string }) {
  return (
    <div className="rounded-lg border border-gold/25 bg-card p-3.5 shadow-card" aria-live="polite">
      <p className="eyebrow !text-[9px] !tracking-[0.22em]">The analyst</p>
      <div className="mt-2.5 space-y-2">
        {[5, 8, 4].map((w, i) => (
          <div key={i} className="shimmer h-3 rounded bg-muted" style={{ width: `${w * 10}%` }} />
        ))}
      </div>
      <p className="mt-2.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Loader2 className="size-3 animate-spin text-gold" aria-hidden />
        {label}…
      </p>
      <p className="mt-1.5 flex items-center gap-1 text-[9.5px] text-muted-foreground/60">
        <Sparkles className="size-2.5 text-gold-strong/60" aria-hidden />
        numbers computed on this device — the model only words them
      </p>
    </div>
  );
}
