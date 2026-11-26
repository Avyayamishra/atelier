"use client";

import type { ElementStyle } from "@/engines/editor/types";
import { DEFAULT_STYLE, STYLE_SWATCHES } from "@/engines/editor/types";
import type { PaperPalette } from "@/components/workspace/paper";

/**
 * ATELIER — THE SHARED FRAME DRESS
 *
 * The frame of an element — background, hairline, radius, shadow — and
 * swatch resolution, factored out of node-content so the filter
 * controls and any future card can dress themselves without a circular
 * import. node-content re-exports both, so older imports keep working.
 *
 * Phase 10: a themed paper may carry `cardBlur` (Glass) — the frame
 * frosts itself behind whatever the artboard painted there.
 */

/** Resolve a swatch id (or raw hex) against the paper. */
export function resolveColor(color: string | null | undefined, fallback: string): string {
  if (!color) return fallback;
  if (color.startsWith("#")) return color;
  const swatch = STYLE_SWATCHES.find((s) => s.id === color);
  return swatch?.value ?? fallback;
}

/** The frame of an element — background, hairline, radius, shadow. */
export function frameCss(
  style: ElementStyle | undefined,
  paper: PaperPalette,
): React.CSSProperties {
  const s: ElementStyle = { ...DEFAULT_STYLE, ...style };
  const background =
    s.background === "none"
      ? "transparent"
      : s.background === "paper" || s.background === undefined
        ? paper.card
        : resolveColor(s.background, paper.card);
  const borderWidth = s.borderWidth ?? 1;
  const border =
    borderWidth > 0
      ? `${borderWidth}px solid ${s.borderColor ? resolveColor(s.borderColor, paper.cardBorder) : paper.cardBorder}`
      : "none";
  const shadow =
    s.shadow === "lifted"
      ? paper.dark
        ? "0 2px 4px rgba(0,0,0,0.5), 0 28px 56px -24px rgba(0,0,0,0.8)"
        : "0 1px 2px rgba(32,36,31,0.08), 0 28px 56px -24px rgba(32,36,31,0.3)"
      : s.shadow === "subtle"
        ? paper.cardShadow
        : "none";
  const blur = (paper as { cardBlur?: number }).cardBlur;
  return {
    backgroundColor: background,
    border,
    borderRadius: s.radius ?? 6,
    boxShadow: shadow,
    ...(blur ? { backdropFilter: `blur(${blur}px)`, WebkitBackdropFilter: `blur(${blur}px)` } : {}),
  };
}
