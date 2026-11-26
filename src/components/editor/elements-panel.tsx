"use client";

import { useMemo, useState } from "react";
import { Search, Plus } from "lucide-react";

import { useDesignStore } from "@/stores/use-design-store";
import { cn } from "@/lib/utils";

/**
 * ATELIER — THE ELEMENTS LIBRARY
 *
 * The left-hand shelf: every element the studio can place — KPI cards,
 * nine kinds of chart, tables, insight cards, filter controls, text,
 * images, shapes and rules. Drag one onto the canvas (it lands wired to
 * the active dataset) or click to add it mid-page.
 */

interface LibraryItem {
  kind: string;
  variant?: string;
  label: string;
  keywords: string;
  group: "data" | "text" | "media";
  thumb: React.ReactNode;
}

/* ------------------------------------------------------------------ *
 * Miniature previews — small engravings of the real thing
 * ------------------------------------------------------------------ */

const ink = "currentColor";
const gold = "var(--gold, #a4863c)";
const forest = "var(--primary, #2e5b43)";

function Bars() {
  return (
    <svg viewBox="0 0 48 32" className="h-full w-full text-primary" aria-hidden>
      <rect x="6" y="12" width="6" height="16" rx="1" fill={forest} />
      <rect x="16" y="6" width="6" height="22" rx="1" fill={forest} />
      <rect x="26" y="16" width="6" height="12" rx="1" fill={forest} opacity="0.75" />
      <rect x="36" y="10" width="6" height="18" rx="1" fill={gold} />
    </svg>
  );
}

function LineThumb({ filled }: { filled?: boolean }) {
  const path = "M2 24 L10 18 L18 20 L26 12 L34 14 L46 6";
  return (
    <svg viewBox="0 0 48 32" className="h-full w-full text-primary" aria-hidden>
      <path
        d={path}
        fill="none"
        stroke={forest}
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {filled ? <path d={`${path} L46 30 L2 30 Z`} fill={forest} opacity="0.14" /> : null}
    </svg>
  );
}

function PieThumb({ donut }: { donut?: boolean }) {
  return (
    <svg viewBox="0 0 48 32" className="h-full w-full text-primary" aria-hidden>
      {donut ? (
        <>
          <circle cx="24" cy="16" r="12" fill={forest} />
          <circle cx="24" cy="16" r="7" fill="var(--background, #f6f4ee)" />
        </>
      ) : (
        <>
          <path d="M24 16 L24 4 A12 12 0 0 1 35 21 Z" fill={forest} />
          <path d="M24 16 L35 21 A12 12 0 1 1 15 24 Z" fill={gold} />
        </>
      )}
    </svg>
  );
}

function ScatterThumb() {
  return (
    <svg viewBox="0 0 48 32" className="h-full w-full text-primary" aria-hidden>
      {[
        [8, 24],
        [14, 18],
        [20, 20],
        [24, 12],
        [30, 10],
        [34, 6],
        [38, 14],
        [12, 10],
      ].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="2" fill={forest} opacity={i % 3 === 0 ? 0.9 : 0.55} />
      ))}
    </svg>
  );
}

function HeatThumb() {
  const cells = [
    [0.2, 0.55, 0.9],
    [0.5, 0.85, 0.6],
    [0.75, 0.4, 0.3],
  ];
  return (
    <svg viewBox="0 0 48 32" className="h-full w-full text-primary" aria-hidden>
      {cells.map((row, r) =>
        row.map((v, c) => (
          <rect
            key={`${r}-${c}`}
            x={6 + c * 13}
            y={3 + r * 9}
            width="11"
            height="7"
            rx="1"
            fill={forest}
            opacity={v}
          />
        )),
      )}
    </svg>
  );
}

function TreeThumb() {
  return (
    <svg viewBox="0 0 48 32" className="h-full w-full text-primary" aria-hidden>
      <rect x="2" y="2" width="26" height="28" rx="2" fill={forest} opacity="0.9" />
      <rect x="30" y="2" width="16" height="12" rx="2" fill={gold} opacity="0.85" />
      <rect x="30" y="16" width="16" height="14" rx="2" fill={forest} opacity="0.55" />
    </svg>
  );
}

function KpiThumb() {
  return (
    <div className="flex h-full w-full flex-col justify-center gap-1 rounded-[3px] border border-border bg-card p-1.5">
      <span className="text-[4.5px] font-medium uppercase tracking-[0.14em] text-muted-foreground">total sales</span>
      <span className="font-display text-[11px] font-semibold leading-none text-foreground tabular">$1.2M</span>
      <span className="flex items-center gap-1 text-[4.5px] text-muted-foreground">
        <svg width="12" height="4" viewBox="0 0 12 4" aria-hidden>
          <path d="M1 3 L4 2 L7 2.5 L11 1" fill="none" stroke={gold} strokeWidth="0.9" />
        </svg>
        +12% vs prior month
      </span>
    </div>
  );
}

function TableThumb() {
  return (
    <div className="flex h-full w-full flex-col justify-center gap-[3px] rounded-[3px] border border-border bg-card p-2">
      {[0, 1, 2].map((r) => (
        <div key={r} className="flex items-center gap-1">
          <span className="h-[3px] w-6 rounded-sm" style={{ backgroundColor: ink, opacity: 0.55 }} />
          <span className="ml-auto h-[3px] w-4 rounded-sm" style={{ backgroundColor: gold, opacity: 0.8 }} />
        </div>
      ))}
    </div>
  );
}

function InsightThumb() {
  return (
    <div className="flex h-full w-full flex-col justify-center gap-[3px] rounded-[3px] border border-border border-l-2 bg-card p-2" style={{ borderLeftColor: gold }}>
      {[0, 1].map((r) => (
        <div key={r} className="flex items-center gap-1">
          <span className="size-[3px] rotate-45" style={{ backgroundColor: gold }} />
          <span className="h-[3px] flex-1 rounded-sm" style={{ backgroundColor: ink, opacity: 0.4 }} />
        </div>
      ))}
    </div>
  );
}

function FilterThumb() {
  return (
    <div className="flex h-full w-full items-center gap-1 rounded-[3px] border border-border bg-card p-1.5">
      <span className="rounded-full border border-border px-1.5 py-[1px] text-[4.5px] text-foreground">All</span>
      <span className="rounded-full px-1.5 py-[1px] text-[4.5px] text-primary-foreground" style={{ backgroundColor: forest }}>East</span>
      <span className="rounded-full border border-border px-1.5 py-[1px] text-[4.5px] text-muted-foreground">West</span>
    </div>
  );
}

function SelectThumb() {
  return (
    <div className="flex h-full w-full items-center gap-1 rounded-[3px] border border-border bg-card p-1.5">
      <span className="text-[4.5px] uppercase tracking-[0.1em] text-muted-foreground">Region</span>
      <span className="ml-auto flex items-center gap-0.5 rounded border border-border px-1.5 py-[2px] text-[4.5px] text-foreground">
        North
        <svg width="5" height="4" viewBox="0 0 8 6" aria-hidden className="text-muted-foreground">
          <path d="M1 1 L4 5 L7 1" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      </span>
    </div>
  );
}

function MultiSelectThumb() {
  return (
    <div className="flex h-full w-full items-center gap-1.5 rounded-[3px] border border-border bg-card p-2">
      {[
        { label: "East", on: true },
        { label: "West", on: false },
        { label: "North", on: true },
      ].map((row) => (
        <span key={row.label} className="flex items-center gap-1 text-[4.5px] text-foreground">
          <span
            className="flex size-[7px] items-center justify-center rounded-[2px] border"
            style={{
              borderColor: row.on ? forest : "var(--border)",
              backgroundColor: row.on ? forest : "transparent",
            }}
          >
            {row.on ? (
              <svg width="5" height="5" viewBox="0 0 8 8" aria-hidden>
                <path d="M1.5 4.5 L3 6 L6.5 2" fill="none" stroke="#FFFEFA" strokeWidth="1.4" />
              </svg>
            ) : null}
          </span>
          {row.label}
        </span>
      ))}
    </div>
  );
}

function SearchFilterThumb() {
  return (
    <div className="flex h-full w-full items-center gap-1 rounded-[3px] border border-border bg-card p-1.5">
      <span className="flex items-center gap-0.5 rounded border border-border px-1 py-[2px] text-[4.5px] text-muted-foreground">
        <svg width="6" height="6" viewBox="0 0 10 10" aria-hidden>
          <circle cx="4" cy="4" r="2.6" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <path d="M6 6 L9 9" stroke="currentColor" strokeWidth="1.3" />
        </svg>
        nor…
      </span>
      <span className="rounded-full px-1.5 py-[1px] text-[4.5px] text-primary-foreground" style={{ backgroundColor: forest }}>North</span>
    </div>
  );
}

function DateRangeThumb() {
  return (
    <div className="flex h-full w-full items-center justify-center gap-1 rounded-[3px] border border-border bg-card p-1.5">
      {[
        { label: "Mar 1", filled: true },
        { label: "Jun 30", filled: false },
      ].map((end, i) => (
        <span key={end.label} className="flex items-center gap-1">
          {i > 0 ? <span className="text-[4.5px] text-muted-foreground">→</span> : null}
          <span
            className="rounded border px-1.5 py-[2px] text-[4.5px]"
            style={{
              borderColor: end.filled ? gold : "var(--border)",
              color: end.filled ? gold : "var(--muted-foreground)",
            }}
          >
            {end.label}
          </span>
        </span>
      ))}
    </div>
  );
}

function RangeThumb() {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-1 rounded-[3px] border border-border bg-card p-2">
      <span className="flex items-center gap-1 text-[4.5px] text-muted-foreground">
        <span>1k</span>
        <span className="relative mx-1 h-[3px] w-10 rounded-full" style={{ backgroundColor: "var(--border)" }}>
          <span className="absolute inset-y-0 left-[20%] right-[45%] rounded-full" style={{ backgroundColor: gold }} />
          <span className="absolute left-[20%] top-1/2 size-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-card" style={{ borderColor: gold }} />
          <span className="absolute left-[55%] top-1/2 size-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-card" style={{ borderColor: gold }} />
        </span>
        <span>5k</span>
      </span>
    </div>
  );
}

function TextThumb({ big, muted }: { big?: boolean; muted?: boolean }) {
  return (
    <div className="flex h-full w-full flex-col justify-center gap-1 px-1">
      {big ? (
        <span className="font-display text-[13px] font-semibold leading-none text-foreground">Aa</span>
      ) : (
        <>
          <span className="h-[4px] w-full rounded-sm" style={{ backgroundColor: ink, opacity: muted ? 0.3 : 0.55 }} />
          <span className="h-[4px] w-2/3 rounded-sm" style={{ backgroundColor: ink, opacity: muted ? 0.3 : 0.4 }} />
        </>
      )}
    </div>
  );
}

function ImageThumb() {
  return (
    <div className="flex h-full w-full items-center justify-center rounded-[3px] border border-dashed border-border bg-muted/40">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-muted-foreground" aria-hidden>
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <circle cx="8.5" cy="8.5" r="1.5" />
        <path d="m21 15-5-5L5 21" />
      </svg>
    </div>
  );
}

function ShapeThumb({ shape }: { shape: "rect" | "ellipse" | "line" }) {
  if (shape === "ellipse") {
    return <div className="m-auto size-[60%] rounded-full border border-primary/60 bg-primary/15" />;
  }
  if (shape === "line") {
    return <div className="my-auto h-[2px] w-full" style={{ background: `linear-gradient(90deg, ${gold}, transparent)` }} />;
  }
  return <div className="size-[86%] rounded-[4px] border border-primary/60 bg-primary/15" />;
}

function DividerThumb() {
  return <div className="my-auto h-px w-full" style={{ background: `linear-gradient(90deg, ${gold}, transparent)` }} />;
}

/* ------------------------------------------------------------------ *
 * The catalogue
 * ------------------------------------------------------------------ */

const LIBRARY: LibraryItem[] = [
  { kind: "metric", label: "KPI card", keywords: "kpi metric number headline total sum average figure", group: "data", thumb: <KpiThumb /> },
  { kind: "chart", variant: "bar", label: "Bar chart", keywords: "bar column comparison category", group: "data", thumb: <Bars /> },
  { kind: "chart", variant: "line", label: "Line chart", keywords: "line trend time series", group: "data", thumb: <LineThumb /> },
  { kind: "chart", variant: "area", label: "Area chart", keywords: "area filled trend cumulative", group: "data", thumb: <LineThumb filled /> },
  { kind: "chart", variant: "pie", label: "Pie chart", keywords: "pie share composition proportion", group: "data", thumb: <PieThumb /> },
  { kind: "chart", variant: "donut", label: "Donut chart", keywords: "donut ring share composition", group: "data", thumb: <PieThumb donut /> },
  { kind: "chart", variant: "scatter", label: "Scatter plot", keywords: "scatter correlation relationship xy points", group: "data", thumb: <ScatterThumb /> },
  { kind: "chart", variant: "heatmap", label: "Heatmap", keywords: "heatmap density matrix intensity", group: "data", thumb: <HeatThumb /> },
  { kind: "chart", variant: "treemap", label: "Treemap", keywords: "treemap hierarchy share nested rectangles", group: "data", thumb: <TreeThumb /> },
  { kind: "table", label: "Data table", keywords: "table rows ranking ledger list", group: "data", thumb: <TableThumb /> },
  { kind: "insight", label: "Insight card", keywords: "insight note finding observation summary", group: "data", thumb: <InsightThumb /> },
  { kind: "filter", variant: "pills", label: "Filter pills", keywords: "filter pills slicer single value control", group: "data", thumb: <FilterThumb /> },
  { kind: "filter", variant: "select", label: "Dropdown filter", keywords: "filter dropdown select picker single value control", group: "data", thumb: <SelectThumb /> },
  { kind: "filter", variant: "multiselect", label: "Multi-select filter", keywords: "filter multi multiple values checkbox control", group: "data", thumb: <MultiSelectThumb /> },
  { kind: "filter", variant: "search", label: "Searchable filter", keywords: "filter search typeahead lookup picker control", group: "data", thumb: <SearchFilterThumb /> },
  { kind: "filter", variant: "daterange", label: "Date-range filter", keywords: "filter date range from to period window calendar control", group: "data", thumb: <DateRangeThumb /> },
  { kind: "filter", variant: "range", label: "Range filter", keywords: "filter range slider numeric min max window control", group: "data", thumb: <RangeThumb /> },
  { kind: "title", label: "Title", keywords: "title heading headline h1", group: "text", thumb: <TextThumb big /> },
  { kind: "subtitle", label: "Subtitle", keywords: "subtitle subheading description caption", group: "text", thumb: <TextThumb muted /> },
  { kind: "text", label: "Text block", keywords: "text paragraph note words copy", group: "text", thumb: <TextThumb /> },
  { kind: "image", label: "Image", keywords: "image picture photo logo media", group: "media", thumb: <ImageThumb /> },
  { kind: "shape", variant: "rect", label: "Rectangle", keywords: "rectangle square box shape", group: "media", thumb: <ShapeThumb shape="rect" /> },
  { kind: "shape", variant: "ellipse", label: "Ellipse", keywords: "ellipse circle oval shape", group: "media", thumb: <ShapeThumb shape="ellipse" /> },
  { kind: "shape", variant: "line", label: "Line", keywords: "line rule stroke shape", group: "media", thumb: <ShapeThumb shape="line" /> },
  { kind: "divider", label: "Divider", keywords: "divider rule separator hairline", group: "media", thumb: <DividerThumb /> },
];

const GROUP_LABELS: Record<LibraryItem["group"], string> = {
  data: "Data & charts",
  text: "Text",
  media: "Media & shapes",
};

/* ------------------------------------------------------------------ *
 * The panel
 * ------------------------------------------------------------------ */

export function ElementsPanel() {
  const [query, setQuery] = useState("");
  const addElementAt = useDesignStore((s) => s.addElementAt);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return LIBRARY;
    return LIBRARY.filter(
      (item) =>
        item.label.toLowerCase().includes(q) || item.keywords.includes(q),
    );
  }, [query]);

  const groups: LibraryItem["group"][] = ["data", "text", "media"];

  const add = (item: LibraryItem) => {
    addElementAt(item.kind as never, item.variant);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-border px-3.5 pb-3 pt-4">
        <p className="eyebrow">Elements</p>
        <h3 className="mt-1.5 font-display text-[15px] font-semibold leading-none">
          The library
        </h3>
        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
          Drag onto the canvas — data elements arrive wired to your dataset.
        </p>
        <div className="relative mt-3">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search elements…"
            aria-label="Search elements"
            className="h-8 w-full rounded-md border border-border bg-background pl-8 pr-3 text-[12px] outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-gold/60"
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {filtered.length === 0 ? (
          <p className="px-1 py-8 text-center text-[11.5px] leading-relaxed text-muted-foreground">
            Nothing in the library answers to “{query}”.
          </p>
        ) : (
          groups.map((group) => {
            const items = filtered.filter((i) => i.group === group);
            if (items.length === 0) return null;
            return (
              <section key={group} className="mb-4 last:mb-0">
                <p className="mb-2 px-0.5 text-[9.5px] font-semibold uppercase tracking-[0.18em] text-muted-foreground/80">
                  {GROUP_LABELS[group]}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {items.map((item) => (
                    <button
                      key={`${item.kind}-${item.variant ?? ""}`}
                      type="button"
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData(
                          "application/x-atelier-element",
                          JSON.stringify({ kind: item.kind, variant: item.variant }),
                        );
                        e.dataTransfer.effectAllowed = "copy";
                      }}
                      onClick={() => add(item)}
                      className="group flex cursor-grab flex-col gap-1.5 rounded-md border border-border bg-card p-1.5 text-left transition-all duration-200 ease-luxe hover:border-gold/50 hover:shadow-card active:cursor-grabbing"
                      title={`${item.label} — drag onto the canvas, or click to place mid-page`}
                    >
                      <span className="flex h-[54px] w-full items-center justify-center overflow-hidden rounded-[3px] bg-muted/30 p-1">
                        {item.thumb}
                      </span>
                      <span className="flex items-center justify-between gap-1 px-0.5 pb-0.5">
                        <span className="truncate text-[10.5px] font-medium leading-none text-foreground/90">
                          {item.label}
                        </span>
                        <Plus className="size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}
