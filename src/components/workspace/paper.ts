/**
 * ATELIER — CANVAS PAPER PALETTES
 *
 * The calibrated surfaces of the dashboard artboard: the paper itself
 * plus the card, hairline and ink values nodes are printed on. Each
 * canvas paper resolves differently in light and dark rooms; charts
 * follow the paper, not the room.
 */

import type { CanvasBackground } from "@/engines/editor/types";

export interface PaperPalette {
  /** artboard background */
  bg: string;
  /** primary ink on the paper */
  ink: string;
  /** secondary ink (captions, eyebrows) */
  sub: string;
  /** dot-grid colour */
  dot: string;
  /** node card surface */
  card: string;
  /** node card hairline border */
  cardBorder: string;
  /** node card shadow */
  cardShadow: string;
  /** hairline between table rows */
  rowRule: string;
  /** eyebrow gold on this paper */
  goldText: string;
  /** gold left-rule for insight cards */
  goldRule: string;
  /** whether the paper reads dark (drives chart palettes) */
  dark: boolean;
}

const light: PaperPalette = {
  bg: "#F7F5EF",
  ink: "#20241F",
  sub: "#6C6A5F",
  dot: "rgba(32,36,31,0.13)",
  card: "#FFFEFA",
  cardBorder: "rgba(32,36,31,0.10)",
  cardShadow: "0 1px 2px rgba(32,36,31,0.05), 0 14px 32px -18px rgba(32,36,31,0.16)",
  rowRule: "rgba(32,36,31,0.08)",
  goldText: "#8a6d2f",
  goldRule: "#a4863c",
  dark: false,
};

const night: PaperPalette = {
  bg: "#1D201C",
  ink: "#E9E6DB",
  sub: "#9FA092",
  dot: "rgba(233,230,219,0.11)",
  card: "#23261F",
  cardBorder: "rgba(233,230,219,0.10)",
  cardShadow: "0 1px 2px rgba(0,0,0,0.4), 0 18px 40px -20px rgba(0,0,0,0.65)",
  rowRule: "rgba(233,230,219,0.08)",
  goldText: "#c7a567",
  goldRule: "#c7a567",
  dark: true,
};

const PAPERS: Record<CanvasBackground, { light: PaperPalette; dark: PaperPalette }> = {
  // The studio provides the right paper for the room: warm ivory by day,
  // a deep charcoal board by night.
  ivory: {
    light,
    dark: night,
  },
  white: {
    light: { ...light, bg: "#FCFCF8", dot: "rgba(32,36,31,0.11)", card: "#FFFFFF" },
    // "Paper" stays paper — a bright sheet in a dark room.
    dark: { ...light, bg: "#EFEDE4", dot: "rgba(32,36,31,0.11)", card: "#FBFAF2" },
  },
  ink: {
    light: { ...night, bg: "#151713", card: "#1C1F1B" },
    dark: { ...night, bg: "#222521", card: "#262A25" },
  },
};

export function paperFor(
  background: CanvasBackground,
  theme: "light" | "dark"
): PaperPalette {
  return PAPERS[background][theme];
}
