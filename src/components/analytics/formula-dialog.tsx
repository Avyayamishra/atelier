"use client";

/**
 * ATELIER — FORMULA DIALOG
 *
 * Phase 6's flagship instrument: the studio where a calculated field is
 * authored. A real formula editor — overlay syntax highlighting over a
 * transparent textarea, caret autocomplete drawn from the function
 * catalogue and the dataset's columns, live findings from the validator,
 * and a test bench that folds the actual rows on this device. The house
 * voice stays quiet throughout: findings read like marginalia, errors
 * get a wavy underline, the gold never shouts.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { ChoiceSelect, DraftInput, Row, Section } from "@/components/editor/properties/controls";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  functionCatalogue,
  lookupFunction,
  parseFormula,
  runAggregateFormula,
  runRowFormula,
  validateFormula,
} from "@/engines/data";
import type { FormulaError, Token, ValidationContext } from "@/engines/data";
import type {
  CalculatedField,
  CellValue,
  ColumnType,
  DataColumn,
  NumericPresentation,
} from "@/engines/data/types";
import { formatMetricValue, pluralize, typeLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useEditorStore } from "@/stores/use-editor-store";

/* ------------------------------------------------------------------ *
 * Types & constants
 * ------------------------------------------------------------------ */

/** One catalogue entry (the registry re-exports no type — derive it). */
type CatalogueFn = ReturnType<typeof functionCatalogue>[number];

/** Where the formula evaluates. */
type EvalContext = CalculatedField["context"];

/** The presentation picker's "auto" state — stored as an absent value. */
type PresentationDraft = "auto" | NumericPresentation;

/** One candidate the autocomplete list offers under the caret. */
type FormulaSuggestion =
  | { kind: "function"; rank: number; fn: CatalogueFn }
  | {
      kind: "column";
      rank: number;
      name: string;
      detail: string;
      calculated: boolean;
    };

/** One coloured stretch of the highlighted formula. */
interface HighlightSegment {
  text: string;
  color: string;
  italic?: boolean;
  strong?: boolean;
  tabular?: boolean;
  underline?: boolean;
}

/* Stable empty snapshots — zustand selectors must return the same
 * reference across reads, or React loops on useSyncExternalStore. */
const NO_FIELDS: CalculatedField[] = [];
const NO_COLUMNS: DataColumn[] = [];
const NO_ROWS: CellValue[][] = [];

const STARTERS: string[] = [
  "SUM(Profit) / SUM(Sales) * 100",
  "SUM(Sales) / COUNTD(Order_ID)",
  "AVG([Discount]) * 100",
  "IF(SUM(Profit) > 0, 'good', 'poor')",
];

const KIND_OPTIONS: { value: EvalContext; label: string; short: string; hint: string }[] = [
  {
    value: "aggregate",
    label: "Measure (aggregate)",
    short: "Measure",
    hint: "Folds the whole table — one value",
  },
  {
    value: "row",
    label: "Column (per row)",
    short: "Column",
    hint: "Runs once per row — a virtual column",
  },
];

const TYPE_OPTIONS: { value: ColumnType; label: string }[] = [
  { value: "number", label: "Number" },
  { value: "text", label: "Text" },
  { value: "boolean", label: "True / false" },
];

const PRESENTATION_OPTIONS: { value: PresentationDraft; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "integer", label: "Integer" },
  { value: "decimal", label: "Decimal" },
  { value: "currency", label: "Currency" },
  { value: "percent", label: "Percent" },
];

/*
 * Token colours. The house rule is "no hard-coded colours" — and the
 * mandated hexes (champagne #A4863C, sage #7C9689, oxblood #8F3A2D,
 * taupe #5C5A4E, forest #1E3B2C) are exactly the theme's chart tokens
 * at their light values. Reading them through the variables keeps the
 * mandated colour on paper and a legible sibling by candlelight.
 */
const TOKEN_COLORS = {
  aggregate: "var(--chart-2)", // champagne — aggregate function names
  scalar: "var(--chart-3)", // sage — scalar functions, keywords
  column: "var(--chart-4)", // oxblood — column references
  number: "var(--chart-5)", // taupe — numerals
  string: "var(--primary)", // forest — quoted text
} as const;

const MUTED = "var(--muted-foreground)";

/* ------------------------------------------------------------------ *
 * Pure helpers
 * ------------------------------------------------------------------ */

/** Build the highlighted segments of the source, tokens and gaps in order. */
function buildSegments(
  source: string,
  tokens: Token[],
  errorRanges: { start: number; end: number }[],
  columnNames: Set<string>,
): HighlightSegment[] {
  const segments: HighlightSegment[] = [];
  const overlaps = (token: Token): boolean =>
    errorRanges.some((range) => token.start < range.end && token.end > range.start);

  let cursor = 0;
  const push = (text: string, base: Omit<HighlightSegment, "text">): void => {
    if (text === "") return;
    segments.push({ text, ...base });
  };

  tokens.forEach((token, i) => {
    if (token.start > cursor) push(source.slice(cursor, token.start), { color: MUTED });

    const next = tokens[i + 1];
    let base: Omit<HighlightSegment, "text">;
    switch (token.type) {
      case "ident": {
        if (next !== undefined && next.type === "lparen") {
          const fn = lookupFunction(token.text);
          base =
            fn !== null && fn.scope === "aggregate"
              ? { color: TOKEN_COLORS.aggregate, strong: true }
              : { color: TOKEN_COLORS.scalar, italic: true };
        } else if (columnNames.has(token.text.toLowerCase())) {
          base = { color: TOKEN_COLORS.column };
        } else {
          base = { color: MUTED };
        }
        break;
      }
      case "column":
        base = { color: TOKEN_COLORS.column };
        break;
      case "number":
        base = { color: TOKEN_COLORS.number, tabular: true };
        break;
      case "string":
        base = { color: TOKEN_COLORS.string };
        break;
      case "boolean":
      case "null":
        base = { color: TOKEN_COLORS.scalar };
        break;
      case "and":
      case "or":
      case "not":
        base = { color: TOKEN_COLORS.scalar, italic: true };
        break;
      default:
        base = { color: MUTED };
        break;
    }
    if (overlaps(token)) base = { ...base, underline: true };
    push(token.text, base);
    cursor = token.end;
  });

  if (cursor < source.length) push(source.slice(cursor), { color: MUTED });
  return segments;
}

/** The columns a formula names — `[Ref]` plus bare identifiers that match. */
function extractReferencedColumns(
  tokens: Token[],
  columns: DataColumn[],
): { name: string; index: number }[] {
  const byKey = new Map<string, number>();
  columns.forEach((col, i) => {
    const key = col.name.toLowerCase();
    if (!byKey.has(key)) byKey.set(key, i);
  });
  const seen = new Set<string>();
  const refs: { name: string; index: number }[] = [];
  tokens.forEach((token, i) => {
    let name: string | null = null;
    if (token.type === "column") {
      name = token.text.slice(1, token.text.endsWith("]") ? -1 : undefined);
    } else if (token.type === "ident" && tokens[i + 1]?.type !== "lparen") {
      name = token.text;
    }
    if (name === null) return;
    const index = byKey.get(name.toLowerCase());
    const display = index !== undefined ? columns[index].name : null;
    if (index === undefined || display === null) return;
    const key = display.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      refs.push({ name: display, index });
    }
  });
  return refs.slice(0, 4);
}

/** One cell of the test bench — quiet, truncated, honest about nulls. */
function formatCell(value: CellValue): string {
  if (value === null) return "—";
  if (typeof value === "number") return formatMetricValue(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  return value.length > 14 ? `${value.slice(0, 13)}…` : value;
}

/* ------------------------------------------------------------------ *
 * The dialog
 * ------------------------------------------------------------------ */

export function FormulaDialog({
  open,
  onOpenChange,
  datasetId,
  field,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  datasetId: string | null;
  /** the field being edited, or null when authoring a new one */
  field?: CalculatedField | null;
}) {
  /* ---- drafting state ---- */
  const [name, setName] = useState("");
  const [context, setContext] = useState<EvalContext>("aggregate");
  const [rowType, setRowType] = useState<ColumnType>("number");
  const [presentation, setPresentation] = useState<PresentationDraft>("auto");
  const [source, setSource] = useState("");
  const [seed, setSeed] = useState("");
  const [acOpen, setAcOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [saving, setSaving] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const pendingCaret = useRef<number | null>(null);
  const acOpenRef = useRef(false);

  /* The escape hatch reads this ref inside Radix's dialog handler —
   * syncing it from state must happen in an effect, never in render. */
  useEffect(() => {
    acOpenRef.current = acOpen;
  }, [acOpen]);

  /* ---- the dataset, as the analysis sees it ---- */
  const resolved = useEditorStore((s) => (datasetId ? s.resolvedDataset(datasetId) : null));
  /* Read the record's array directly (a stable reference) — calling the
   * store method here would mint a fresh empty array per read and loop
   * useSyncExternalStore. */
  const calculatedFields = useEditorStore((s) => {
    if (!datasetId) return NO_FIELDS;
    const dataset = s.datasets.find((d) => d.id === datasetId);
    return dataset?.calculatedFields ?? NO_FIELDS;
  });
  const saveCalculatedField = useEditorStore((s) => s.saveCalculatedField);

  /* Re-seed the draft whenever the dialog opens for a field — the
   * render-phase adjustment pattern (the same one DraftInput uses), so
   * no effect ever calls setState while the dialog settles. */
  const [openedFor, setOpenedFor] = useState<string>("closed");
  const openKey = open ? `open:${field?.id ?? "new"}` : "closed";
  if (openKey !== openedFor) {
    setOpenedFor(openKey);
    if (open) {
      setName(field?.name ?? "");
      setContext(field?.context ?? "aggregate");
      setRowType(field?.type ?? "number");
      setPresentation(field?.presentation ?? "auto");
      setSource(field?.formula ?? "");
      setSeed("");
      setAcOpen(false);
      setActiveIndex(0);
    }
  }

  /* ---- derived: columns, catalogue, parse, validation ---- */
  const columns = useMemo<DataColumn[]>(() => resolved?.columns ?? NO_COLUMNS, [resolved]);
  const rows = useMemo<CellValue[][]>(() => resolved?.rows ?? NO_ROWS, [resolved]);
  const columnKeys = useMemo(() => new Set(columns.map((c) => c.name.toLowerCase())), [columns]);
  const catalogue = useMemo(() => functionCatalogue(), []);

  const selfName = name.trim();

  const ctx = useMemo<ValidationContext>(
    () => ({
      // the resolvable columns: base + transformed + row-level calculated,
      // plus the other aggregate measures (for reuse).
      columns: [
        ...columns.map((c) => ({ name: c.name, type: c.type })),
        ...calculatedFields
          .filter(
            (f) =>
              f.context === "aggregate" &&
              f.name.toLowerCase() !== (field?.name ?? "").toLowerCase(),
          )
          .map((f) => ({ name: f.name, type: f.type })),
      ],
      context,
      calculatedFieldNames: calculatedFields.map((f) => f.name),
      selfName: selfName === "" ? null : selfName,
    }),
    [columns, calculatedFields, context, selfName, field],
  );

  const parsed = useMemo(() => parseFormula(source), [source]);
  const validation = useMemo(() => validateFormula(source, ctx), [source, ctx]);
  const errorRanges = useMemo(
    () =>
      validation.errors
        .filter((e): e is FormulaError & { start: number; end: number } =>
          e.start !== null && e.end !== null,
        )
        .map((e) => ({ start: e.start, end: e.end })),
    [validation],
  );
  const segments = useMemo(
    () => buildSegments(source, parsed.tokens, errorRanges, columnKeys),
    [source, parsed, errorRanges, columnKeys],
  );

  const nameCollision = useMemo(() => {
    const key = selfName.toLowerCase();
    if (key === "") return false;
    if (columns.some((c) => c.name.toLowerCase() === key)) return true;
    return calculatedFields.some((f) => f.id !== field?.id && f.name.toLowerCase() === key);
  }, [selfName, columns, calculatedFields, field]);

  /* ---- autocomplete candidates ---- */
  const columnPool = useMemo(() => {
    const pool: { name: string; detail: string; calculated: boolean }[] = columns.map((c) => ({
      name: c.name,
      detail: `${typeLabel(c.type)} column`,
      calculated: false,
    }));
    for (const f of calculatedFields) {
      if (f.context !== "aggregate") continue; // row fields are real columns already
      if (field !== null && field !== undefined && f.id === field.id) continue;
      if (columns.some((c) => c.name.toLowerCase() === f.name.toLowerCase())) continue;
      pool.push({ name: f.name, detail: "calculated measure — reuse", calculated: true });
    }
    return pool;
  }, [columns, calculatedFields, field]);

  const suggestions = useMemo<FormulaSuggestion[]>(() => {
    if (!acOpen || seed.length === 0) return [];
    const s = seed.toLowerCase();
    const fns: FormulaSuggestion[] = [];
    for (const fn of catalogue) {
      const n = fn.name.toLowerCase();
      if (n.startsWith(s)) fns.push({ kind: "function", rank: 0, fn });
      else if (n.includes(s)) fns.push({ kind: "function", rank: 1, fn });
    }
    const cols: FormulaSuggestion[] = [];
    for (const c of columnPool) {
      const n = c.name.toLowerCase();
      if (n.startsWith(s)) cols.push({ kind: "column", rank: 0, ...c });
      else if (n.includes(s)) cols.push({ kind: "column", rank: 1, ...c });
    }
    const label = (item: FormulaSuggestion): string =>
      item.kind === "function" ? item.fn.name : item.name;
    return [...fns.slice(0, 7), ...cols.slice(0, 6)].sort(
      (a, b) =>
        a.rank - b.rank ||
        (a.kind === "function" ? 0 : 1) - (b.kind === "function" ? 0 : 1) ||
        label(a).localeCompare(label(b)),
    );
  }, [acOpen, seed, catalogue, columnPool]);

  const active = suggestions.length === 0 ? 0 : Math.min(activeIndex, suggestions.length - 1);

  /* ---- caret bookkeeping ---- */
  const refreshAutocomplete = (text: string, caret: number): void => {
    const match = /[A-Za-z_][A-Za-z0-9_]*$/.exec(text.slice(0, caret));
    const nextSeed = match?.[0] ?? "";
    if (nextSeed.length >= 1) {
      setSeed(nextSeed);
      setAcOpen(true);
      setActiveIndex(0);
    } else {
      setSeed("");
      setAcOpen(false);
    }
  };

  /* The controlled textarea only accepts its selection after the paint. */
  useEffect(() => {
    const ta = textareaRef.current;
    if (ta !== null && pendingCaret.current !== null) {
      ta.setSelectionRange(pendingCaret.current, pendingCaret.current);
      pendingCaret.current = null;
    }
  }, [source]);

  const insertStarter = (starter: string): void => {
    setSource(starter);
    pendingCaret.current = starter.length;
    setSeed("");
    setAcOpen(false);
    textareaRef.current?.focus();
  };

  const applySuggestion = (suggestion: FormulaSuggestion): void => {
    const ta = textareaRef.current;
    if (ta === null) return;
    const caret = ta.selectionStart ?? source.length;
    const insertStart = Math.max(0, caret - seed.length);
    const insert =
      suggestion.kind === "function" ? `${suggestion.fn.name}(` : `[${suggestion.name}]`;
    setSource(`${source.slice(0, insertStart)}${insert}${source.slice(caret)}`);
    pendingCaret.current = insertStart + insert.length;
    setSeed("");
    setAcOpen(false);
    setActiveIndex(0);
    ta.focus();
  };

  /* ---- editor events ---- */
  const handleSourceChange = (e: React.ChangeEvent<HTMLTextAreaElement>): void => {
    setSource(e.target.value);
    refreshAutocomplete(e.target.value, e.target.selectionStart ?? e.target.value.length);
  };

  const handleCaretMove = (): void => {
    const ta = textareaRef.current;
    if (ta === null) return;
    refreshAutocomplete(ta.value, ta.selectionStart ?? ta.value.length);
  };

  const handleScroll = (e: React.UIEvent<HTMLTextAreaElement>): void => {
    const ta = e.currentTarget;
    if (preRef.current !== null) {
      preRef.current.scrollTop = ta.scrollTop;
      preRef.current.scrollLeft = ta.scrollLeft;
    }
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (!acOpen || suggestions.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % suggestions.length);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + suggestions.length) % suggestions.length);
      return;
    }
    if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      applySuggestion(suggestions[active] ?? suggestions[0]);
      return;
    }
    if (e.key === "Escape") {
      // Escape dismisses the suggestions first, not the dialog.
      e.preventDefault();
      e.stopPropagation();
      setAcOpen(false);
    }
  };

  /* ---- the test bench ---- */
  const testable = source.trim() !== "" && validation.errors.length === 0;

  const aggregateValue = useMemo(() => {
    if (!testable || context !== "aggregate" || rows.length === 0) return null;
    return runAggregateFormula(source, columns, rows);
  }, [testable, context, rows, columns, source]);

  const rowTest = useMemo(() => {
    if (!testable || context !== "row" || rows.length === 0) return null;
    const window = rows.slice(0, 8);
    const result = runRowFormula(source, columns, window);
    return {
      values: result.values,
      errorCount: result.errorCount,
      rows: window,
      columns: extractReferencedColumns(parsed.tokens, columns),
    };
  }, [testable, context, rows, columns, source, parsed]);

  /* ---- save ---- */
  const wantsPresentation = context === "aggregate" || rowType === "number";
  const canSave =
    datasetId !== null &&
    selfName !== "" &&
    source.trim() !== "" &&
    validation.errors.length === 0 &&
    !nameCollision;

  const saveHint =
    datasetId === null
      ? "No dataset is selected."
      : selfName === ""
        ? "Name the field to save."
        : nameCollision
          ? "That name is already a column or a field of this dataset."
          : source.trim() === ""
            ? "Write a formula to save."
            : validation.errors.length > 0
              ? "Resolve the findings to save."
              : null;

  const handleSave = async (): Promise<void> => {
    if (datasetId === null || !canSave || saving) return;
    setSaving(true);
    const saved: CalculatedField = {
      id: field?.id ?? `field-${Date.now().toString(36)}`,
      name: selfName,
      formula: source.trim(),
      context,
      type: context === "aggregate" ? "number" : rowType,
      presentation:
        wantsPresentation && presentation !== "auto" ? (presentation as NumericPresentation) : undefined,
      createdAt: field?.createdAt ?? Date.now(),
    };
    const ok = await saveCalculatedField(datasetId, saved);
    setSaving(false);
    if (!ok) return; // the store explains the failure
    toast.success("Field saved", {
      description: `“${selfName}” now reads as a ${
        context === "aggregate" ? "reusable measure" : "column"
      } on ${resolved?.name ?? "this dataset"}.`,
    });
    onOpenChange(false);
  };

  /* ---- render ---- */
  const listOpen = acOpen && suggestions.length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[92vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
        onEscapeKeyDown={(e) => {
          if (acOpenRef.current) e.preventDefault();
        }}
      >
        <div className="min-h-0 flex-1 overflow-y-auto">
          <DialogHeader className="px-6 pb-4 pt-6 text-left">
            <p className="eyebrow">Calculated field</p>
            <DialogTitle className="font-display text-lg font-semibold leading-tight">
              {field ? field.name : "A new measure"}
            </DialogTitle>
            <DialogDescription className="text-[11.5px] leading-relaxed">
              Compose a formula — measures fold the whole table, columns run once per row.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 px-6 pb-6">
            {/* ---- name & kind ---- */}
            <div className="space-y-3">
              <Row label="Name">
                <DraftInput
                  value={name}
                  onChange={setName}
                  maxLength={60}
                  placeholder="Margin"
                  ariaLabel="Field name"
                  className="max-w-[220px]"
                />
              </Row>
              <Row label="Kind">
                <div
                  role="radiogroup"
                  aria-label="Evaluation context"
                  onKeyDown={(e) => {
                    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                      e.preventDefault();
                      setContext((c) => (c === "aggregate" ? "row" : "aggregate"));
                    }
                  }}
                  className="flex overflow-hidden rounded-md border border-border bg-card"
                >
                  {KIND_OPTIONS.map((kind) => (
                    <button
                      key={kind.value}
                      type="button"
                      role="radio"
                      aria-checked={context === kind.value}
                      title={kind.hint}
                      onClick={() => setContext(kind.value)}
                      className={cn(
                        "h-7 whitespace-nowrap px-2.5 text-[11px] transition-colors duration-200 ease-luxe",
                        context === kind.value
                          ? "bg-gold-soft font-medium text-gold-strong"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <span className="sm:hidden">{kind.short}</span>
                      <span className="hidden sm:inline">{kind.label}</span>
                    </button>
                  ))}
                </div>
              </Row>
              {context === "row" ? (
                <Row label="Result type">
                  <ChoiceSelect
                    value={rowType}
                    options={TYPE_OPTIONS}
                    onChange={(v) => setRowType(v as ColumnType)}
                    ariaLabel="Result type"
                  />
                </Row>
              ) : null}
              {wantsPresentation ? (
                <Row label="Presentation">
                  <ChoiceSelect
                    value={presentation}
                    options={PRESENTATION_OPTIONS}
                    onChange={(v) => setPresentation(v as PresentationDraft)}
                    ariaLabel="Number presentation"
                  />
                </Row>
              ) : null}
            </div>

            {/* ---- the code editor ---- */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[10px] italic text-gold-strong">ƒ(x)</span>
                <span className="text-[10.5px] text-muted-foreground">Try:</span>
                {STARTERS.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    title={`Start from ${starter}`}
                    onClick={() => insertStarter(starter)}
                    className="rounded-full border border-border/70 bg-card px-2 py-0.5 font-mono text-[9.5px] leading-4 text-muted-foreground transition-colors duration-200 ease-luxe hover:border-gold/50 hover:bg-gold-soft/40 hover:text-gold-strong"
                  >
                    {starter}
                  </button>
                ))}
              </div>

              <div className="relative h-36 rounded-md border border-input bg-card transition-colors duration-200 ease-luxe focus-within:border-gold/60 focus-within:ring-1 focus-within:ring-gold/30">
                <pre
                  ref={preRef}
                  aria-hidden
                  className="pointer-events-none absolute inset-0 m-0 overflow-hidden whitespace-pre-wrap break-words rounded-md px-3 py-2.5 font-mono text-[12.5px] leading-6"
                >
                  {segments.map((seg, i) => (
                    <span
                      key={i}
                      style={{ color: seg.color }}
                      className={cn(
                        seg.italic && "italic",
                        seg.strong && "font-semibold",
                        seg.tabular && "tabular-nums",
                        seg.underline &&
                          "text-destructive underline decoration-wavy decoration-destructive/70 underline-offset-4",
                      )}
                    >
                      {seg.text}
                    </span>
                  ))}
                  {"\n"}
                </pre>
                <textarea
                  ref={textareaRef}
                  value={source}
                  onChange={handleSourceChange}
                  onKeyDown={handleEditorKeyDown}
                  onClick={handleCaretMove}
                  onBlur={() => setAcOpen(false)}
                  onScroll={handleScroll}
                  placeholder="SUM(Profit) / SUM(Sales) * 100"
                  role="combobox"
                  aria-label="Formula source"
                  aria-autocomplete="list"
                  aria-expanded={listOpen}
                  aria-controls={listOpen ? "formula-suggestions" : undefined}
                  aria-activedescendant={listOpen ? `formula-suggestion-${active}` : undefined}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  autoComplete="off"
                  className="absolute inset-0 h-full w-full resize-none whitespace-pre-wrap break-words rounded-md border-0 bg-transparent px-3 py-2.5 font-mono text-[12.5px] leading-6 text-transparent caret-foreground outline-none placeholder:text-muted-foreground/60"
                />

                {/* ---- autocomplete, anchored under the editor ---- */}
                {listOpen ? (
                  <div
                    id="formula-suggestions"
                    role="listbox"
                    aria-label="Formula suggestions"
                    className="absolute inset-x-0 top-full z-20 mt-1.5 overflow-hidden rounded-md border border-border bg-popover shadow-lg"
                  >
                    <ul className="max-h-72 overflow-y-auto py-1">
                      {suggestions.map((suggestion, i) => {
                        const isFunction = suggestion.kind === "function";
                        const label = isFunction ? suggestion.fn.name : suggestion.name;
                        const color = isFunction
                          ? suggestion.fn.scope === "aggregate"
                            ? TOKEN_COLORS.aggregate
                            : TOKEN_COLORS.scalar
                          : TOKEN_COLORS.column;
                        return (
                          <li key={`${suggestion.kind}-${label}`}>
                            <button
                              type="button"
                              id={`formula-suggestion-${i}`}
                              role="option"
                              aria-selected={i === active}
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => applySuggestion(suggestion)}
                              className={cn(
                                "flex w-full items-baseline gap-2 rounded-sm px-2.5 py-1.5 text-left transition-colors duration-200 ease-luxe",
                                i === active ? "bg-gold-soft" : "hover:bg-accent/60",
                              )}
                            >
                              <span
                                style={{ color }}
                                className={cn(
                                  "font-mono text-[11.5px]",
                                  isFunction && suggestion.fn.scope !== "aggregate" && "italic",
                                  isFunction && suggestion.fn.scope === "aggregate" && "font-semibold",
                                )}
                              >
                                {label}
                              </span>
                              {isFunction ? (
                                <span className="rounded bg-gold-soft px-1 text-[9px] font-medium uppercase tracking-wider text-gold-strong">
                                  {suggestion.fn.category}
                                </span>
                              ) : null}
                              <span className="min-w-0 flex-1 truncate text-[10px] leading-4 text-muted-foreground">
                                {isFunction
                                  ? `${suggestion.fn.signature} — ${suggestion.fn.description}`
                                  : suggestion.detail}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ) : null}
              </div>
            </div>

            {/* ---- findings ---- */}
            <div>
              {validation.errors.length === 0 && validation.warnings.length === 0 ? (
                source.trim() === "" ? (
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    A quiet page — findings appear as you write.
                  </p>
                ) : (
                  <p className="flex flex-wrap items-center gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
                    <span>Valid — reads as</span>
                    <span className="inline-flex items-center rounded-full border border-gold/40 bg-gold-soft px-1.5 py-px text-[9.5px] font-medium uppercase tracking-[0.1em] text-gold-strong">
                      → {validation.type}
                    </span>
                  </p>
                )
              ) : (
                <ul className="space-y-1">
                  {validation.errors.map((e, i) => (
                    <li
                      key={`error-${i}`}
                      className="flex gap-1.5 text-[11px] leading-relaxed text-foreground/85"
                    >
                      <span
                        className="mt-[7px] size-1 shrink-0 rounded-full bg-destructive"
                        aria-hidden
                      />
                      <span>{e.message}</span>
                    </li>
                  ))}
                  {validation.warnings.map((w, i) => (
                    <li
                      key={`warning-${i}`}
                      className="flex gap-1.5 text-[11px] leading-relaxed text-muted-foreground"
                    >
                      <span className="mt-[7px] size-1 shrink-0 rounded-full bg-gold" aria-hidden />
                      <span>{w.message}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* ---- the test bench ---- */}
            <div className="rounded-md border border-border/70 bg-card/40">
              <Section label="Test on the data" defaultOpen={false} hint="Evaluated live, on this device, over the effective dataset.">
                {!testable ? (
                  <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                    Resolve the findings above — the value appears once the formula reads.
                  </p>
                ) : context === "aggregate" ? (
                  <div>
                    <p className="font-display text-[26px] font-semibold leading-none tabular-nums text-foreground/95">
                      {aggregateValue === null ? "—" : formatMetricValue(aggregateValue)}
                    </p>
                    <p className="mt-1.5 text-[10.5px] leading-relaxed text-muted-foreground">
                      {rows.length === 0
                        ? "This dataset carries no rows yet."
                        : `over ${pluralize(rows.length, "row")} — folds all ${rows.length.toLocaleString()} rows on this device.`}
                    </p>
                  </div>
                ) : rowTest !== null ? (
                  <div className="space-y-1.5">
                    <div className="overflow-x-auto rounded-md border border-border/70">
                      <table className="w-full border-collapse text-left">
                        <thead>
                          <tr className="border-b border-border bg-muted/40">
                            {rowTest.columns.map((c) => (
                              <th
                                key={c.name}
                                scope="col"
                                className="px-2 py-1 text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-foreground"
                              >
                                {c.name}
                              </th>
                            ))}
                            <th
                              scope="col"
                              className="bg-gold-soft/60 px-2 py-1 text-[9px] font-semibold uppercase tracking-[0.1em] text-gold-strong"
                            >
                              ƒ {selfName === "" ? "result" : selfName}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {rowTest.rows.map((row, r) => (
                            <tr key={r} className="border-b border-border/50 last:border-b-0">
                              {rowTest.columns.map((c) => (
                                <td
                                  key={c.name}
                                  className="max-w-[10rem] truncate px-2 py-1 text-[10.5px] tabular-nums text-foreground/80"
                                >
                                  {formatCell(row[c.index] ?? null)}
                                </td>
                              ))}
                              <td className="bg-gold-soft/40 px-2 py-1 text-[10.5px] font-medium tabular-nums text-foreground">
                                {formatCell(rowTest.values[r] ?? null)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                      {rowTest.errorCount > 0
                        ? `${rowTest.errorCount} of ${rowTest.rows.length} rows read null`
                        : "every row reads cleanly"}
                    </p>
                  </div>
                ) : (
                  <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                    This dataset carries no rows yet.
                  </p>
                )}
              </Section>
            </div>
          </div>
        </div>

        <DialogFooter className="border-t border-border px-6 py-4">
          {!canSave && saveHint !== null ? (
            <p className="mr-auto pr-4 text-[10.5px] leading-relaxed text-muted-foreground">
              {saveHint}
            </p>
          ) : null}
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!canSave || saving}
            onClick={() => void handleSave()}
          >
            {saving ? "Saving…" : "Save field"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
