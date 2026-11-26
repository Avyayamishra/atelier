/**
 * ATELIER — THE THEME ENGINE · RESOLVER
 *
 * Settings become tokens: a preset's calibrated body, the studio's
 * overrides folded on top, fonts read from the room's live CSS stacks.
 * The resolved theme feeds three consumers — the artboard paper, the
 * chart option builders, and the restyle pass — and nothing else, so
 * the whole visual system has exactly one source of truth.
 *
 * The house default (`atelier`, no overrides) resolves to null so the
 * legacy paper system keeps rendering exactly as before — a theme is
 * strictly additive.
 */

import type { CanvasDoc, CanvasBackground } from "@/engines/editor/types";
import type { PaperPalette } from "@/components/workspace/paper";
import { paperFor } from "@/components/workspace/paper";

import { THEME_PRESETS } from "./presets";
import type {
  FontChoice,
  ResolvedTheme,
  ThemeOverrides,
  ThemeSettings,
} from "./types";
import { isHouseDefault } from "./types";

/* ------------------------------------------------------------------ *
 * Font stacks — read from the room, nothing is fetched
 * ------------------------------------------------------------------ */

function cssVar(name: string, fallback: string): string {
  if (typeof document === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

/** The concrete stack behind a font choice, read live from the app chrome. */
export function fontStackOf(choice: FontChoice): string {
  switch (choice) {
    case "display":
      return cssVar("--font-display-stack", '"Iowan Old Style", Palatino, Georgia, serif');
    case "mono":
      return cssVar("--font-mono-stack", 'ui-monospace, "SF Mono", Menlo, monospace');
    default:
      return cssVar("--font-sans-stack", "system-ui, sans-serif");
  }
}

/* ------------------------------------------------------------------ *
 * Settings → tokens
 * ------------------------------------------------------------------ */

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function sanitizeColor(v: string | undefined): string | undefined {
  if (!v) return undefined;
  return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v) ? v : undefined;
}

/** Fold the studio's overrides onto a preset body. */
function applyOverrides(base: ResolvedTheme, o: ThemeOverrides): ResolvedTheme {
  const out: ResolvedTheme = { ...base };

  if (Array.isArray(o.palette) && o.palette.length > 0) {
    out.palette = o.palette.filter((c) => typeof c === "string").slice(0, 8);
  }
  if (o.displayFont) {
    out.displayFontChoice = o.displayFont;
    out.displayStack = fontStackOf(o.displayFont);
  }
  if (o.bodyFont) {
    out.bodyFontChoice = o.bodyFont;
    out.bodyStack = fontStackOf(o.bodyFont);
  }
  if (typeof o.textScale === "number") {
    const scale = clamp(o.textScale, 0.85, 1.25);
    out.titleSize = Math.round(base.titleSize * scale * 2) / 2;
    out.subtitleSize = Math.round(base.subtitleSize * scale * 2) / 2;
    out.bodySize = Math.round(base.bodySize * scale * 2) / 2;
  }
  if (typeof o.labelFontSize === "number") out.labelFontSize = clamp(o.labelFontSize, 7, 14);

  const bg = sanitizeColor(o.background ?? undefined);
  if (bg) out.bg = bg;
  if (o.gradientEnabled === true && o.backgroundGradient) {
    out.bgGradient = `linear-gradient(160deg, ${o.backgroundGradient[0]} 0%, ${o.backgroundGradient[1]} 100%)`;
  } else if (o.gradientEnabled === false) {
    out.bgGradient = null;
  }

  if (typeof o.cardRadius === "number") out.radius = clamp(Math.round(o.cardRadius), 0, 24);
  if (typeof o.cardBorderWidth === "number") out.borderWidth = clamp(Math.round(o.cardBorderWidth), 0, 3);
  if (o.cardShadow) out.shadow = o.cardShadow;
  if (typeof o.cardPadding === "number") out.cardPadding = clamp(Math.round(o.cardPadding), 4, 32);
  if (typeof o.cardGap === "number") out.cardGap = clamp(Math.round(o.cardGap), 8, 48);
  if (typeof o.canvasMargin === "number") out.canvasMargin = clamp(Math.round(o.canvasMargin), 16, 96);

  return out;
}

/**
 * Resolve the theme a canvas carries. Returns null for the untouched
 * house default, so the legacy paper pipeline keeps its authority
 * exactly as it was. Only the house preset consults the room (it
 * mirrors the legacy ivory paper in daylight and lamplight); every
 * other preset is the authority of its own artboard, day or night.
 */
export function resolveTheme(
  settings: ThemeSettings | null | undefined,
  room: "light" | "dark" = "light",
): ResolvedTheme | null {
  if (!settings || isHouseDefault(settings)) return null;
  const preset = THEME_PRESETS[settings.preset] ?? THEME_PRESETS.atelier;
  const body = preset.body(room);
  return applyOverrides(
    { ...body, presetId: preset.id, label: preset.label },
    settings.overrides ?? {},
  );
}

/* ------------------------------------------------------------------ *
 * The paper adapter — a resolved theme dressed as a PaperPalette
 * ------------------------------------------------------------------ */

export interface ThemedPaper extends PaperPalette {
  /** glass only — backdrop blur for card frames, px */
  cardBlur?: number;
  /** the resolved theme the paper was cut from (null = legacy) */
  theme?: ResolvedTheme | null;
}

/** Cut the PaperPalette the card renderers already speak from a theme. */
export function themePaper(theme: ResolvedTheme): ThemedPaper {
  return {
    bg: theme.bg,
    ink: theme.ink,
    sub: theme.sub,
    dot: theme.dot,
    card: theme.card,
    cardBorder: theme.cardBorder,
    cardShadow: theme.cardShadow,
    cardBlur: theme.cardBlur,
    rowRule: theme.rowRule,
    goldText: theme.accent,
    goldRule: theme.accentRule,
    dark: theme.dark,
    theme,
  };
}

/**
 * The paper a canvas prints on: the theme's when one is carried, the
 * legacy papers otherwise (which answer to the app room). One call for
 * the editor stage, the preview room and the export flash.
 */
export function paperForCanvas(
  canvas: CanvasDoc | null | undefined,
  room: "light" | "dark",
): ThemedPaper {
  const theme = resolveTheme(canvas?.theme, room);
  if (theme) return themePaper(theme);
  return paperFor(canvas?.background ?? "ivory", room);
}

/**
 * The artboard's full background paint: the paper colour, the editing
 * dots, and the theme's gradient — layered the way a print is.
 */
export function canvasBackgroundCss(
  paper: ThemedPaper,
  showGrid: boolean,
): React.CSSProperties {
  const layers: string[] = [];
  if (showGrid) layers.push(`radial-gradient(${paper.dot} 1px, transparent 1px)`);
  if (paper.theme?.bgGradient) layers.push(paper.theme.bgGradient);
  if (layers.length === 0) {
    return { backgroundColor: paper.bg };
  }
  return {
    backgroundColor: paper.bg,
    backgroundImage: layers.join(", "),
    backgroundSize: showGrid ? "24px 24px, 100% 100%" : "100% 100%",
  };
}

/** The legacy paper a theme most nearly maps to (for back-compat records). */
export function legacyBackgroundOf(theme: ResolvedTheme): CanvasBackground {
  return theme.dark ? "ink" : "white";
}
