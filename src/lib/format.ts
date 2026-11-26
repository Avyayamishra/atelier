/**
 * Atelier formatting helpers — numbers presented like a ledger,
 * dates like a caption beneath a photograph.
 */

import type { NumericPresentation, SemanticRole } from "@/engines/data/types";

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const v = bytes / Math.pow(1024, i);
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

const compactFmt = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
});

const fullFmt = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });

/** 1,200,000 → "1.2M" */
export function formatCompact(n: number): string {
  if (!Number.isFinite(n)) return "—";
  return compactFmt.format(n);
}

/** Full grouped numeral, at most 2 decimals. */
export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return "—";
  return fullFmt.format(n);
}

/** Metric value: compact when large, tidy decimals otherwise. */
export function formatMetricValue(n: number): string {
  if (!Number.isFinite(n)) return "—";
  if (Math.abs(n) >= 10_000) return compactFmt.format(n);
  if (Number.isInteger(n)) return fullFmt.format(n);
  return fullFmt.format(n);
}

const dateFmt = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

/** "Mar 3, 2025" */
export function formatDate(ts: number): string {
  return dateFmt.format(new Date(ts));
}

/** ISO "2025-03-03" → "Mar 3, 2025" (short form: "Mar 3"). */
export function formatIsoDate(iso: string, withYear = false): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en", {
    month: "short",
    day: "numeric",
    ...(withYear ? { year: "numeric" } : {}),
  });
}

export function formatRelativeTime(ts: number): string {
  const diff = Date.now() - ts;
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return formatDate(ts);
}

export function typeLabel(type: string): string {
  switch (type) {
    case "number":
      return "Number";
    case "text":
      return "Text";
    case "date":
      return "Date";
    case "boolean":
      return "True / False";
    default:
      return "Mixed";
  }
}

/** Type label refined by presentation — "Currency" reads better than "Number". */
export function typeLabelWithPresentation(
  type: string,
  presentation?: NumericPresentation | null,
): string {
  if (type === "number") {
    switch (presentation) {
      case "currency":
        return "Currency";
      case "percent":
        return "Percent";
      case "integer":
        return "Integer";
      default:
        return "Number";
    }
  }
  return typeLabel(type);
}

/** Semantic role, announced like a house appointment. */
export function roleLabel(role?: SemanticRole | null): string {
  switch (role) {
    case "measure":
      return "Measure";
    case "dimension":
      return "Dimension";
    case "date":
      return "Date";
    case "identifier":
      return "Identifier";
    case "geography":
      return "Geography";
    case "flag":
      return "Flag";
    case "text":
      return "Text";
    default:
      return "Mixed";
  }
}

/** 3-letter currency codes rendered as their house glyph. */
const CURRENCY_GLYPHS: Record<string, string> = {
  USD: "$",
  EUR: "€",
  GBP: "£",
  JPY: "¥",
  CNY: "¥",
  INR: "₹",
  AUD: "A$",
  CAD: "C$",
  CHF: "CHF ",
};

/** "EUR" → "€"; unknown codes pass through; absent → "$". */
function currencyGlyph(symbol?: string | null): string {
  if (!symbol) return "$";
  return CURRENCY_GLYPHS[symbol.toUpperCase()] ?? symbol;
}

/**
 * Format a value honouring its detected presentation: currency gains its
 * symbol, percent its "%" and decimals stay tidy. Deterministic.
 */
export function formatByPresentation(
  n: number,
  presentation?: NumericPresentation | null,
  currencySymbol?: string | null,
): string {
  if (!Number.isFinite(n)) return "—";
  switch (presentation) {
    case "currency": {
      const symbol = currencyGlyph(currencySymbol);
      const magnitude = Math.abs(n);
      const body =
        magnitude >= 100_000
          ? compactFmt.format(n)
          : magnitude >= 100
            ? fullFmt.format(Math.round(n))
            : fullFmt.format(n);
      return n < 0 ? `−${symbol}${body.replace("-", "")}` : `${symbol}${body}`;
    }
    case "percent": {
      const magnitude = Math.abs(n);
      const body =
        magnitude >= 100
          ? String(Math.round(n))
          : magnitude >= 10
            ? n.toFixed(1)
            : n.toFixed(2);
      return `${body}%`;
    }
    default:
      return formatMetricValue(n);
  }
}

/**
 * Compact axis / label formatting honouring a presentation — "1.2M",
 * "$1.2M", "32%". Deterministic; used by chart axes and callouts.
 */
export function formatCompactByPresentation(
  n: number,
  presentation?: NumericPresentation | null,
  currencySymbol?: string | null,
): string {
  if (!Number.isFinite(n)) return "—";
  switch (presentation) {
    case "currency":
      return `${currencyGlyph(currencySymbol)}${compactFmt.format(n)}`;
    case "percent":
      return `${compactFmt.format(n)}%`;
    default:
      return compactFmt.format(n);
  }
}

/** Grade for a correlation coefficient — quiet, not clinical. */
export function correlationLabel(r: number): string {
  const a = Math.abs(r);
  if (a >= 0.85) return "strong";
  if (a >= 0.6) return "solid";
  if (a >= 0.45) return "mild";
  return "faint";
}

export function pluralize(n: number, one: string, many?: string): string {
  return `${n.toLocaleString()} ${n === 1 ? one : (many ?? `${one}s`)}`;
}
