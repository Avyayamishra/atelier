"use client";

import { memo, useCallback, useEffect, useRef, useState } from "react";
import type { CellValue, DataColumn } from "@/engines/data/types";
import { TypeBadge } from "@/components/data/type-badge";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ *
 * ATELIER — PHASE 12 · VIRTUALIZED DATA TABLE
 *
 * A ledger must stay honest at any scale. Past four hundred visible
 * rows the table stops mounting every line and windows instead: the
 * body carries two spacer rows that hold the height of everything
 * unmounted, so the scrollbar still measures the whole dataset while
 * the DOM holds only the couple of dozen rows actually in view. The
 * header holds its ground with position: sticky, and the rows keep an
 * exact 33px rhythm so the arithmetic stays true. No content-visibility
 * tricks, no new dependencies — a measured window over the same
 * quiet table.
 * ------------------------------------------------------------------ */

/** One ledger line: 16px of type, 2 × 8px of padding, a 1px rule. */
const ROW_H = 33;
/** Rows mounted beyond each viewport edge, so a fast scroll lands on rows, not blank paper. */
const OVERSCAN = 6;
/** Windowed rendering engages only when the visible slice exceeds this many rows. */
const VIRTUALIZE_ABOVE = 400;
/** max-h-96 — the windowed viewport's height, used solely to seed the first window. */
const VIEWPORT_H = 384;

function cellText(value: CellValue): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "True" : "False";
  return String(value);
}

/** The half-open [first, last) range of dataset rows currently mounted. */
interface RowWindow {
  first: number;
  last: number;
}

/**
 * The window a scroll position makes visible, padded by the overscan.
 * The formula is deliberately plain — floor and ceil against a fixed
 * row height — because plain formulas stay honest when the dataset
 * changes underneath. The clamp on `first` covers the one dishonest
 * case: a deep scroll position left over from a larger dataset, where
 * the raw index would point past the new end of the ledger.
 */
function windowFor(scrollTop: number, viewportH: number, count: number): RowWindow {
  const first = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN);
  const last = Math.min(count, Math.ceil((scrollTop + viewportH) / ROW_H) + OVERSCAN);
  return { first: Math.min(first, count), last };
}

/** What one memoized ledger row needs to know about itself. */
interface RowProps {
  row: CellValue[];
  columnCount: number;
  /** true index within the dataset — the row's stable identity */
  rowIndex: number;
  virtualized: boolean;
}

/**
 * One ledger row. Memoized so a sliding window re-renders only the
 * rows entering it; rows already in view keep their DOM untouched.
 * The height and aria-rowindex are pinned only in windowed mode — the
 * small-table rendering is byte-for-byte what it always was.
 */
const Row = memo(function Row({ row, columnCount, rowIndex, virtualized }: RowProps) {
  return (
    <tr
      aria-rowindex={virtualized ? rowIndex + 2 : undefined}
      style={virtualized ? { height: ROW_H } : undefined}
      className="transition-colors duration-150 hover:bg-accent/60"
    >
      {row.slice(0, columnCount).map((cell, j) => (
        <td
          key={j}
          className="max-w-64 truncate border-b border-border/60 px-3 py-2 whitespace-nowrap"
        >
          <span
            className={cn(
              cell === null || cell === undefined
                ? "italic text-muted-foreground/70"
                : typeof cell === "number"
                  ? "tabular text-foreground/90"
                  : "text-foreground/85"
            )}
          >
            {cellText(cell)}
          </span>
        </td>
      ))}
    </tr>
  );
});

/**
 * A compact, ledger-like table for previewing dataset rows.
 * Columns take their natural width; wide tables scroll sideways — the
 * honest behaviour of a data grid — with a soft cue while more
 * columns remain to the right. Past four hundred rows the ledger
 * windows itself (see the phase-12 note above) without changing its
 * manners: same rules, same badges, same quiet numbers.
 */
export function DataTable({
  columns,
  rows,
  maxRows = 50,
  className,
  showTypes = true,
}: {
  columns: DataColumn[];
  rows: CellValue[][];
  maxRows?: number;
  className?: string;
  showTypes?: boolean;
}) {
  const visibleCount = Math.min(rows.length, maxRows);
  const virtualized = visibleCount > VIRTUALIZE_ABOVE;

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [moreRight, setMoreRight] = useState(false);

  /*
   * Vertical geometry lives in a ref: it is read on every scroll tick,
   * but the component should only re-render when the window indices
   * actually move. The seeded viewport (max-h-96) matches what the
   * first measurement finds, so the initial paint shows a full window
   * instead of a flash of empty paper.
   */
  const metricsRef = useRef({ scrollTop: 0, viewportH: VIEWPORT_H });
  const [range, setRange] = useState<RowWindow>(() => ({
    first: 0,
    last: Math.min(visibleCount, Math.ceil(VIEWPORT_H / ROW_H) + OVERSCAN),
  }));
  const rangeRef = useRef<RowWindow>(range);

  /*
   * One measurement pass, shared by the passive scroll listener and
   * the ResizeObserver. The handler is rebuilt only when the row count
   * changes — never on an ordinary re-render — so the listener stays
   * quietly subscribed. The vertical half is skipped entirely while
   * the table is small enough to render whole.
   */
  const measure = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setMoreRight(el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
    if (!virtualized) return;
    const m = metricsRef.current;
    m.scrollTop = el.scrollTop;
    m.viewportH = el.clientHeight;
    const next = windowFor(m.scrollTop, m.viewportH, visibleCount);
    if (next.first !== rangeRef.current.first || next.last !== rangeRef.current.last) {
      rangeRef.current = next;
      setRange(next);
    }
  }, [virtualized, visibleCount]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, [columns, rows, maxRows, measure]);

  /* Clamped view of the window — the range can be one render stale
     right after the dataset itself changes underneath. */
  const windowFirst = Math.min(range.first, visibleCount);
  const windowLast = Math.min(Math.max(range.last, windowFirst), visibleCount);

  return (
    <div className={className}>
      <div className="relative">
        <div
          ref={scrollRef}
          className={virtualized ? "max-h-96 overflow-x-auto overflow-y-auto" : "overflow-x-auto"}
          role="region"
          aria-label="Dataset preview table"
        >
          {/*
           * In windowed mode the line box is pinned to 16px so a row is
           * exactly its budget — 16 of type, 16 of padding, 1 of rule —
           * whatever the platform's font metrics would otherwise say.
           */}
          <table
            aria-rowcount={virtualized ? visibleCount + 1 : undefined}
            className={cn(
              "w-max min-w-full border-collapse text-[12.5px]",
              virtualized && "leading-[16px]"
            )}
          >
            <thead>
              <tr>
                {columns.map((col) => (
                  <th
                    key={col.name}
                    scope="col"
                    className={cn(
                      "whitespace-nowrap border-b border-border px-3 py-2.5 text-left align-top",
                      virtualized && "sticky top-0 z-[1] bg-card"
                    )}
                  >
                    {showTypes ? (
                      <span className="flex items-center gap-2">
                        <span className="max-w-44 truncate font-medium text-foreground/80">
                          {col.name}
                        </span>
                        <TypeBadge type={col.type} presentation={col.presentation} />
                      </span>
                    ) : (
                      <span className="max-w-44 truncate font-medium text-foreground/80">
                        {col.name}
                      </span>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {virtualized ? (
                <>
                  {/* The rows above the window, paid for in height only:
                      head + mounted + tail = visibleCount × ROW_H, so the
                      scrollbar's geometry measures the whole ledger. */}
                  {windowFirst > 0 ? (
                    <tr aria-hidden style={{ height: windowFirst * ROW_H }}>
                      <td colSpan={columns.length} />
                    </tr>
                  ) : null}
                  {rows.slice(windowFirst, windowLast).map((row, k) => (
                    <Row
                      key={windowFirst + k}
                      row={row}
                      rowIndex={windowFirst + k}
                      columnCount={columns.length}
                      virtualized
                    />
                  ))}
                  {windowLast < visibleCount ? (
                    <tr aria-hidden style={{ height: (visibleCount - windowLast) * ROW_H }}>
                      <td colSpan={columns.length} />
                    </tr>
                  ) : null}
                </>
              ) : (
                rows.slice(0, maxRows).map((row, i) => (
                  <Row
                    key={i}
                    row={row}
                    rowIndex={i}
                    columnCount={columns.length}
                    virtualized={false}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>
        {moreRight ? (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-r from-transparent to-card"
          />
        ) : null}
      </div>
      {virtualized ? (
        <p className="px-3 pb-1.5 pt-1 text-right text-[10.5px] text-muted-foreground">
          Showing {windowLast - windowFirst} of {visibleCount.toLocaleString()} rows
        </p>
      ) : null}
    </div>
  );
}
