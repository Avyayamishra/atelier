"use client";

import { useMemo, useState } from "react";
import { Download, Table2 } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { DatasetRecord } from "@/lib/projects/types";
import { computeUnderlyingRows, type RowFilter } from "@/engines/viz/compute";
import { downloadCsv, safeExportName } from "@/engines/export";
import { formatByPresentation } from "@/lib/format";

/**
 * ATELIER — DRILL-THROUGH
 *
 * The rows behind the chart, exactly as it reads them right now: every
 * active filter, cross-filter and drill window folded in. A reader
 * distrusts a summary until they can see the ledger — this is it.
 */

export function DrillThroughDialog({
  open,
  onOpenChange,
  ds,
  filters,
  title,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ds: DatasetRecord | null;
  filters: RowFilter[];
  title: string;
}) {
  const data = useMemo(
    () => (open && ds ? computeUnderlyingRows(ds, filters) : null),
    [open, ds, filters],
  );

  /* The ledger leaves as CSV — the full extract, not the 300-row preview. */
  const downloadRows = async () => {
    if (!ds) return;
    const full = computeUnderlyingRows(ds, filters, 100_000);
    downloadCsv(
      {
        name: `Rows behind ${title}`,
        columns: full.columns.map((c) => c.name),
        rows: full.rows.map((row) => row.map((cell) => (cell === undefined ? null : cell))),
      },
      safeExportName(`rows-${title}`),
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[80vh] overflow-hidden rounded-xl p-0 sm:max-w-3xl">
        <DialogHeader className="border-b border-border px-4 pb-3 pt-4">
          <DialogTitle className="flex items-center gap-2 font-display text-[15px] font-semibold">
            <Table2 className="size-4 text-gold-strong" aria-hidden />
            Rows behind “{title}”
            <button
              type="button"
              onClick={() => void downloadRows()}
              className="ml-1 flex size-6 items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-accent hover:text-foreground"
              aria-label="Download these rows as CSV"
              title="Download the full extract as CSV"
            >
              <Download className="size-3" />
            </button>
          </DialogTitle>
          <DialogDescription className="text-[11px] leading-relaxed">
            The underlying records, with every active filter and drill window
            applied{data ? ` · ${data.total.toLocaleString()} rows in view` : ""}.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto">
          {data && data.rows.length > 0 ? (
            <table className="w-full border-collapse">
              <thead className="sticky top-0 z-10 bg-popover/95 backdrop-blur-sm">
                <tr>
                  {data.columns.map((col) => (
                    <th
                      key={col.name}
                      className="whitespace-nowrap px-3 pb-2 pt-1.5 text-[8.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground"
                      style={{ textAlign: col.align === "right" ? "right" : "left" }}
                    >
                      {col.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row, r) => (
                  <tr key={r} className="border-b border-border/50 last:border-b-0">
                    {row.map((cell, c) => {
                      const col = data.columns[c];
                      const isNumber = typeof cell === "number";
                      const text =
                        cell === null || cell === undefined
                          ? "—"
                          : isNumber
                            ? formatByPresentation(cell as number, col?.presentation, col?.currencySymbol)
                            : String(cell);
                      return (
                        <td
                          key={c}
                          className="max-w-[180px] truncate px-3 py-[5px] text-[10.5px] tabular text-foreground/90"
                          style={{ textAlign: col?.align === "right" ? "right" : "left" }}
                          title={text}
                        >
                          {text}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="px-4 py-10 text-center text-[12px] text-muted-foreground">
              No rows survive the current filters.
            </p>
          )}
        </div>
        {data && data.total > data.rows.length ? (
          <p className="border-t border-border px-4 py-2 text-center text-[10.5px] text-muted-foreground">
            Showing the first {data.rows.length.toLocaleString()} of {data.total.toLocaleString()} rows.
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** The header affordance that opens the drill-through — a quiet ledger button. */
export function DrillThroughButton({
  ds,
  filters,
  title,
}: {
  ds: DatasetRecord | null;
  filters: RowFilter[];
  title: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <span data-no-drag className="inline-flex">
      <button
        type="button"
        aria-label={`Rows behind ${title}`}
        title="Drill-through — the rows behind this chart"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        className="flex size-[22px] items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-accent hover:text-foreground"
      >
        <Table2 className="size-3.5" />
      </button>
      <DrillThroughDialog
        open={open}
        onOpenChange={setOpen}
        ds={ds}
        filters={filters}
        title={title}
      />
    </span>
  );
}
