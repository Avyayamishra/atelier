"use client";

/**
 * ATELIER — THE ANALYST PANEL (phase 9)
 *
 * The conversational analytics surface: a quiet chat with the analyst,
 * where sophisticated analysis is asked for in plain words and answered
 * with numbers the deterministic engine computed on this device. The
 * privacy note states the contract: the question, column names and
 * computed aggregates travel — never the raw rows.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowUp,
  BookOpen,
  FileSpreadsheet,
  RotateCcw,
  Send,
  Sparkles,
  WandSparkles,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fadeRise } from "@/components/motion";
import { pluralize } from "@/lib/format";
import { starterQuestions } from "@/engines/assistant";
import { useAssistantStore } from "@/stores/use-assistant-store";
import { useEditorStore } from "@/stores/use-editor-store";
import { cn } from "@/lib/utils";
import { AnalystMessage, ThinkingCard } from "./analyst-message";

function QuickAction({
  icon: Icon,
  label,
  disabled,
  onClick,
  primary = false,
}: {
  icon: typeof Sparkles;
  label: string;
  disabled?: boolean;
  onClick: () => void;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-8 flex-1 items-center justify-center gap-1.5 rounded-md border px-2 py-1 text-[10.5px] font-medium transition-all duration-200 ease-luxe disabled:opacity-50",
        primary
          ? "border-gold/30 bg-gold-soft/40 text-foreground/85 hover:border-gold/50"
          : "border-border bg-card/70 text-muted-foreground hover:border-gold/30 hover:text-foreground",
      )}
    >
      <Icon className={cn("size-3.5", primary && "text-gold-strong")} aria-hidden />
      {label}
    </button>
  );
}

function StarterChip({ question, onClick }: { question: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full rounded-md border border-border bg-card/60 px-2.5 py-2 text-left text-[11.5px] leading-snug text-foreground/80 transition-all duration-200 ease-luxe hover:border-gold/40 hover:bg-card"
    >
      {question}
    </button>
  );
}

/** The analyst panel — a grounded chat about the active dataset. */
export function AssistantPanel() {
  const messages = useAssistantStore((s) => s.messages);
  const busy = useAssistantStore((s) => s.busy);
  const ask = useAssistantStore((s) => s.ask);
  const runInsights = useAssistantStore((s) => s.runInsights);
  const runSummary = useAssistantStore((s) => s.runSummary);
  const runCritique = useAssistantStore((s) => s.runCritique);
  const clear = useAssistantStore((s) => s.clear);
  const { datasets, activeDatasetId, loadState } = useEditorStore();
  const active = datasets.find((d) => d.id === activeDatasetId) ?? datasets[0] ?? null;

  const [question, setQuestion] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, busy.active]);

  const starters = useMemo(() => (active ? starterQuestions(active) : []), [active]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || busy.active) return;
    setQuestion("");
    void ask(trimmed);
  };

  const hasMessages = messages.length > 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* header */}
      <div className="border-b border-border px-4 py-3.5">
        <p className="eyebrow">Assistant · grounded</p>
        <h3 className="mt-1 font-display text-lg font-semibold leading-none">The analyst</h3>
        {active ? (
          <p className="mt-1.5 truncate text-[10.5px] text-muted-foreground">
            {active.name}
            <span aria-hidden> · </span>
            <span className="tabular">{pluralize(active.rowCount, "row")}</span>
            {datasets.length > 1 ? (
              <>
                <span aria-hidden> · </span>
                <span>{datasets.length} datasets in scope</span>
              </>
            ) : null}
          </p>
        ) : loadState === "loading" ? (
          <div className="shimmer mt-2 h-3 w-24 rounded bg-muted" />
        ) : null}
      </div>

      {/* conversation */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {loadState === "loading" && !hasMessages ? (
          <div className="space-y-2.5">
            {[6, 9, 5, 7].map((w, i) => (
              <div key={i} className="shimmer h-3 rounded bg-muted" style={{ width: `${w * 10}%` }} />
            ))}
          </div>
        ) : !hasMessages ? (
          <motion.div variants={fadeRise} initial="hidden" animate="show" className="space-y-3.5">
            <p className="text-[12px] leading-relaxed text-foreground/75">
              Ask anything about your data — why it changed, who leads, what is
              unusual, what to put on the board. Every number in every answer is
              computed on this device from your rows.
            </p>
            {active ? (
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                  Try asking
                </p>
                <div className="mt-1.5 space-y-1.5">
                  {starters.map((starter) => (
                    <StarterChip key={starter} question={starter} onClick={() => void ask(starter)} />
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                Import a dataset first — the analyst reads only what the engine
                has computed.
              </p>
            )}
            <p className="flex items-start gap-1.5 text-[10px] leading-relaxed text-muted-foreground">
              <FileSpreadsheet className="mt-[1px] size-3 shrink-0" aria-hidden />
              Shares your question, column names and computed aggregates — never
              your raw rows. If the model is unreachable, a deterministic
              analyst answers in its place.
            </p>
          </motion.div>
        ) : (
          <div className="space-y-3">
            {messages.map((message) =>
              message.role === "user" ? (
                <div key={message.id} className="flex justify-end">
                  <p className="max-w-[85%] rounded-2xl rounded-br-md border border-border bg-muted/60 px-3 py-2 text-[12px] leading-relaxed">
                    {message.text}
                  </p>
                </div>
              ) : (
                <AnalystMessage key={message.id} message={message} />
              ),
            )}
          </div>
        )}

        {busy.active ? <div className="mt-3"><ThinkingCard label={busy.label} /></div> : null}
        <div ref={bottomRef} aria-hidden className="h-1" />
      </div>

      {/* quick actions */}
      <div
        className="flex items-center gap-1.5 border-t border-border px-3 py-2"
        role="toolbar"
        aria-label="Assistant quick actions"
      >
        <QuickAction
          icon={Sparkles}
          label="Insights"
          primary
          disabled={busy.active || !active}
          onClick={() => void runInsights()}
        />
        <QuickAction
          icon={BookOpen}
          label="Summary"
          disabled={busy.active || !active}
          onClick={() => void runSummary()}
        />
        <QuickAction
          icon={WandSparkles}
          label="Improve board"
          disabled={busy.active || !active}
          onClick={() => void runCritique()}
        />
        {hasMessages ? (
          <button
            type="button"
            onClick={clear}
            disabled={busy.active}
            aria-label="Clear the conversation"
            title="Clear the conversation"
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-all duration-200 ease-luxe hover:bg-sidebar-accent/60 hover:text-foreground disabled:opacity-50"
          >
            <RotateCcw className="size-3.5" aria-hidden />
          </button>
        ) : null}
      </div>

      {/* composer */}
      <form onSubmit={submit} className="border-t border-border bg-sidebar/40 px-3 py-2.5">
        <div className="relative">
          <Input
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder={
              busy.active
                ? busy.label + "…"
                : active
                  ? "Ask anything about your data…"
                  : "Import data to begin…"
            }
            disabled={busy.active || !active}
            aria-label="Ask the analyst"
            className="h-9 pr-10 text-[12px]"
            maxLength={400}
          />
          <Button
            type="submit"
            size="icon"
            variant="ghost"
            aria-label="Send the question"
            disabled={busy.active || question.trim().length === 0 || !active}
            className="absolute right-1 top-1/2 size-7 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          >
            <Send className="size-3.5" aria-hidden />
          </Button>
        </div>
        <p className="mt-1.5 flex items-center gap-1 text-[9.5px] text-muted-foreground/60">
          <ArrowUp className="size-2.5" aria-hidden />
          Enter sends · the answer arrives computed, not imagined
        </p>
      </form>
    </div>
  );
}
