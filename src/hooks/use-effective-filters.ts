"use client";

import { useMemo } from "react";

import { effectiveFilters, type RowFilter } from "@/engines/viz/filters";
import { useDesignStore } from "@/stores/use-design-store";

/**
 * ATELIER — THE EFFECTIVE FILTERS OF A PAGE
 *
 * The row filters in force while one sheet of the board is on view:
 * every all-pages filter (controls and cross-filters alike) plus the
 * page-scoped ones whose field has a control somewhere on this sheet.
 * Subscribing here re-renders the whole stage the instant a control
 * changes or a chart is clicked — the board reads as one instrument.
 */
export function useEffectiveFilters(pageIndex: number): RowFilter[] {
  const doc = useDesignStore((s) => s.doc);
  const filterState = useDesignStore((s) => s.filterState);
  return useMemo(
    () => effectiveFilters(doc, filterState, pageIndex),
    [doc, filterState, pageIndex],
  );
}
