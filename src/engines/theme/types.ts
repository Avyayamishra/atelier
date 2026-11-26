/**
 * ATELIER — THE THEME ENGINE · TYPES
 *
 * PHASE 10 turns visual quality into a first-class citizen of the
 * document. A dashboard theme is a *design system in a box*: the paper it
 * is printed on, the inks it is written with, the palette its charts
 * speak in, its typography, its card frames and its spacing — every
 * visual decision, none of the analytical ones. Bindings, measures,
 * filters, table calculations: untouched. The theme is presentation,
 * the data engine is truth, and the two never meet.
 *
 * A theme lives on the canvas document as `{ preset, overrides }` — a
 * professionally designed preset plus whatever the studio's design
 * controls say on top. Resolving it produces the flat token set every
 * renderer reads.
 */

import type { ChartConfig } from "@/engines/editor/types";

/* ------------------------------------------------------------------ *
 * Identity
 * ------------------------------------------------------------------ */

export type ThemePresetId =
  | "atelier" // the house default — resolves to the legacy papers
  | "minimal-white"
  | "executive"
  | "financial-terminal"
  | "dark-luxury"
  | "editorial"
  | "modern-gradient"
  | "corporate"
  | "soft-pastel"
  | "monochrome"
  | "glass";

/** The typefaces the studio offers (system stacks — nothing is fetched). */
export type FontChoice = "display" | "sans" | "mono";

/* ------------------------------------------------------------------ *
 * Settings — what persists on the canvas document
 * ------------------------------------------------------------------ */

/** Design-control customizations layered over a preset. All optional. */
export interface ThemeOverrides {
  /** chart colour system — the palette series read from round-robin */
  palette?: string[];
  /** typography */
  displayFont?: FontChoice;
  bodyFont?: FontChoice;
  /** 0.85 – 1.25 — scales heading and body type together */
  textScale?: number;
  /** chart annotation size, px (7 – 14) */
  labelFontSize?: number;

  /* ---- surfaces ---- */
  /** background colour override (hex) */
  background?: string | null;
  /** gradient stops over the background; null keeps the preset's */
  backgroundGradient?: [string, string] | null;
  /** whether the gradient rides at all */
  gradientEnabled?: boolean;

  /* ---- card frames ---- */
  /** corner radius, px (0 – 24) */
  cardRadius?: number;
  /** hairline width, px (0 – 3) */
  cardBorderWidth?: number;
  cardShadow?: "none" | "subtle" | "lifted";
  /** content padding inside cards, px (4 – 32) */
  cardPadding?: number;

  /* ---- spacing & grid ---- */
  /** reference gap between cards (tidy tools aim here), px (8 – 48) */
  cardGap?: number;
  /** breathing room around the board, px (16 – 96) */
  canvasMargin?: number;
}

/** The theme a canvas carries. Preset + the studio's own adjustments. */
export interface ThemeSettings {
  preset: ThemePresetId;
  overrides: ThemeOverrides;
}

export const DEFAULT_THEME_SETTINGS: ThemeSettings = {
  preset: "atelier",
  overrides: {},
};

/* ------------------------------------------------------------------ *
 * The resolved theme — the flat token set every renderer reads
 * ------------------------------------------------------------------ */

export interface ResolvedTheme {
  presetId: ThemePresetId;
  label: string;

  /* ---- the paper (PaperPalette-compatible) ---- */
  bg: string;
  /** css gradient painted over the paper (Modern Gradient, Glass); null = plain */
  bgGradient: string | null;
  ink: string;
  sub: string;
  /** dotted-grid colour while editing */
  dot: string;
  card: string;
  cardBorder: string;
  /** css box-shadow for the "subtle" setting */
  cardShadow: string;
  /** glass only — backdrop blur in px */
  cardBlur?: number;
  rowRule: string;
  /** accent that reads as text (eyebrows, captions) */
  accent: string;
  /** accent that reads as a rule / hairline */
  accentRule: string;
  /** whether the paper reads dark (drives chart ink and shadows) */
  dark: boolean;
  /** semantic up/down colours for comparisons */
  positive: string;
  negative: string;

  /* ---- charts ---- */
  /** the chart colour system — series read it round-robin */
  palette: string[];
  gridline: string;

  /* ---- typography ---- */
  displayStack: string;
  bodyStack: string;
  chartStack: string;
  /** the font choices behind the stacks (for materialising text styles) */
  displayFontChoice: FontChoice;
  bodyFontChoice: FontChoice;
  titleSize: number;
  subtitleSize: number;
  bodySize: number;
  /** chart annotation size, px */
  labelFontSize: number;

  /* ---- card geometry & spacing ---- */
  radius: number;
  borderWidth: number;
  shadow: "none" | "subtle" | "lifted";
  cardPadding: number;
  /** reference gap between cards (tidy tools aim here) */
  cardGap: number;
  /** breathing room around the artboard */
  canvasMargin: number;

  /** presentation-only defaults the restyle writes onto charts */
  chartDefaults: Partial<ChartConfig>;
}

/** True when no override is actually set (the preset stands alone). */
export function overridesAreEmpty(overrides: ThemeOverrides | null | undefined): boolean {
  if (!overrides) return true;
  for (const value of Object.values(overrides)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    if (value === false) continue; // gradientEnabled false = preset default
    return false;
  }
  return true;
}

/** Are these settings the untouched house default (legacy rendering)? */
export function isHouseDefault(settings: ThemeSettings | null | undefined): boolean {
  if (!settings) return true;
  return settings.preset === "atelier" && overridesAreEmpty(settings.overrides);
}
