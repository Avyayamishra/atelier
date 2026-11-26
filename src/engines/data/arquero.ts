/**
 * ATELIER — ARQUERO FACADE (sort / filter)
 * Layer 1, browser-side. Lazy arquero for phase-2 data manipulation (dynamic
 * import); pure-JS fallback meanwhile — nulls-last sorts, substring filters.
 */
import type { CellValue, DataColumn } from "./types";

interface AqTable {
  orderby(...keys: unknown[]): AqTable;
  filter(predicate: (d: Record<string, unknown>) => boolean): AqTable;
  objects(): Record<string, unknown>[];
}
interface AqModule {
  table(columns: Record<string, unknown>, names?: string[]): AqTable;
  desc(expr: string): unknown;
}

let aq: AqModule | null = null, loading = false;

function ensureAq(): void {
  if (aq || loading || typeof window === "undefined") return;
  loading = true;
  void import("arquero").then((m) => (aq = m as unknown as AqModule)).catch(() => {}).finally(() => (loading = false));
}

/** Columnar table with synthetic names c0..cn (safe for any header text). */
function toAq(aqMod: AqModule, rows: CellValue[][], width: number): AqTable {
  const cols: Record<string, unknown> = {};
  for (let c = 0; c < width; c++) cols["c" + c] = rows.map((r) => r[c] ?? null);
  return aqMod.table(cols, Object.keys(cols));
}

function fromAq(objects: Record<string, unknown>[], width: number): CellValue[][] {
  return objects.map((o) => Array.from({ length: width }, (_, c) => (o["c" + c] ?? null) as CellValue));
}

/** Sort rows by column, ascending or descending; nulls always last. */
export function sortRows(rows: CellValue[][], columns: DataColumn[], column: string, direction: "asc" | "desc"): CellValue[][] {
  const idx = columns.findIndex((c) => c.name === column);
  if (idx < 0 || rows.length === 0) return rows;
  ensureAq();
  if (aq) {
    const key = "c" + idx;
    const mapped = fromAq(
      toAq(aq, rows, columns.length).orderby(direction === "desc" ? aq.desc(key) : key).objects(),
      columns.length,
    );
    const isNull = (r: CellValue[]) => r[idx] === null || r[idx] === undefined;
    return mapped.filter((r) => !isNull(r)).concat(mapped.filter(isNull)); // nulls last
  }
  const cmp = (a: CellValue, b: CellValue): number =>
    typeof a === "number" && typeof b === "number" ? a - b : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
  return [...rows].sort((a, b) => {
    const av = a[idx] ?? null;
    const bv = b[idx] ?? null;
    if (av === null && bv === null) return 0;
    if (av === null) return 1; // nulls last
    if (bv === null) return -1;
    return direction === "asc" ? cmp(av, bv) : -cmp(av, bv);
  });
}

/** Case-insensitive substring filter on one column. */
export function filterRows(rows: CellValue[][], columns: DataColumn[], column: string, contains: string): CellValue[][] {
  const idx = columns.findIndex((c) => c.name === column);
  if (idx < 0 || contains === "") return rows;
  ensureAq();
  const needle = contains.toLowerCase();
  if (aq) {
    const key = "c" + idx;
    return fromAq(toAq(aq, rows, columns.length)
      .filter((d) => (d[key] == null ? "" : String(d[key])).toLowerCase().includes(needle))
      .objects(), columns.length);
  }
  return rows.filter((r) => {
    const v = r[idx] ?? null;
    return v !== null && String(v).toLowerCase().includes(needle);
  });
}
