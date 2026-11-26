/**
 * ATELIER — EXPORT ENGINE · TABULAR (CSV / EXCEL)
 *
 * The numbers behind the pictures, with every active filter honoured:
 * each chart becomes the exact table it encodes (categories × series),
 * tables export as themselves, KPIs land as one summary row, and whole
 * datasets can leave as CSV or an Excel workbook — multi-sheet, one
 * sheet per page of the board. All formatting happens on the device.
 */

import type { ChartSpec } from "@/engines/viz/types";
import { computeUnderlyingRows } from "@/engines/viz/compute";
import type { DatasetRecord } from "@/lib/projects/types";
import type { RowFilter } from "@/engines/viz/filters";
import { downloadBlob, safeExportName } from "./raster";

/* ------------------------------------------------------------------ *
 * The chart → table conversion
 * ------------------------------------------------------------------ */

export interface MatrixSheet {
  /** sheet name (Excel) / file hint (CSV) */
  name: string;
  columns: string[];
  rows: (string | number | boolean | null)[][];
}

/** Flatten one chart spec into the table it encodes. */
export function chartToMatrix(
  chart: ChartSpec,
  name: string,
): MatrixSheet {
  // Heatmaps: row × column matrix with a leading header row.
  if (chart.kind === "heatmap" && chart.matrix) {
    const { rows, cols, values } = chart.matrix;
    return {
      name,
      columns: [chart.yLabel ?? "Row", ...cols],
      rows: rows.map((rowLabel, r) => [rowLabel, ...values[r].map((v) => (Number.isNaN(v) ? null : v))]),
    };
  }

  // Scatter: x / y (and size, when encoded).
  if (chart.kind === "scatter" && chart.xy) {
    const columns = [chart.xLabel, chart.yLabel];
    if (chart.sizeField) columns.push(chart.sizeField);
    return {
      name,
      columns,
      rows: chart.xy.map((p) => {
        const row: (string | number | null)[] = [p.x, p.y];
        if (chart.sizeField) row.push(p.size ?? null);
        return row;
      }),
    };
  }

  // Multi-series: one column per series, aligned to the category axis.
  if (chart.series && chart.series.length > 0) {
    return {
      name,
      columns: [chart.xLabel || "Category", ...chart.series.map((s) => s.name)],
      rows: chart.points.map((p, i) => [
        p.label,
        ...chart.series!.map((s) => s.values[i] ?? null),
      ]),
    };
  }

  // Plain single-measure series.
  return {
    name,
    columns: [chart.xLabel || "Category", chart.yLabel || "Value"],
    rows: chart.points.map((p) => [p.label, p.value]),
  };
}

/* ------------------------------------------------------------------ *
 * CSV
 * ------------------------------------------------------------------ */

/** Quote a CSV field when it carries special characters. */
function csvCell(value: string | number | boolean | null): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** Render a sheet as CSV text. */
export function toCsv(sheet: MatrixSheet): string {
  const lines = [sheet.columns.map(csvCell).join(",")];
  for (const row of sheet.rows) {
    lines.push(row.map(csvCell).join(","));
  }
  return lines.join("\r\n");
}

/** Download one sheet as a CSV file. */
export function downloadCsv(sheet: MatrixSheet, fileName: string): void {
  downloadBlob(new Blob(["\uFEFF" + toCsv(sheet)], { type: "text/csv;charset=utf-8" }), `${safeExportName(fileName)}.csv`);
}

/* ------------------------------------------------------------------ *
 * Excel
 * ------------------------------------------------------------------ */

/**
 * Download sheets as one .xlsx workbook — one sheet per MatrixSheet,
 * sheet names trimmed to Excel's 31-character limit. The workbook is
 * built in the browser with the same SheetJS reader the import uses.
 */
export async function downloadWorkbook(
  sheets: MatrixSheet[],
  fileName: string,
): Promise<void> {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  const used = new Set<string>();
  sheets.forEach((sheet, i) => {
    let name = (sheet.name || `Sheet ${i + 1}`).replace(/[\\/?*[\]:]/g, " ").slice(0, 31).trim();
    if (!name) name = `Sheet ${i + 1}`;
    while (used.has(name)) name = `${name.slice(0, 28)} (${used.size + 1})`;
    used.add(name);
    const ws = XLSX.utils.aoa_to_sheet([sheet.columns, ...sheet.rows]);
    // Auto column widths from the widest cell (capped, and quiet).
    const widths = sheet.columns.map((col, c) => {
      const cells = [col, ...sheet.rows.map((r) => (r[c] === null ? "" : String(r[c])))];
      const widest = cells.reduce((m, cell) => Math.max(m, cell.length), 0);
      return { wch: Math.min(42, Math.max(10, widest + 2)) };
    });
    ws["!cols"] = widths;
    XLSX.utils.book_append_sheet(wb, ws, name);
  });
  XLSX.writeFile(wb, `${safeExportName(fileName)}.xlsx`);
}

/* ------------------------------------------------------------------ *
 * Underlying rows (filtered dataset extracts)
 * ------------------------------------------------------------------ */

/**
 * The rows behind the board as a sheet — the dataset with every filter
 * applied, columns and presentation intact. `limit` bounds the extract;
 * the returned `total` lets the caller report truncation honestly.
 */
export function underlyingSheet(
  ds: DatasetRecord,
  filters: RowFilter[],
  name: string,
  limit = 100_000,
): { sheet: MatrixSheet; total: number } {
  const data = computeUnderlyingRows(ds, filters, limit);
  return {
    sheet: {
      name,
      columns: data.columns.map((c) => c.name),
      rows: data.rows.map((row) => row.map((cell) => (cell === undefined ? null : cell))),
    },
    total: data.total,
  };
}
