"use client";

/**
 * ATELIER — TRANSFORM STUDIO
 *
 * The preparation room: a side sheet where a dataset's transformation
 * pipeline is drafted step by step — rename, retype, filter, dedupe,
 * fill, calculate, split, merge, group, pivot, unpivot, extract dates.
 *
 * The draft lives in local state, seeded from the persisted pipeline
 * whenever the sheet opens; the RAW imported rows are folded through
 * `applyTransforms` for a live preview (the draft is the only pipeline
 * applied — never the saved one, so editing never double-applies);
 * and nothing is written back to the dataset until "Apply".
 */

import { useMemo, useState } from "react";
import {
  ArrowRight,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Columns3,
  Copy,
  Filter as FilterIcon,
  FolderInput,
  FunctionSquare,
  Loader2,
  Merge as MergeIcon,
  Paintbrush,
  Repeat as RepeatIcon,
  Scissors,
  Table2,
  Trash2,
  Type as TypeIcon,
} from "lucide-react";
import { toast } from "sonner";

import { DataTable } from "@/components/data/data-table";
import {
  ChoiceSelect,
  DraftInput,
  Row,
  TinyIconButton,
  ToggleRow,
  type LabeledOption,
} from "@/components/editor/properties/controls";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { applyTransforms, uniqueColumnName } from "@/engines/data";
import type {
  AggregateOp,
  CellValue,
  ColumnType,
  DataColumn,
  DatePart,
  FilterOperator,
  MissingStrategy,
  TransformReport,
  TransformStep,
} from "@/engines/data/types";
import { pluralize, typeLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useEditorStore } from "@/stores/use-editor-store";

/* ------------------------------------------------------------------ *
 * Step kinds, labels, icons
 * ------------------------------------------------------------------ */

type OpKind = TransformStep["op"];

type RenameStep = Extract<TransformStep, { op: "rename" }>;
type RetypeStep = Extract<TransformStep, { op: "retype" }>;
type FilterStep = Extract<TransformStep, { op: "filter" }>;
type DedupeStep = Extract<TransformStep, { op: "dedupe" }>;
type FillMissingStep = Extract<TransformStep, { op: "fill-missing" }>;
type CalcColumnStep = Extract<TransformStep, { op: "calc-column" }>;
type SplitStep = Extract<TransformStep, { op: "split" }>;
type MergeStep = Extract<TransformStep, { op: "merge" }>;
type GroupCategoriesStep = Extract<TransformStep, { op: "group-categories" }>;
type PivotStep = Extract<TransformStep, { op: "pivot" }>;
type UnpivotStep = Extract<TransformStep, { op: "unpivot" }>;
type DateExtractStep = Extract<TransformStep, { op: "date-extract" }>;

const OP_ORDER: OpKind[] = [
  "rename",
  "retype",
  "filter",
  "dedupe",
  "fill-missing",
  "calc-column",
  "split",
  "merge",
  "group-categories",
  "pivot",
  "unpivot",
  "date-extract",
];

const OP_LABELS: Record<OpKind, string> = {
  rename: "Rename",
  retype: "Change type",
  filter: "Filter rows",
  dedupe: "Remove duplicates",
  "fill-missing": "Handle missing",
  "calc-column": "Calculated column",
  split: "Split column",
  merge: "Merge columns",
  "group-categories": "Group categories",
  pivot: "Pivot",
  unpivot: "Unpivot",
  "date-extract": "Extract date part",
};

const OP_ICONS: Record<OpKind, typeof TypeIcon> = {
  rename: TypeIcon,
  retype: RepeatIcon,
  filter: FilterIcon,
  dedupe: Copy,
  "fill-missing": Paintbrush,
  "calc-column": FunctionSquare,
  split: Scissors,
  merge: MergeIcon,
  "group-categories": FolderInput,
  pivot: Table2,
  unpivot: Columns3,
  "date-extract": CalendarClock,
};

/* ------------------------------------------------------------------ *
 * Option sets for the step editors
 * ------------------------------------------------------------------ */

const RETYPE_OPTIONS: { value: ColumnType; label: string }[] = [
  { value: "number", label: typeLabel("number") },
  { value: "text", label: typeLabel("text") },
  { value: "date", label: typeLabel("date") },
  { value: "boolean", label: typeLabel("boolean") },
];

const FILTER_OPERATORS: { value: FilterOperator; label: string }[] = [
  { value: "equals", label: "equals" },
  { value: "not-equals", label: "not equals" },
  { value: "contains", label: "contains" },
  { value: "starts-with", label: "starts with" },
  { value: "ends-with", label: "ends with" },
  { value: "greater", label: ">" },
  { value: "greater-or-equal", label: "≥" },
  { value: "less", label: "<" },
  { value: "less-or-equal", label: "≤" },
  { value: "is-empty", label: "is empty" },
  { value: "not-empty", label: "is not empty" },
];

const MISSING_STRATEGIES: { value: MissingStrategy; label: string }[] = [
  { value: "fill-zero", label: "Zero" },
  { value: "fill-mean", label: "Mean" },
  { value: "fill-median", label: "Median" },
  { value: "fill-mode", label: "Most frequent" },
  { value: "fill-value", label: "My value" },
  { value: "drop-rows", label: "Drop rows" },
];

const SPLIT_PARTS: LabeledOption[] = [
  { value: "2", label: "into 2 parts" },
  { value: "3", label: "into 3 parts" },
  { value: "4", label: "into 4 parts" },
];

const DATE_PARTS: { value: DatePart; label: string }[] = [
  { value: "year", label: "Year" },
  { value: "quarter", label: "Quarter" },
  { value: "month", label: "Month" },
  { value: "month-name", label: "Month name" },
  { value: "weekday", label: "Weekday" },
  { value: "week", label: "Week of year" },
  { value: "day", label: "Day" },
  { value: "iso-date", label: "ISO date" },
];

const AGGREGATES: { value: AggregateOp; label: string }[] = [
  { value: "sum", label: "Sum" },
  { value: "avg", label: "Average" },
  { value: "count", label: "Count" },
  { value: "count-distinct", label: "Distinct count" },
  { value: "min", label: "Min" },
  { value: "max", label: "Max" },
  { value: "median", label: "Median" },
  { value: "stddev", label: "Std deviation" },
  { value: "variance", label: "Variance" },
  { value: "percentile", label: "Percentile" },
];

/** Sentinel for the dedupe key selects ("this key is not used"). */
const KEY_UNUSED = "__none__";

/** A monotonically increasing id for freshly added steps. */
let stepSequence = 0;
function nextStepId(): string {
  stepSequence += 1;
  return `t-${Date.now().toString(36)}-${stepSequence}`;
}

/* ------------------------------------------------------------------ *
 * Pure helpers — summaries, options, defaults
 * ------------------------------------------------------------------ */

interface PrepState {
  columns: DataColumn[];
  rows: CellValue[][];
}

/** The step's one-line human summary, composed from its own fields. */
function stepSummary(step: TransformStep): string {
  switch (step.op) {
    case "rename":
      return `Renamed "${step.column}" to "${step.to}"`;
    case "retype":
      return `"${step.column}" read as ${typeLabel(step.to)}`;
    case "filter":
      return `${step.column} ${filterPhrase(step.operator, step.value)}`;
    case "dedupe":
      return step.columns.length === 0
        ? "Match the whole row"
        : `Keys: ${step.columns.map((c) => `"${c}"`).join(", ")}`;
    case "fill-missing":
      return `Fill missing "${step.column}" ${missingPhrase(step.strategy, step.fillValue)}`;
    case "calc-column":
      return `"${step.name}" = ${
        step.formula.trim() === "" ? "formula pending" : step.formula
      }`;
    case "split":
      return `Split "${step.column}" by "${step.delimiter}" into ${step.parts} parts`;
    case "merge":
      return `Merge "${step.columns[0]}" and "${step.columns[1]}" into "${step.name}"`;
    case "group-categories": {
      const renames = Object.keys(step.mappings).length;
      return renames === 0
        ? `Group "${step.column}" categories`
        : `Group "${step.column}" — ${renames} renames`;
    }
    case "pivot":
      return `Pivot "${step.rowDimension}" × "${step.columnDimension}" — ${aggregateLabel(step.agg)} of "${step.measure}"`;
    case "unpivot":
      return `Unpivot ${step.columns.length} columns into "${step.nameColumn}" / "${step.valueColumn}"`;
    case "date-extract":
      return `Extract ${datePartLabel(step.part)} from "${step.column}"`;
  }
}

function filterPhrase(operator: FilterOperator, value: string): string {
  switch (operator) {
    case "equals":
      return `is "${value}"`;
    case "not-equals":
      return `is not "${value}"`;
    case "contains":
      return `contains "${value}"`;
    case "starts-with":
      return `starts with "${value}"`;
    case "ends-with":
      return `ends with "${value}"`;
    case "greater":
      return `is greater than ${value}`;
    case "greater-or-equal":
      return `is at least ${value}`;
    case "less":
      return `is less than ${value}`;
    case "less-or-equal":
      return `is at most ${value}`;
    case "is-empty":
      return "is empty";
    case "not-empty":
      return "is not empty";
  }
}

function missingPhrase(strategy: MissingStrategy, fillValue: string): string {
  switch (strategy) {
    case "fill-zero":
      return "with zero";
    case "fill-mean":
      return "with the mean";
    case "fill-median":
      return "with the median";
    case "fill-mode":
      return "with the most frequent value";
    case "fill-value":
      return `with "${fillValue}"`;
    case "drop-rows":
      return "by dropping rows";
  }
}

function datePartLabel(part: DatePart): string {
  switch (part) {
    case "year":
      return "year";
    case "quarter":
      return "quarter";
    case "month":
      return "month";
    case "month-name":
      return "month name";
    case "weekday":
      return "weekday";
    case "week":
      return "week of year";
    case "day":
      return "day";
    case "iso-date":
      return "ISO date";
  }
}

function aggregateLabel(agg: AggregateOp): string {
  return AGGREGATES.find((a) => a.value === agg)?.label ?? agg;
}

/** The input→output delta, e.g. "2 rows removed · 1 column added". */
function deltaText(rowDelta: number, columnDelta: number): string {
  const parts: string[] = [];
  if (rowDelta < 0) parts.push(pluralize(-rowDelta, "row removed", "rows removed"));
  if (rowDelta > 0) parts.push(pluralize(rowDelta, "row added", "rows added"));
  if (columnDelta < 0) parts.push(pluralize(-columnDelta, "column removed", "columns removed"));
  if (columnDelta > 0) parts.push(pluralize(columnDelta, "column added", "columns added"));
  return parts.length > 0 ? parts.join(" · ") : "No change to the row and column counts.";
}

/**
 * Options for a column picker. When the step still references a column
 * the previous state no longer carries, it is offered as "— missing"
 * rather than silently vanishing from the list.
 */
function columnOptionsFor(columns: DataColumn[], current?: string): LabeledOption[] {
  const options: LabeledOption[] = columns.map((column) => ({
    value: column.name,
    label: column.name,
  }));
  if (current !== undefined && current !== "" && !columns.some((column) => column.name === current)) {
    options.unshift({ value: current, label: `${current} — missing` });
  }
  return options;
}

/** The six most frequent values of one column, by frequency then name. */
function topValuesOf(columns: DataColumn[], rows: CellValue[][], column: string): string[] {
  const index = columns.findIndex(
    (c) => c.name.toLowerCase() === column.trim().toLowerCase(),
  );
  if (index < 0) return [];
  const counts = new Map<string, number>();
  for (const row of rows) {
    const cell = row[index];
    if (cell === null || cell === undefined) continue;
    const text = typeof cell === "boolean" ? (cell ? "true" : "false") : String(cell);
    if (text.trim() === "") continue;
    counts.set(text, (counts.get(text) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6)
    .map(([value]) => value);
}

/** The first column carrying at least one empty cell, else the first column. */
function firstColumnWithMissing(columns: DataColumn[], rows: CellValue[][]): string {
  for (let c = 0; c < columns.length; c += 1) {
    for (const row of rows) {
      const cell = row[c];
      if (cell === null || cell === undefined || (typeof cell === "string" && cell.trim() === "")) {
        return columns[c].name;
      }
    }
  }
  return columns[0]?.name ?? "";
}

/** A fresh step of the given kind, with sensible defaults from the end state. */
function makeStep(op: OpKind, columns: DataColumn[], rows: CellValue[][]): TransformStep {
  const id = nextStepId();
  const first = columns[0]?.name ?? "";
  const textNames = columns.filter((c) => c.type === "text").map((c) => c.name);
  const numberNames = columns.filter((c) => c.type === "number").map((c) => c.name);
  const firstDate = columns.find((c) => c.type === "date")?.name ?? first;
  switch (op) {
    case "rename":
      return { id, op, column: first, to: first };
    case "retype":
      return {
        id,
        op,
        column: columns.find((c) => c.type !== "number")?.name ?? first,
        to: "number",
      };
    case "filter":
      return { id, op, column: first, operator: "equals", value: "" };
    case "dedupe":
      return { id, op, columns: [] };
    case "fill-missing":
      return {
        id,
        op,
        column: firstColumnWithMissing(columns, rows),
        strategy: "fill-zero",
        fillValue: "0",
      };
    case "calc-column":
      return { id, op, name: "Calc", formula: "" };
    case "split":
      return { id, op, column: textNames[0] ?? first, delimiter: ", ", parts: 2 };
    case "merge": {
      const a = textNames[0] ?? first;
      const b = textNames[1] ?? a;
      return { id, op, columns: [a, b], name: "Merged", separator: " " };
    }
    case "group-categories":
      return { id, op, column: textNames[0] ?? first, mappings: {} };
    case "pivot":
      return {
        id,
        op,
        rowDimension: textNames[0] ?? first,
        columnDimension: textNames[1] ?? textNames[0] ?? first,
        measure: numberNames[0] ?? first,
        agg: "sum",
      };
    case "unpivot": {
      const numberKeys = numberNames.slice(0, 3);
      const picked =
        numberKeys.length > 0 ? numberKeys : columns.slice(0, 3).map((c) => c.name);
      return { id, op, columns: picked, nameColumn: "Attribute", valueColumn: "Value" };
    }
    case "date-extract":
      return { id, op, column: firstDate, part: "year" };
  }
}

/* ------------------------------------------------------------------ *
 * Inline step editors — one per operation
 * ------------------------------------------------------------------ */

function RenameEditor({
  step,
  columns,
  onPatch,
}: {
  step: RenameStep;
  columns: DataColumn[];
  onPatch: (patch: Partial<RenameStep>) => void;
}) {
  // Uniquing ignores the column being renamed (renaming "A" to "A" stays legal).
  const others = columns.filter((c) => c.name !== step.column).map((c) => c.name);
  return (
    <div className="space-y-2">
      <Row label="Column">
        <ChoiceSelect
          value={step.column}
          ariaLabel="Column to rename"
          options={columnOptionsFor(columns, step.column)}
          onChange={(v) => onPatch({ column: v })}
        />
      </Row>
      <Row label="Rename to">
        <DraftInput
          value={step.to}
          placeholder="New name"
          ariaLabel="New column name"
          className="w-full"
          onChange={(v) => onPatch({ to: uniqueColumnName(v, others) })}
        />
      </Row>
    </div>
  );
}

function RetypeEditor({
  step,
  columns,
  onPatch,
}: {
  step: RetypeStep;
  columns: DataColumn[];
  onPatch: (patch: Partial<RetypeStep>) => void;
}) {
  return (
    <div className="space-y-2">
      <Row label="Column">
        <ChoiceSelect
          value={step.column}
          ariaLabel="Column to retype"
          options={columnOptionsFor(columns, step.column)}
          onChange={(v) => onPatch({ column: v })}
        />
      </Row>
      <Row label="Read as">
        <ChoiceSelect
          value={step.to}
          ariaLabel="New column type"
          options={RETYPE_OPTIONS}
          onChange={(v) => onPatch({ to: v as ColumnType })}
        />
      </Row>
    </div>
  );
}

function FilterEditor({
  step,
  columns,
  onPatch,
}: {
  step: FilterStep;
  columns: DataColumn[];
  onPatch: (patch: Partial<FilterStep>) => void;
}) {
  const needsValue = step.operator !== "is-empty" && step.operator !== "not-empty";
  return (
    <div className="space-y-2">
      <Row label="Column">
        <ChoiceSelect
          value={step.column}
          ariaLabel="Filter column"
          options={columnOptionsFor(columns, step.column)}
          onChange={(v) => onPatch({ column: v })}
        />
      </Row>
      <Row label="Keep rows where">
        <ChoiceSelect
          value={step.operator}
          ariaLabel="Filter operator"
          options={FILTER_OPERATORS}
          onChange={(v) => onPatch({ operator: v as FilterOperator })}
        />
      </Row>
      {needsValue ? (
        <Row label="Value">
          <DraftInput
            value={step.value}
            placeholder="e.g. East"
            ariaLabel="Filter value"
            className="w-full"
            onChange={(v) => onPatch({ value: v })}
          />
        </Row>
      ) : null}
    </div>
  );
}

function DedupeEditor({
  step,
  columns,
  onPatch,
}: {
  step: DedupeStep;
  columns: DataColumn[];
  onPatch: (patch: Partial<DedupeStep>) => void;
}) {
  const wholeRow = step.columns.length === 0;
  const firstColumnName = columns[0]?.name ?? "";
  const setKey = (slot: number, value: string) => {
    const slots = [step.columns[0] ?? "", step.columns[1] ?? "", step.columns[2] ?? ""];
    slots[slot] = value === KEY_UNUSED ? "" : value;
    onPatch({ columns: slots.filter((k) => k !== "") });
  };
  return (
    <div className="space-y-2">
      <ToggleRow
        label="Match the whole row"
        checked={wholeRow}
        onChange={(whole) =>
          onPatch({ columns: whole ? [] : [firstColumnName] })
        }
      />
      {wholeRow ? null : (
        <div className="space-y-2">
          {[0, 1, 2].map((slot) => {
            const value = step.columns[slot] ?? "";
            return (
              <Row key={slot} label={`Key ${slot + 1}`}>
                <ChoiceSelect
                  value={value === "" ? KEY_UNUSED : value}
                  ariaLabel={`Dedupe key ${slot + 1}`}
                  options={[
                    { value: KEY_UNUSED, label: "not used" },
                    ...columnOptionsFor(columns, value),
                  ]}
                  onChange={(next) => setKey(slot, next)}
                />
              </Row>
            );
          })}
        </div>
      )}
    </div>
  );
}

function FillMissingEditor({
  step,
  columns,
  onPatch,
}: {
  step: FillMissingStep;
  columns: DataColumn[];
  onPatch: (patch: Partial<FillMissingStep>) => void;
}) {
  return (
    <div className="space-y-2">
      <Row label="Column">
        <ChoiceSelect
          value={step.column}
          ariaLabel="Column with missing values"
          options={columnOptionsFor(columns, step.column)}
          onChange={(v) => onPatch({ column: v })}
        />
      </Row>
      <Row label="Strategy">
        <ChoiceSelect
          value={step.strategy}
          ariaLabel="Missing value strategy"
          options={MISSING_STRATEGIES}
          onChange={(v) => onPatch({ strategy: v as MissingStrategy })}
        />
      </Row>
      {step.strategy === "fill-value" ? (
        <Row label="Fill with">
          <DraftInput
            value={step.fillValue}
            placeholder="e.g. 0"
            ariaLabel="Fill value"
            className="w-full"
            onChange={(v) => onPatch({ fillValue: v })}
          />
        </Row>
      ) : null}
    </div>
  );
}

function CalcColumnEditor({
  step,
  columns,
  onPatch,
}: {
  step: CalcColumnStep;
  columns: DataColumn[];
  onPatch: (patch: Partial<CalcColumnStep>) => void;
}) {
  const existing = columns.map((c) => c.name);
  return (
    <div className="space-y-2">
      <Row label="Column name">
        <DraftInput
          value={step.name}
          placeholder="e.g. Margin"
          ariaLabel="Calculated column name"
          className="w-full"
          onChange={(v) => onPatch({ name: uniqueColumnName(v, existing) })}
        />
      </Row>
      <Row label="Formula" stacked>
        <DraftInput
          value={step.formula}
          placeholder="[Price] * [Units] * (1 - ZN([Discount]))"
          ariaLabel="Row-level formula"
          className="w-full font-mono text-[11px]"
          onChange={(v) => onPatch({ formula: v })}
        />
      </Row>
    </div>
  );
}

function SplitEditor({
  step,
  columns,
  onPatch,
}: {
  step: SplitStep;
  columns: DataColumn[];
  onPatch: (patch: Partial<SplitStep>) => void;
}) {
  return (
    <div className="space-y-2">
      <Row label="Column">
        <ChoiceSelect
          value={step.column}
          ariaLabel="Column to split"
          options={columnOptionsFor(columns, step.column)}
          onChange={(v) => onPatch({ column: v })}
        />
      </Row>
      <Row label="Delimiter">
        <DraftInput
          value={step.delimiter}
          placeholder=", "
          ariaLabel="Delimiter"
          className="w-full"
          onChange={(v) => onPatch({ delimiter: v })}
        />
      </Row>
      <Row label="Parts">
        <ChoiceSelect
          value={String(step.parts)}
          ariaLabel="Number of parts"
          options={SPLIT_PARTS}
          onChange={(v) => onPatch({ parts: Number(v) })}
        />
      </Row>
    </div>
  );
}

function MergeEditor({
  step,
  columns,
  onPatch,
}: {
  step: MergeStep;
  columns: DataColumn[];
  onPatch: (patch: Partial<MergeStep>) => void;
}) {
  const existing = columns.map((c) => c.name);
  return (
    <div className="space-y-2">
      <Row label="First column">
        <ChoiceSelect
          value={step.columns[0]}
          ariaLabel="First column to merge"
          options={columnOptionsFor(columns, step.columns[0])}
          onChange={(v) => onPatch({ columns: [v, step.columns[1]] })}
        />
      </Row>
      <Row label="Second column">
        <ChoiceSelect
          value={step.columns[1]}
          ariaLabel="Second column to merge"
          options={columnOptionsFor(columns, step.columns[1])}
          onChange={(v) => onPatch({ columns: [step.columns[0], v] })}
        />
      </Row>
      <Row label="New column">
        <DraftInput
          value={step.name}
          placeholder="e.g. Full name"
          ariaLabel="Merged column name"
          className="w-full"
          onChange={(v) => onPatch({ name: uniqueColumnName(v, existing) })}
        />
      </Row>
      <Row label="Separator">
        <DraftInput
          value={step.separator}
          placeholder=" "
          ariaLabel="Separator between values"
          className="w-full"
          onChange={(v) => onPatch({ separator: v })}
        />
      </Row>
    </div>
  );
}

function GroupCategoriesEditor({
  step,
  columns,
  rows,
  onPatch,
}: {
  step: GroupCategoriesStep;
  columns: DataColumn[];
  rows: CellValue[][];
  onPatch: (patch: Partial<GroupCategoriesStep>) => void;
}) {
  const topValues = useMemo(
    () => topValuesOf(columns, rows, step.column),
    [columns, rows, step.column],
  );
  const existing = columns.map((c) => c.name);
  const setMapping = (value: string, rename: string) => {
    const next = { ...step.mappings };
    const trimmed = rename.trim();
    if (trimmed === "" || trimmed === value) delete next[value];
    else next[value] = trimmed;
    onPatch({ mappings: next });
  };
  const commitNewName = (raw: string) => {
    const trimmed = raw.trim();
    onPatch({
      name: trimmed === "" ? undefined : uniqueColumnName(trimmed, existing),
    });
  };
  return (
    <div className="space-y-2">
      <Row label="Column">
        <ChoiceSelect
          value={step.column}
          ariaLabel="Column to group"
          options={columnOptionsFor(columns, step.column)}
          onChange={(v) => onPatch({ column: v })}
        />
      </Row>
      <Row label="As new column">
        <DraftInput
          value={step.name ?? ""}
          placeholder="leave empty to rename in place"
          ariaLabel="New grouped column name"
          className="w-full"
          onChange={commitNewName}
        />
      </Row>
      <div className="space-y-1.5 pt-1">
        <p className="text-[10.5px] leading-relaxed text-muted-foreground">
          Top values — leave a field empty to keep the value as-is.
        </p>
        {topValues.length === 0 ? (
          <p className="text-[10.5px] italic text-muted-foreground/70">
            No values found in this column yet.
          </p>
        ) : (
          topValues.map((value) => (
            <div key={value} className="flex items-center gap-2">
              <span
                className="w-2/5 shrink-0 truncate text-[11.5px] text-foreground/85"
                title={value}
              >
                {value}
              </span>
              <span aria-hidden className="text-[10px] text-muted-foreground">
                →
              </span>
              <DraftInput
                value={step.mappings[value] ?? ""}
                placeholder="renamed to…"
                ariaLabel={`Rename ${value} to`}
                className="min-w-0 flex-1"
                onChange={(next) => setMapping(value, next)}
              />
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function PivotEditor({
  step,
  columns,
  onPatch,
}: {
  step: PivotStep;
  columns: DataColumn[];
  onPatch: (patch: Partial<PivotStep>) => void;
}) {
  const numeric = columns.filter((c) => c.type === "number");
  const measureOptions =
    numeric.length > 0
      ? columnOptionsFor(numeric, step.measure)
      : columnOptionsFor(columns, step.measure);
  return (
    <div className="space-y-2">
      <Row label="Rows">
        <ChoiceSelect
          value={step.rowDimension}
          ariaLabel="Row dimension"
          options={columnOptionsFor(columns, step.rowDimension)}
          onChange={(v) => onPatch({ rowDimension: v })}
        />
      </Row>
      <Row label="Columns">
        <ChoiceSelect
          value={step.columnDimension}
          ariaLabel="Column dimension"
          options={columnOptionsFor(columns, step.columnDimension)}
          onChange={(v) => onPatch({ columnDimension: v })}
        />
      </Row>
      <Row label="Measure">
        <ChoiceSelect
          value={step.measure}
          ariaLabel="Measure"
          options={measureOptions}
          onChange={(v) => onPatch({ measure: v })}
        />
      </Row>
      <Row label="Aggregate">
        <ChoiceSelect
          value={step.agg}
          ariaLabel="Aggregation"
          options={AGGREGATES}
          onChange={(v) => onPatch({ agg: v as AggregateOp })}
        />
      </Row>
    </div>
  );
}

function UnpivotEditor({
  step,
  columns,
  onPatch,
}: {
  step: UnpivotStep;
  columns: DataColumn[];
  onPatch: (patch: Partial<UnpivotStep>) => void;
}) {
  const existing = columns.map((c) => c.name);
  const toggleColumn = (name: string) => {
    if (step.columns.includes(name)) {
      if (step.columns.length <= 1) return; // at least one column is required
      onPatch({ columns: step.columns.filter((c) => c !== name) });
    } else {
      onPatch({ columns: [...step.columns, name] });
    }
  };
  return (
    <div className="space-y-2">
      <Row label="Columns to unpivot" stacked>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Columns to unpivot">
          {columns.map((column) => {
            const active = step.columns.includes(column.name);
            return (
              <button
                key={column.name}
                type="button"
                aria-pressed={active}
                onClick={() => toggleColumn(column.name)}
                className={cn(
                  "rounded-md border px-2 py-1 text-[10.5px] transition-colors duration-200 ease-luxe",
                  active
                    ? "border-gold/60 bg-gold-soft text-foreground"
                    : "border-border text-muted-foreground hover:border-gold/40 hover:text-foreground",
                )}
              >
                {column.name}
              </button>
            );
          })}
        </div>
      </Row>
      <Row label="Name column">
        <DraftInput
          value={step.nameColumn}
          placeholder="Attribute"
          ariaLabel="Name column"
          className="w-full"
          onChange={(v) => onPatch({ nameColumn: uniqueColumnName(v, existing) })}
        />
      </Row>
      <Row label="Value column">
        <DraftInput
          value={step.valueColumn}
          placeholder="Value"
          ariaLabel="Value column"
          className="w-full"
          onChange={(v) => onPatch({ valueColumn: uniqueColumnName(v, existing) })}
        />
      </Row>
    </div>
  );
}

function DateExtractEditor({
  step,
  columns,
  onPatch,
}: {
  step: DateExtractStep;
  columns: DataColumn[];
  onPatch: (patch: Partial<DateExtractStep>) => void;
}) {
  return (
    <div className="space-y-2">
      <Row label="Column">
        <ChoiceSelect
          value={step.column}
          ariaLabel="Date column"
          options={columnOptionsFor(columns, step.column)}
          onChange={(v) => onPatch({ column: v })}
        />
      </Row>
      <Row label="Part">
        <ChoiceSelect
          value={step.part}
          ariaLabel="Date part"
          options={DATE_PARTS}
          onChange={(v) => onPatch({ part: v as DatePart })}
        />
      </Row>
    </div>
  );
}

/** The dispatcher: renders the editor matching the step's operation. */
function StepEditor({
  step,
  columns,
  rows,
  patch,
}: {
  step: TransformStep;
  columns: DataColumn[];
  rows: CellValue[][];
  patch: (updater: (step: TransformStep) => TransformStep) => void;
}) {
  switch (step.op) {
    case "rename":
      return (
        <RenameEditor
          step={step}
          columns={columns}
          onPatch={(p) => patch((s) => (s.op === "rename" ? { ...s, ...p } : s))}
        />
      );
    case "retype":
      return (
        <RetypeEditor
          step={step}
          columns={columns}
          onPatch={(p) => patch((s) => (s.op === "retype" ? { ...s, ...p } : s))}
        />
      );
    case "filter":
      return (
        <FilterEditor
          step={step}
          columns={columns}
          onPatch={(p) => patch((s) => (s.op === "filter" ? { ...s, ...p } : s))}
        />
      );
    case "dedupe":
      return (
        <DedupeEditor
          step={step}
          columns={columns}
          onPatch={(p) => patch((s) => (s.op === "dedupe" ? { ...s, ...p } : s))}
        />
      );
    case "fill-missing":
      return (
        <FillMissingEditor
          step={step}
          columns={columns}
          onPatch={(p) => patch((s) => (s.op === "fill-missing" ? { ...s, ...p } : s))}
        />
      );
    case "calc-column":
      return (
        <CalcColumnEditor
          step={step}
          columns={columns}
          onPatch={(p) => patch((s) => (s.op === "calc-column" ? { ...s, ...p } : s))}
        />
      );
    case "split":
      return (
        <SplitEditor
          step={step}
          columns={columns}
          onPatch={(p) => patch((s) => (s.op === "split" ? { ...s, ...p } : s))}
        />
      );
    case "merge":
      return (
        <MergeEditor
          step={step}
          columns={columns}
          onPatch={(p) => patch((s) => (s.op === "merge" ? { ...s, ...p } : s))}
        />
      );
    case "group-categories":
      return (
        <GroupCategoriesEditor
          step={step}
          columns={columns}
          rows={rows}
          onPatch={(p) => patch((s) => (s.op === "group-categories" ? { ...s, ...p } : s))}
        />
      );
    case "pivot":
      return (
        <PivotEditor
          step={step}
          columns={columns}
          onPatch={(p) => patch((s) => (s.op === "pivot" ? { ...s, ...p } : s))}
        />
      );
    case "unpivot":
      return (
        <UnpivotEditor
          step={step}
          columns={columns}
          onPatch={(p) => patch((s) => (s.op === "unpivot" ? { ...s, ...p } : s))}
        />
      );
    case "date-extract":
      return (
        <DateExtractEditor
          step={step}
          columns={columns}
          onPatch={(p) => patch((s) => (s.op === "date-extract" ? { ...s, ...p } : s))}
        />
      );
  }
}

/* ------------------------------------------------------------------ *
 * Step card & add-step grid
 * ------------------------------------------------------------------ */

function StepCard({
  step,
  index,
  total,
  columns,
  rows,
  report,
  patch,
  onMove,
  onRemove,
}: {
  step: TransformStep;
  index: number;
  total: number;
  columns: DataColumn[];
  rows: CellValue[][];
  report: TransformReport;
  patch: (updater: (step: TransformStep) => TransformStep) => void;
  onMove: (index: number, direction: -1 | 1) => void;
  onRemove: (id: string) => void;
}) {
  const Icon = OP_ICONS[step.op];
  return (
    <article className="rounded-md border border-border/70 bg-card/50 px-3 py-2.5">
      <header className="flex items-center gap-2">
        <span className="text-[10px] tabular text-muted-foreground">
          {String(index + 1).padStart(2, "0")}
        </span>
        <Icon className="size-3 shrink-0 text-gold-strong/90" aria-hidden />
        <span className="shrink-0 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          {OP_LABELS[step.op]}
        </span>
        <span className="min-w-0 flex-1 truncate text-[11.5px] text-foreground/85">
          {stepSummary(step)}
        </span>
        <span className="flex shrink-0 items-center gap-0.5">
          <TinyIconButton
            label="Move step up"
            onClick={() => onMove(index, -1)}
            className={cn(index === 0 && "pointer-events-none opacity-40")}
          >
            <ChevronUp className="size-3.5" />
          </TinyIconButton>
          <TinyIconButton
            label="Move step down"
            onClick={() => onMove(index, 1)}
            className={cn(index === total - 1 && "pointer-events-none opacity-40")}
          >
            <ChevronDown className="size-3.5" />
          </TinyIconButton>
          <TinyIconButton label="Remove step" onClick={() => onRemove(step.id)}>
            <Trash2 className="size-3.5" />
          </TinyIconButton>
        </span>
      </header>

      <div className="mt-2.5">
        <StepEditor step={step} columns={columns} rows={rows} patch={patch} />
      </div>

      <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
        {report.note} — rows {report.rowCount.toLocaleString()} · columns{" "}
        {report.columnCount}
      </p>
    </article>
  );
}

function AddStepGrid({ onAdd }: { onAdd: (op: OpKind) => void }) {
  return (
    <div
      className="grid grid-cols-3 gap-1.5 sm:grid-cols-6"
      role="group"
      aria-label="Add a preparation step"
    >
      {OP_ORDER.map((op) => {
        const Icon = OP_ICONS[op];
        return (
          <button
            key={op}
            type="button"
            onClick={() => onAdd(op)}
            className="flex min-w-0 flex-col items-center gap-1 rounded-md border border-border bg-card/60 px-1 py-2 text-[10.5px] leading-tight text-muted-foreground transition-colors duration-200 ease-luxe hover:border-gold/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gold/60"
          >
            <Icon className="size-3.5 shrink-0" aria-hidden />
            <span className="text-center">{OP_LABELS[op]}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * The studio
 * ------------------------------------------------------------------ */

export function TransformStudio({
  open,
  onOpenChange,
  datasetId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  datasetId: string | null;
}) {
  const datasets = useEditorStore((s) => s.datasets);
  const saveTransforms = useEditorStore((s) => s.saveTransforms);

  const [steps, setSteps] = useState<TransformStep[]>([]);
  const [applying, setApplying] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const dataset = datasets.find((d) => d.id === datasetId) ?? null;

  /* The draft — re-seeded from the persisted pipeline whenever the sheet
     opens or retargets a dataset, adjusted during render (the React-docs
     pattern — the same one DraftInput uses to follow external values) so
     no effect is needed. Every edit stays local until apply. */
  const [seed, setSeed] = useState<{ open: boolean; datasetId: string | null }>({
    open: false,
    datasetId: null,
  });
  if (seed.open !== open || (open && seed.datasetId !== datasetId)) {
    setSeed({ open, datasetId });
    if (open) {
      const record = datasets.find((d) => d.id === datasetId);
      setSteps(record ? (record.transforms ?? []).map((step) => ({ ...step })) : []);
    }
  }

  const persisted = dataset?.transforms ?? [];
  const dirty = JSON.stringify(steps) !== JSON.stringify(persisted);

  /* The live preview. The RAW record is the only input and the draft is
     the only pipeline folded over it — the per-step input states (which
     feed each card's column pickers) and reports are collected on the
     way through, so every card reads exactly what the engine sees. */
  const pipeline = useMemo(() => {
    const states: PrepState[] = [];
    const reports: TransformReport[] = [];
    let columns: DataColumn[] = dataset?.columns ?? [];
    let rows: CellValue[][] = dataset?.rows ?? [];
    for (const step of steps) {
      states.push({ columns, rows });
      const run = applyTransforms(columns, rows, [step]);
      reports.push(
        run.reports[0] ?? {
          note: "Step applied.",
          rowCount: run.state.rows.length,
          columnCount: run.state.columns.length,
        },
      );
      columns = run.state.columns;
      rows = run.state.rows;
    }
    return { states, reports, output: { columns, rows } };
  }, [dataset, steps]);

  if (!dataset) return null;

  const rowDelta = pipeline.output.rows.length - dataset.rows.length;
  const columnDelta = pipeline.output.columns.length - dataset.columns.length;

  const addStep = (op: OpKind) => {
    setSteps((prev) => [
      ...prev,
      makeStep(op, pipeline.output.columns, pipeline.output.rows),
    ]);
  };

  const moveStep = (index: number, direction: -1 | 1) => {
    setSteps((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const moving = prev[index];
      const other = prev[target];
      if (!moving || !other) return prev;
      const next = prev.slice();
      next[index] = other;
      next[target] = moving;
      return next;
    });
  };

  const removeStep = (id: string) => {
    setSteps((prev) => prev.filter((s) => s.id !== id));
  };

  const patchStep = (id: string, updater: (step: TransformStep) => TransformStep) => {
    setSteps((prev) => prev.map((s) => (s.id === id ? updater(s) : s)));
  };

  const handleApply = async () => {
    if (!dirty || applying) return;
    setApplying(true);
    const saved = await saveTransforms(dataset.id, steps);
    setApplying(false);
    if (!saved) return; // the store already explains itself with a toast
    toast.success("Preparation applied", {
      description: `${steps.length} steps · the board now reads the prepared data.`,
    });
    onOpenChange(false);
  };

  const applyLabel =
    steps.length === 0 ? "Apply" : `Apply ${pluralize(steps.length, "step")}`;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-[min(560px,92vw)] gap-0 overflow-y-auto border-border p-0 sm:max-w-2xl"
      >
        <SheetHeader className="border-b border-border px-4 py-3.5 pr-10">
          <p className="eyebrow">Prepare</p>
          <SheetTitle className="font-display text-lg font-semibold leading-none">
            The preparation room
          </SheetTitle>
          <SheetDescription className="text-[11px] leading-relaxed">
            Twelve deterministic steps, folded over the raw rows. The imported
            file is never overwritten.
          </SheetDescription>
        </SheetHeader>

        {/* Input → output */}
        <section aria-label="Pipeline shape" className="border-b border-border px-4 py-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-[10.5px] text-muted-foreground">
                Input · {dataset.name}
              </p>
              <p className="mt-0.5 text-[11.5px] tabular text-foreground/90">
                {pluralize(dataset.rows.length, "row")} ·{" "}
                {pluralize(dataset.columns.length, "column")}
              </p>
            </div>
            <ArrowRight
              className="mt-3 size-3.5 shrink-0 text-gold-strong"
              aria-hidden
            />
            <div className="min-w-0 text-right">
              <p className="text-[10.5px] text-muted-foreground">Output · prepared</p>
              <p className="mt-0.5 text-[11.5px] tabular text-foreground/90">
                {pluralize(pipeline.output.rows.length, "row")} ·{" "}
                {pluralize(pipeline.output.columns.length, "column")}
              </p>
            </div>
          </div>
          <p className="mt-2 text-[10.5px] text-muted-foreground">
            {deltaText(rowDelta, columnDelta)}
          </p>
        </section>

        {steps.length === 0 ? (
          /* The quiet first page — one click from empty to first step. */
          <section className="px-4 py-8">
            <div className="rounded-md border border-border/70 bg-card/50 px-4 py-10 text-center">
              <p className="eyebrow">Twelve steps</p>
              <p className="mx-auto mt-2.5 max-w-sm text-[11.5px] leading-relaxed text-muted-foreground">
                Rename, retype, filter rows, remove duplicates, handle missing
                values, calculate columns, split, merge, group, pivot, unpivot,
                extract dates — the raw file stays untouched.
              </p>
            </div>
            <div className="mt-3">
              <AddStepGrid onAdd={addStep} />
            </div>
          </section>
        ) : (
          <>
            <section className="px-4 pb-1.5 pt-3.5">
              <p className="eyebrow">Steps · {steps.length}</p>
            </section>
            <ol className="list-none space-y-2 px-4" aria-label="Preparation steps">
              {steps.map((step, index) => {
                const before =
                  pipeline.states[index] ?? {
                    columns: dataset.columns,
                    rows: dataset.rows,
                  };
                const report =
                  pipeline.reports[index] ?? {
                    note: "Step queued.",
                    rowCount: before.rows.length,
                    columnCount: before.columns.length,
                  };
                return (
                  <li key={step.id}>
                    <StepCard
                      step={step}
                      index={index}
                      total={steps.length}
                      columns={before.columns}
                      rows={before.rows}
                      report={report}
                      patch={(updater) => patchStep(step.id, updater)}
                      onMove={moveStep}
                      onRemove={removeStep}
                    />
                  </li>
                );
              })}
            </ol>

            <section className="mt-4 border-t border-border px-4 pb-1.5 pt-3.5">
              <p className="eyebrow">Add a step</p>
            </section>
            <div className="px-4 pb-2">
              <AddStepGrid onAdd={addStep} />
            </div>

            <section className="border-t border-border px-4 pb-8 pt-3.5">
              <p className="eyebrow">Preview</p>
              <div className="mt-2">
                <DataTable
                  columns={pipeline.output.columns}
                  rows={pipeline.output.rows}
                  maxRows={8}
                  showTypes
                  className="rounded-md border border-border bg-card"
                />
                <p className="px-2.5 pt-2 text-[10.5px] text-muted-foreground">
                  First 8 rows of the prepared result
                </p>
              </div>
            </section>
          </>
        )}

        {/* The writing desk — nothing is written until applied. */}
        <footer
          className="sticky bottom-0 mt-auto flex flex-col gap-2 border-t border-border bg-sidebar/95 px-4 py-3 backdrop-blur sm:flex-row sm:items-center sm:justify-between"
          aria-label="Apply the preparation"
        >
          <p className="text-center text-[10.5px] text-muted-foreground sm:text-left">
            Nothing is written until applied.
          </p>
          <div className="flex items-center justify-center gap-2 sm:justify-end">
            <Button
              variant="ghost"
              size="sm"
              disabled={steps.length === 0}
              onClick={() => setConfirmClear(true)}
            >
              Clear all steps
            </Button>
            <Button size="sm" disabled={!dirty || applying} onClick={() => void handleApply()}>
              {applying ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden />
              ) : null}
              {applyLabel}
            </Button>
          </div>
        </footer>

        <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
          <AlertDialogContent className="max-w-sm">
            <AlertDialogHeader>
              <AlertDialogTitle className="font-display text-lg font-semibold">
                Clear all steps?
              </AlertDialogTitle>
              <AlertDialogDescription className="text-[11.5px] leading-relaxed">
                The draft pipeline is emptied and the studio returns to the raw
                rows. Nothing is written until applied — the saved preparation
                stays exactly as it is.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep the steps</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  setSteps([]);
                  setConfirmClear(false);
                }}
              >
                Clear the draft
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SheetContent>
    </Sheet>
  );
}
