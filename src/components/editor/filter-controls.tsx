"use client";

import { useMemo, useState } from "react";
import { Check, ChevronDown, Search as SearchIcon, X } from "lucide-react";

import { frameCss } from "./frame";
import { filterKey } from "@/engines/viz/filters";
import type { CanvasNode, FilterBinding } from "@/engines/editor/types";
import type { FilterNodeSpec } from "@/engines/viz/types";
import type { PaperPalette } from "@/components/workspace/paper";
import { Slider } from "@/components/ui/slider";
import { useDesignStore } from "@/stores/use-design-store";

/**
 * ATELIER — THE FILTER CONTROLS
 *
 * Phase 7's six presentations of one idea: a live filter over a field,
 * every one reading and writing the same per-field truth (controls on
 * different pages over the same field stay in agreement for free).
 * Pills and the dropdown choose one value; the multi-select and the
 * searchable picker choose many; the date range rides a from/to window;
 * the numeric range rides a two-thumb slider. All of them apply the
 * moment they change — synchronous, on-device, instant.
 *
 * Every interactive surface carries `data-no-drag` so the canvas never
 * mistakes a choice for a move.
 */

/* ------------------------------------------------------------------ *
 * Shared dressing
 * ------------------------------------------------------------------ */

function pillStyle(active: boolean, paper: PaperPalette): React.CSSProperties {
  return active
    ? {
        backgroundColor: paper.ink,
        borderColor: paper.ink,
        color: paper.dark ? "#171a17" : "#FFFEFA",
      }
    : { borderColor: paper.cardBorder, color: paper.sub, backgroundColor: "transparent" };
}

function controlSurface(paper: PaperPalette): React.CSSProperties {
  return {
    backgroundColor: paper.dark ? "#1c1f1b" : "#fffdf7",
    borderColor: paper.cardBorder,
    color: paper.ink,
  };
}

/* ------------------------------------------------------------------ *
 * The control card
 * ------------------------------------------------------------------ */

export interface FilterControlView {
  /** distinct values, cascaded by the board's other filters */
  values: string[];
  /** numeric min/max when the field is numeric */
  bounds: { min: number; max: number } | null;
  /** ISO date endpoints when the field is a date */
  dateBounds: { min: string; max: string } | null;
}

export function FilterCard({
  node,
  paper,
  view,
}: {
  node: CanvasNode;
  paper: PaperPalette;
  view: FilterControlView | null;
}) {
  const spec = node.spec as FilterNodeSpec;
  const binding = node.binding as FilterBinding | null;
  const filterState = useDesignStore((s) => s.filterState);
  const setFilterValues = useDesignStore((s) => s.setFilterValues);
  const toggleFilterValue = useDesignStore((s) => s.toggleFilterValue);
  const setFilterRange = useDesignStore((s) => s.setFilterRange);
  const setFilterDateRange = useDesignStore((s) => s.setFilterDateRange);
  const clearFilter = useDesignStore((s) => s.clearFilter);

  const live = binding ? filterState[filterKey(binding.datasetId, binding.field)] : undefined;
  const scope = binding?.scope ?? "all-pages";
  const padding = node.style?.padding ?? 12;

  if (!binding) {
    return (
      <article
        className="flex h-full w-full items-center"
        style={{ ...frameCss(node.style, paper), padding }}
      >
        <p className="text-[10.5px]" style={{ color: paper.sub }}>
          Bind a field in Properties to filter the board.
        </p>
      </article>
    );
  }

  const common = {
    binding,
    paper,
    live,
    scope,
    label: spec.label || binding.field,
  } as const;

  switch (spec.style) {
    case "select":
      return (
        <article
          className="flex h-full w-full items-center gap-3"
          style={{ ...frameCss(node.style, paper), padding }}
        >
          <FilterLabel {...common} />
          <SelectControl
            {...common}
            values={view?.values ?? []}
            onChange={(v) =>
              v === "__all__"
                ? clearFilter(binding.datasetId, binding.field)
                : setFilterValues(binding.datasetId, binding.field, [v], scope)
            }
          />
        </article>
      );
    case "multiselect":
      return (
        <article
          className="flex h-full w-full items-center gap-3"
          style={{ ...frameCss(node.style, paper), padding }}
        >
          <FilterLabel {...common} />
          <MultiSelectControl
            {...common}
            values={view?.values ?? []}
            onToggle={(v) => toggleFilterValue(binding.datasetId, binding.field, v, scope)}
            onClear={() => clearFilter(binding.datasetId, binding.field)}
          />
        </article>
      );
    case "search":
      return (
        <article
          className="flex h-full w-full items-center gap-3"
          style={{ ...frameCss(node.style, paper), padding }}
        >
          <FilterLabel {...common} />
          <SearchControl
            {...common}
            values={view?.values ?? []}
            onToggle={(v) => toggleFilterValue(binding.datasetId, binding.field, v, scope)}
            onClear={() => clearFilter(binding.datasetId, binding.field)}
          />
        </article>
      );
    case "daterange":
      return (
        <article
          className="flex h-full w-full flex-col justify-center gap-1.5"
          style={{ ...frameCss(node.style, paper), padding }}
        >
          <FilterLabel {...common} />
          <DateRangeControl
            {...common}
            bounds={view?.dateBounds ?? null}
            onChange={(from, to) => setFilterDateRange(binding.datasetId, binding.field, from, to, scope)}
            onClear={() => clearFilter(binding.datasetId, binding.field)}
          />
        </article>
      );
    case "range":
      return (
        <article
          className="flex h-full w-full flex-col justify-center gap-1.5"
          style={{ ...frameCss(node.style, paper), padding }}
        >
          <FilterLabel {...common} />
          <RangeControl
            {...common}
            bounds={view?.bounds ?? null}
            onChange={(min, max) => setFilterRange(binding.datasetId, binding.field, min, max, scope)}
            onClear={() => clearFilter(binding.datasetId, binding.field)}
          />
        </article>
      );
    default:
      // pills — the house filter
      return (
        <article
          className="flex h-full w-full flex-col justify-center gap-1.5"
          style={{ ...frameCss(node.style, paper), padding }}
        >
          <FilterLabel {...common} />
          <div
            data-no-drag
            className="flex min-h-0 flex-wrap items-center gap-1.5 overflow-y-auto"
            role="group"
            aria-label={`Filter by ${spec.label || binding.field}`}
          >
            <button
              type="button"
              onClick={() => clearFilter(binding.datasetId, binding.field)}
              className="rounded-full border px-2.5 py-[3px] text-[10px] transition-colors"
              style={pillStyle(!live, paper)}
            >
              All
            </button>
            {(view?.values ?? []).map((v) => {
              const active = live?.values?.includes(v) ?? false;
              return (
                <button
                  key={v}
                  type="button"
                  onClick={() => toggleFilterValue(binding.datasetId, binding.field, v, scope)}
                  title={v}
                  className="max-w-full truncate rounded-full border px-2.5 py-[3px] text-[10px] transition-colors"
                  style={pillStyle(active, paper)}
                >
                  {v}
                </button>
              );
            })}
          </div>
        </article>
      );
  }
}

/* ------------------------------------------------------------------ *
 * The label
 * ------------------------------------------------------------------ */

function FilterLabel({
  label,
  live,
  paper,
  binding,
}: {
  label: string;
  live?: { values?: string[]; min?: number; max?: number; from?: string; to?: string };
  paper: PaperPalette;
  binding: FilterBinding;
}) {
  const active =
    (live?.values?.length ?? 0) > 0 ||
    live?.min !== undefined ||
    live?.max !== undefined ||
    live?.from !== undefined ||
    live?.to !== undefined;
  return (
    <label
      className="flex shrink-0 items-center gap-1.5 text-[9px] font-medium uppercase tracking-[0.16em]"
      style={{ color: active ? paper.goldText : paper.sub }}
      title={`${binding.field}${binding.scope === "page" ? " · this page" : " · all pages"}`}
    >
      {label}
      {active ? (
        <span aria-hidden className="size-1 rounded-full" style={{ backgroundColor: paper.goldRule }} />
      ) : null}
    </label>
  );
}

/* ------------------------------------------------------------------ *
 * Dropdown — one value, chosen from a list
 * ------------------------------------------------------------------ */

function SelectControl({
  values,
  live,
  paper,
  onChange,
}: {
  values: string[];
  live?: { values?: string[] };
  paper: PaperPalette;
  label: string;
  binding: FilterBinding;
  scope: "page" | "all-pages";
  onChange: (value: string) => void;
}) {
  const chosen = live?.values?.[0];
  return (
    <div data-no-drag className="relative h-7 min-w-0 flex-1">
      <select
        aria-label="Filter value"
        value={chosen ?? "__all__"}
        onChange={(e) => onChange(e.target.value)}
        className="h-7 w-full cursor-pointer appearance-none rounded-md border pl-2 pr-6 text-[11px] outline-none"
        style={controlSurface(paper)}
      >
        <option value="__all__">All</option>
        {values.map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute right-1.5 top-1/2 size-3 -translate-y-1/2"
        style={{ color: paper.sub }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Multi-select — many values, checked in a popover
 * ------------------------------------------------------------------ */

function MultiSelectControl({
  values,
  live,
  paper,
  label,
  binding,
  onToggle,
  onClear,
}: {
  values: string[];
  live?: { values?: string[] };
  paper: PaperPalette;
  label: string;
  binding: FilterBinding;
  scope: "page" | "all-pages";
  onToggle: (value: string) => void;
  onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  const chosen = live?.values ?? [];
  return (
    <div data-no-drag className="relative h-7 min-w-0 flex-1">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Filter values (${chosen.length} chosen)`}
        onClick={() => setOpen((o) => !o)}
        className="flex h-7 w-full cursor-pointer items-center justify-between gap-1.5 rounded-md border px-2 text-[11px] outline-none"
        style={controlSurface(paper)}
      >
        <span className="truncate">
          {chosen.length === 0
            ? "All"
            : chosen.length === 1
              ? chosen[0]
              : `${chosen.length} of ${values.length} chosen`}
        </span>
        <ChevronDown aria-hidden className="size-3 shrink-0" style={{ color: paper.sub }} />
      </button>
      {open ? (
        <>
          <button
            type="button"
            aria-label="Close"
            className="fixed inset-0 z-30 cursor-default"
            onClick={() => setOpen(false)}
          />
          <div
            role="listbox"
            aria-label={`${label} values`}
            className="absolute right-0 top-8 z-40 max-h-72 w-56 overflow-y-auto rounded-md border p-1.5 shadow-card"
            style={{ backgroundColor: paper.dark ? "#1c1f1b" : "#fffdf7", borderColor: paper.cardBorder }}
          >
            <button
              type="button"
              onClick={() => {
                onClear();
                setOpen(false);
              }}
              className="flex w-full items-center justify-between rounded px-1.5 py-1.5 text-[11px] transition-colors hover:opacity-80"
              style={{ color: chosen.length === 0 ? paper.ink : paper.sub }}
            >
              All
              {chosen.length === 0 ? <Check className="size-3" /> : null}
            </button>
            {values.map((v) => {
              const active = chosen.includes(v);
              return (
                <button
                  key={v}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => onToggle(v)}
                  className="flex w-full items-center justify-between gap-2 rounded px-1.5 py-1.5 text-left text-[11px] transition-colors hover:opacity-80"
                  style={{ color: active ? paper.ink : paper.sub }}
                >
                  <span className="truncate" title={v}>
                    {v}
                  </span>
                  {active ? <Check className="size-3 shrink-0" style={{ color: paper.goldRule }} /> : null}
                </button>
              );
            })}
          </div>
        </>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Searchable — type to narrow, click to toggle values
 * ------------------------------------------------------------------ */

function SearchControl({
  values,
  live,
  paper,
  onToggle,
  onClear,
}: {
  values: string[];
  live?: { values?: string[] };
  paper: PaperPalette;
  label: string;
  binding: FilterBinding;
  scope: "page" | "all-pages";
  onToggle: (value: string) => void;
  onClear: () => void;
}) {
  const [query, setQuery] = useState("");
  const chosen = live?.values ?? [];
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return values.slice(0, 8);
    return values.filter((v) => v.toLowerCase().includes(q)).slice(0, 12);
  }, [query, values]);

  return (
    <div data-no-drag className="flex h-full min-w-0 flex-1 items-center gap-2">
      <div className="relative h-7 w-36 shrink-0">
        <SearchIcon
          aria-hidden
          className="pointer-events-none absolute left-1.5 top-1/2 size-3 -translate-y-1/2"
          style={{ color: paper.sub }}
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && matches.length > 0) {
              onToggle(matches[0]);
              setQuery("");
            }
            if (e.key === "Escape") setQuery("");
          }}
          placeholder="Search…"
          aria-label="Search filter values"
          className="h-7 w-full rounded-md border pl-6 pr-2 text-[11px] outline-none"
          style={controlSurface(paper)}
        />
      </div>
      <div className="flex min-h-0 flex-1 flex-wrap items-center gap-1.5 overflow-y-auto">
        {chosen.length > 0 ? (
          <button
            type="button"
            onClick={onClear}
            className="rounded-full border px-2 py-[3px] text-[10px] transition-colors"
            style={{ borderColor: paper.cardBorder, color: paper.sub }}
          >
            All
          </button>
        ) : null}
        {matches.map((v) => {
          const active = chosen.includes(v);
          return (
            <button
              key={v}
              type="button"
              onClick={() => onToggle(v)}
              title={v}
              className="max-w-full truncate rounded-full border px-2 py-[3px] text-[10px] transition-colors"
              style={pillStyle(active, paper)}
            >
              {v}
            </button>
          );
        })}
        {matches.length === 0 ? (
          <span className="px-1 text-[10px]" style={{ color: paper.sub }}>
            Nothing matches “{query.trim()}”.
          </span>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Date range — a from/to window over the field's own span
 * ------------------------------------------------------------------ */

function DateRangeControl({
  bounds,
  live,
  paper,
  onChange,
  onClear,
}: {
  bounds: { min: string; max: string } | null;
  live?: { from?: string; to?: string };
  paper: PaperPalette;
  label: string;
  binding: FilterBinding;
  scope: "page" | "all-pages";
  onChange: (from: string | null, to: string | null) => void;
  onClear: () => void;
}) {
  const from = live?.from ?? "";
  const to = live?.to ?? "";
  const active = Boolean(from || to);
  const input = (value: string, kind: "from" | "to") => (
    <input
      type="date"
      value={value}
      min={kind === "from" ? bounds?.min : undefined}
      max={kind === "to" ? bounds?.max : undefined}
      onChange={(e) => {
        const nextFrom = kind === "from" ? e.target.value || null : from || null;
        const nextTo = kind === "to" ? e.target.value || null : to || null;
        onChange(nextFrom, nextTo);
      }}
      aria-label={kind === "from" ? "From date" : "To date"}
      className="h-7 min-w-0 flex-1 rounded-md border px-1.5 text-[10.5px] outline-none"
      style={controlSurface(paper)}
    />
  );
  return (
    <div data-no-drag className="flex w-full items-center gap-1.5">
      {input(from, "from")}
      <span aria-hidden className="shrink-0 text-[10px]" style={{ color: paper.sub }}>
        →
      </span>
      {input(to, "to")}
      {active ? (
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear date filter"
          className="flex size-6 shrink-0 items-center justify-center rounded-md border transition-colors"
          style={controlSurface(paper)}
        >
          <X className="size-3" />
        </button>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Numeric range — a two-thumb slider over the field's span
 * ------------------------------------------------------------------ */

function RangeControl({
  bounds,
  live,
  paper,
  label,
  onChange,
  onClear,
}: {
  bounds: { min: number; max: number } | null;
  live?: { min?: number; max?: number };
  paper: PaperPalette;
  label: string;
  binding: FilterBinding;
  scope: "page" | "all-pages";
  onChange: (min: number | null, max: number | null) => void;
  onClear: () => void;
}) {
  const span = bounds ?? { min: 0, max: 0 };
  const flat = span.max <= span.min;
  const storeValue: [number, number] = [
    live?.min ?? span.min,
    live?.max ?? span.max,
  ];
  const [draft, setDraft] = useState<[number, number]>(storeValue);
  const [committed, setCommitted] = useState<[number, number]>(storeValue);

  // Follow the store (and refreshed bounds) when not mid-drag.
  if (committed[0] !== storeValue[0] || committed[1] !== storeValue[1]) {
    setCommitted(storeValue);
    setDraft(storeValue);
  }

  const active = live?.min !== undefined || live?.max !== undefined;
  const fmt = (v: number) => {
    const abs = Math.abs(v);
    if (abs >= 10_000) return v.toLocaleString("en", { notation: "compact", maximumFractionDigits: 1 });
    return String(Math.round(v * 100) / 100);
  };

  return (
    <div data-no-drag className="flex w-full items-center gap-2.5">
      <span className="w-10 shrink-0 text-right text-[10px] tabular" style={{ color: paper.ink }}>
        {fmt(draft[0])}
      </span>
      <Slider
        className="h-4 min-w-0 flex-1"
        min={span.min}
        max={span.max}
        step={flat ? 1 : Math.max((span.max - span.min) / 200, 0.01)}
        value={draft}
        aria-label={`${label} range`}
        onValueChange={(v) => setDraft([v[0] ?? span.min, v[1] ?? span.max])}
        onValueCommit={(v) => {
          const next: [number, number] = [v[0] ?? span.min, v[1] ?? span.max];
          setCommitted(next);
          setDraft(next);
          onChange(next[0], next[1]);
        }}
      />
      <span className="w-10 shrink-0 text-[10px] tabular" style={{ color: paper.ink }}>
        {fmt(draft[1])}
      </span>
      {active ? (
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear range filter"
          className="flex size-6 shrink-0 items-center justify-center rounded-md border transition-colors"
          style={controlSurface(paper)}
        >
          <X className="size-3" />
        </button>
      ) : null}
    </div>
  );
}
