"use client";

import { cn } from "@/lib/utils";
import type { ColumnType, NumericPresentation, SemanticRole } from "@/engines/data/types";
import { roleLabel, typeLabelWithPresentation } from "@/lib/format";

const TYPE_STYLES: Record<ColumnType, string> = {
  number: "border-primary/20 bg-primary/[0.07] text-primary",
  text: "border-border bg-muted text-muted-foreground",
  date: "border-gold/30 bg-gold-soft text-gold-strong",
  boolean: "border-border bg-secondary text-foreground/70",
  unknown: "border-border bg-muted text-muted-foreground",
};

/** A column type, announced the way a sommelier names a vintage. */
export function TypeBadge({
  type,
  presentation,
  className,
}: {
  type: ColumnType;
  presentation?: NumericPresentation | null;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[9.5px] font-medium uppercase tracking-[0.1em]",
        TYPE_STYLES[type] ?? TYPE_STYLES.unknown
      )}
    >
      <span className="size-1 rounded-full bg-current opacity-80" aria-hidden />
      {typeLabelWithPresentation(type, presentation)}
    </span>
  );
}

const ROLE_STYLES: Record<SemanticRole, string> = {
  measure: "border-gold/30 bg-gold-soft/60 text-gold-strong",
  dimension: "border-primary/20 bg-primary/[0.06] text-primary/90",
  date: "border-gold/25 bg-transparent text-gold-strong",
  identifier: "border-border/70 bg-muted/60 text-muted-foreground",
  geography: "border-chart-3/30 bg-chart-3/[0.08] text-chart-3",
  flag: "border-border bg-secondary text-foreground/70",
  text: "border-border/60 bg-transparent text-muted-foreground",
  unknown: "border-border/60 bg-transparent text-muted-foreground",
};

/**
 * The column's appointment in analysis — measure, dimension, identifier…
 * Rendered as a quiet outline so it never competes with the type badge.
 */
export function RoleBadge({
  role,
  className,
}: {
  role?: SemanticRole | null;
  className?: string;
}) {
  if (!role || role === "unknown") return null;
  return (
    <span
      title={`Role in analysis: ${roleLabel(role).toLowerCase()}`}
      className={cn(
        "inline-flex items-center rounded-full border px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.08em]",
        ROLE_STYLES[role],
        className
      )}
    >
      {roleLabel(role)}
    </span>
  );
}
