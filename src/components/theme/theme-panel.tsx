"use client";

import { useEffect, useMemo, useRef } from "react";
import {
  AlertTriangle,
  Check,
  Info,
  Lightbulb,
  Paintbrush,
  RotateCcw,
  Sparkles,
  WandSparkles,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  Row,
  Section,
  SliderRow,
  ToggleRow,
} from "@/components/editor/properties/controls";
import { EDITOR_GRID } from "@/engines/editor/types";
import {
  THEME_PRESETS,
  THEME_LIBRARY_ORDER,
  type ThemePresetDef,
} from "@/engines/theme/presets";
import { resolveTheme } from "@/engines/theme/resolve";
import {
  isHouseDefault,
  type FontChoice,
  type ResolvedTheme,
  type ThemeOverrides,
  type ThemePresetId,
  type ThemeSettings,
} from "@/engines/theme/types";
import { auditDesign, type DesignFinding } from "@/engines/theme/audit";
import { RedesignDialog } from "./redesign-dialog";
import { useDesignStore } from "@/stores/use-design-store";
import { useEditorStore } from "@/stores/use-editor-store";

/**
 * ATELIER — THE THEME STUDIO
 *
 * Phase 10's left-hand seat: the design system the board is dressed
 * in. The library of professionally designed presets, then the studio's
 * own controls — palette, typography, backgrounds, gradients, card
 * frames, spacing and grid — every one writing overrides that resolve
 * live onto the artboard. Below, the smart design review reads the
 * board like a designer's margin notes and repairs it in one click.
 *
 * Nothing here ever touches data: bindings, measures and filters are
 * the properties panel's business, never the theme's.
 */

/* ------------------------------------------------------------------ *
 * Preset preview card
 * ------------------------------------------------------------------ */

function PresetCard({
  def,
  active,
  onPick,
}: {
  def: ThemePresetDef;
  active: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onPick}
      title={def.tagline}
      aria-pressed={active}
      className={cn(
        "group relative overflow-hidden rounded-md border text-left transition-all duration-200 ease-luxe",
        active
          ? "border-gold/70 ring-1 ring-gold/50"
          : "border-border hover:border-gold/40 hover:shadow-card",
      )}
    >
      {/* the mini board — paper, a card, palette chips, a headline */}
      <div
        className="relative h-[68px] p-2"
        style={{
          backgroundColor: def.preview.bg,
          backgroundImage: def.id === "modern-gradient"
            ? "linear-gradient(160deg, #FDEEE4 0%, #E8F3EC 100%)"
            : def.id === "glass"
              ? "linear-gradient(160deg, rgba(46,91,67,0.16) 0%, rgba(164,134,60,0.14) 100%)"
              : undefined,
        }}
      >
        <div
          className="absolute left-2 top-2 h-[52px] w-[92px] rounded-[4px]"
          style={{
            backgroundColor: def.preview.card,
            border: `1px solid ${def.preview.dark ? "rgba(255,255,255,0.14)" : "rgba(32,36,31,0.14)"}`,
            backdropFilter: def.id === "glass" ? "blur(6px)" : undefined,
          }}
        >
          <span
            className="absolute left-1.5 top-1.5 text-[7px] font-semibold uppercase tracking-[0.16em]"
            style={{ color: def.preview.dark ? "#A79F8D" : "#6C6A5F", opacity: 0.9 }}
          >
            Q3 Review
          </span>
          <div className="absolute bottom-1.5 left-1.5 flex h-[22px] items-end gap-[3px]">
            {def.preview.palette.slice(0, 4).map((c, i) => (
              <span
                key={i}
                className="w-[7px] rounded-[1.5px]"
                style={{
                  height: 8 + ((i * 5) % 14),
                  backgroundColor: c,
                }}
              />
            ))}
          </div>
        </div>
        <span
          aria-hidden
          className={cn(
            "absolute right-2 top-2 text-[17px] leading-none",
            def.preview.serif ? "font-display" : def.id === "financial-terminal" ? "font-mono" : "font-sans",
          )}
          style={{ color: def.preview.dark ? "#EFE9DC" : "#20241F" }}
        >
          Aa
        </span>
      </div>
      <div className="flex items-center justify-between gap-1 px-2 py-1.5">
        <span className="truncate text-[10.5px] font-medium leading-tight">
          {def.label}
        </span>
        {active ? <Check className="size-3 shrink-0 text-gold-strong" aria-hidden /> : null}
      </div>
    </button>
  );
}

/* ------------------------------------------------------------------ *
 * Colour input — a hex chip that opens the platform picker
 * ------------------------------------------------------------------ */

function ColorChip({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (hex: string) => void;
  label: string;
}) {
  return (
    <label
      className="group relative block size-7 cursor-pointer rounded-md border border-border shadow-sm transition-transform hover:scale-110 focus-within:ring-1 focus-within:ring-gold"
      title={label}
      aria-label={label}
    >
      <span
        className="absolute inset-0 rounded-md"
        style={{ backgroundColor: value }}
        aria-hidden
      />
      <input
        type="color"
        value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : "#ffffff"}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
        aria-label={label}
      />
    </label>
  );
}

/* ------------------------------------------------------------------ *
 * The design review
 * ------------------------------------------------------------------ */

const SEVERITY_DRESS: Record<DesignFinding["severity"], { icon: typeof Info; className: string; word: string }> = {
  warning: { icon: AlertTriangle, className: "text-amber-600 dark:text-amber-400", word: "Fix first" },
  advice: { icon: Lightbulb, className: "text-gold-strong", word: "Advice" },
  tip: { icon: Info, className: "text-muted-foreground", word: "Note" },
};

function DesignReview() {
  const doc = useDesignStore((s) => s.doc);
  const applyFixes = useDesignStore((s) => s.applyDesignFixes);
  const findings = useMemo(() => auditDesign(doc), [doc]);
  const fixable = findings.filter((f) => f.fix);

  if (!doc) return null;

  return (
    <Section
      label="Design review"
      hint="The editor's critical eye — notes written from the document itself, each with the patch that repairs it."
    >
      {findings.length === 0 ? (
        <p className="flex items-start gap-1.5 text-[10.5px] leading-relaxed text-muted-foreground">
          <Check className="mt-[3px] size-3 shrink-0 text-gold-strong" aria-hidden />
          Nothing to criticise — the board is already well-dressed. The review
          re-reads it on every edit.
        </p>
      ) : (
        <ul className="space-y-2">
          {findings.map((finding) => {
            const dress = SEVERITY_DRESS[finding.severity];
            const Icon = dress.icon;
            return (
              <li
                key={finding.id}
                className="rounded-md border border-border bg-card/60 p-2.5"
              >
                <div className="flex items-start gap-2">
                  <Icon className={cn("mt-[2px] size-3.5 shrink-0", dress.className)} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                      {finding.area} · {dress.word}
                    </p>
                    <p className="mt-1 text-[10.5px] leading-relaxed">{finding.message}</p>
                  </div>
                </div>
                {finding.fix ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-2 h-7 w-full gap-1.5 text-[10.5px]"
                    onClick={() => applyFixes([finding.fix!])}
                  >
                    <WandSparkles className="size-3" />
                    Fix it
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {fixable.length > 1 ? (
        <Button
          size="sm"
          className="h-7 w-full gap-1.5 text-[10.5px]"
          onClick={() => applyFixes(fixable.map((f) => f.fix!))}
        >
          <Sparkles className="size-3" />
          Apply all {fixable.length} repairs
        </Button>
      ) : null}
    </Section>
  );
}

/* ------------------------------------------------------------------ *
 * The panel
 * ------------------------------------------------------------------ */

const FONT_OPTIONS: { value: FontChoice; label: string }[] = [
  { value: "display", label: "Serif — editorial" },
  { value: "sans", label: "Sans — quiet" },
  { value: "mono", label: "Mono — tabular" },
];

export function ThemePanel() {
  const doc = useDesignStore((s) => s.doc);
  const designCanvas = useDesignStore((s) => s.canvas);
  const snapToGrid = useDesignStore((s) => s.snapToGrid);
  const setTheme = useDesignStore((s) => s.setTheme);
  const setCanvas = useDesignStore((s) => s.setCanvas);
  const setSnapToGrid = useDesignStore((s) => s.setSnapToGrid);
  const moveNodes = useDesignStore((s) => s.moveNodes);
  const project = useEditorStore((s) => s.project);

  const settings: ThemeSettings | null | undefined =
    doc ? designCanvas.theme : project?.canvas.theme;
  const presetId: ThemePresetId = settings?.preset ?? "atelier";
  const overrides: ThemeOverrides = settings?.overrides ?? {};
  const resolved: ResolvedTheme | null = useMemo(
    () => resolveTheme(settings, "light"),
    [settings],
  );

  /* Debounced override writes — sliders nudge many times a second. */
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<ThemeSettings | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const commit = (next: ThemeSettings, immediate = false) => {
    pending.current = next;
    if (timer.current) clearTimeout(timer.current);
    if (immediate) {
      setTheme(next, { announce: false });
      pending.current = null;
      return;
    }
    timer.current = setTimeout(() => {
      if (pending.current) setTheme(pending.current, { announce: false });
      pending.current = null;
    }, 260);
  };

  const patchOverrides = (patch: Partial<ThemeOverrides>, immediate = false) => {
    commit({ preset: presetId, overrides: { ...overrides, ...patch } }, immediate);
  };

  const pickPreset = (id: ThemePresetId) => {
    if (timer.current) clearTimeout(timer.current);
    pending.current = null;
    setTheme({ preset: id, overrides: {} });
  };

  const resetToPreset = () => {
    if (timer.current) clearTimeout(timer.current);
    pending.current = null;
    setTheme({ preset: presetId, overrides: {} }, { announce: false });
    toast.success("Back to the preset", {
      description: "Your customizations were folded away — the preset stands alone.",
    });
  };

  const resetToHouse = () => {
    if (timer.current) clearTimeout(timer.current);
    pending.current = null;
    setTheme({ preset: "atelier", overrides: {} });
  };

  /* palette — the live chart colour system */
  const palette: string[] = resolved?.palette ?? THEME_PRESETS[presetId].preview.palette;
  const setPaletteAt = (index: number, hex: string) => {
    const next = [...palette];
    next[index] = hex;
    patchOverrides({ palette: next }, true);
  };

  /* background */
  const bgColor = overrides.background ?? resolved?.bg ?? "#F7F5EF";
  const gradientOn =
    overrides.gradientEnabled ?? Boolean(resolved?.bgGradient);
  const gradientStops: [string, string] =
    overrides.backgroundGradient ?? ["#FDEEE4", "#E8F3EC"];

  /* tidy to grid */
  const tidyToGrid = () => {
    const state = useDesignStore.getState();
    const pageNodes = doc
      ? state.doc?.pages[state.activePage]?.nodes ?? []
      : [];
    const patches = pageNodes
      .filter((n) => !n.hidden && !n.locked)
      .map((n) => ({
        node: n,
        patch: {
          id: n.id,
          x: Math.round(n.x / EDITOR_GRID) * EDITOR_GRID,
          y: Math.round(n.y / EDITOR_GRID) * EDITOR_GRID,
        } as { id: string; x: number; y: number },
      }))
      .filter(({ node, patch }) => patch.x !== node.x || patch.y !== node.y)
      .map(({ patch }) => patch);
    if (patches.length === 0) {
      toast.info("Already on the grid", {
        description: "Every element sits on an 8px line — nothing to tidy.",
      });
      return;
    }
    moveNodes(patches);
    toast.success(`Tidied ${patches.length} element${patches.length === 1 ? "" : "s"} to the grid`);
  };

  const customized = Object.keys(overrides).some((k) => {
    const v = (overrides as Record<string, unknown>)[k];
    return v !== undefined && v !== null && v !== false && !(Array.isArray(v) && v.length === 0);
  });

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      {/* the header */}
      <div className="border-b border-border px-3.5 pb-3 pt-4">
        <p className="eyebrow">Theme</p>
        <h3 className="mt-1.5 font-display text-[15px] font-semibold leading-none">
          The design studio
        </h3>
        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
          {resolved
            ? `Dressed in ${resolved.label}. The palette, type and frames of the whole board — restyled without touching a single number.`
            : "The house style — warm ivory, forest and champagne. Pick a design system below and the board is re-dressed instantly."}
        </p>
      </div>

      {/* the library */}
      <Section label="Theme library" hint="Professionally designed systems. One click re-dresses the board — data and calculations untouched.">
        <div className="grid grid-cols-2 gap-2">
          {THEME_LIBRARY_ORDER.map((id) => (
            <PresetCard
              key={id}
              def={THEME_PRESETS[id]}
              active={presetId === id && !customized}
              onPick={() => pickPreset(id)}
            />
          ))}
        </div>
        <div className="mt-1.5 flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 flex-1 gap-1.5 text-[10.5px] text-muted-foreground"
            onClick={resetToHouse}
            disabled={isHouseDefault(settings)}
          >
            <RotateCcw className="size-3" />
            House style
          </Button>
        </div>
      </Section>

      {/* one-click redesign */}
      <Section label="Redesign">
        <RedesignDialog
          trigger={
            <Button
              variant="outline"
              size="sm"
              className="h-8 w-full gap-1.5"
              disabled={!doc}
            >
              <Paintbrush className="size-3.5" />
              Redesign the board…
            </Button>
          }
        />
        <p className="text-[10px] leading-relaxed text-muted-foreground">
          Choose a visual style — the application restyles the dashboard
          without changing its underlying data, calculations or analytical
          meaning.
        </p>
      </Section>

      {/* design controls */}
      <Section label="Chart palette" hint="The colour system every series reads from, round-robin.">
        <div className="flex flex-wrap items-center gap-1.5">
          {palette.slice(0, 6).map((c, i) => (
            <ColorChip
              key={i}
              value={c}
              label={`Series colour ${i + 1}`}
              onChange={(hex) => setPaletteAt(i, hex)}
            />
          ))}
        </div>
        {customized ? (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 w-full gap-1.5 text-[10.5px] text-muted-foreground"
            onClick={resetToPreset}
          >
            <RotateCcw className="size-3" />
            Back to the preset
          </Button>
        ) : null}
      </Section>

      <Section label="Typography">
        <Row label="Headings" stacked>
          <select
            aria-label="Heading typeface"
            className="h-7 w-full rounded-md border border-border bg-background px-2 text-[11.5px]"
            value={overrides.displayFont ?? presetDisplayChoice(resolved)}
            onChange={(e) => patchOverrides({ displayFont: e.target.value as FontChoice }, true)}
          >
            {FONT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </Row>
        <Row label="Body" stacked>
          <select
            aria-label="Body typeface"
            className="h-7 w-full rounded-md border border-border bg-background px-2 text-[11.5px]"
            value={overrides.bodyFont ?? presetBodyChoice(resolved)}
            onChange={(e) => patchOverrides({ bodyFont: e.target.value as FontChoice }, true)}
          >
            {FONT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </Row>
        <SliderRow
          label="Text scale"
          value={Math.round((overrides.textScale ?? 1) * 100)}
          min={85}
          max={125}
          step={5}
          suffix="%"
          onChange={(v) => patchOverrides({ textScale: v / 100 })}
        />
        <SliderRow
          label="Chart label size"
          value={overrides.labelFontSize ?? resolved?.labelFontSize ?? 9.5}
          min={7}
          max={14}
          step={0.5}
          suffix="px"
          onChange={(v) => patchOverrides({ labelFontSize: v })}
        />
      </Section>

      <Section label="Background">
        <Row label="Paper colour" stacked>
          <div className="flex items-center gap-2">
            <ColorChip
              value={bgColor}
              label="Background colour"
              onChange={(hex) => patchOverrides({ background: hex }, true)}
            />
            <Input
              value={bgColor}
              onChange={(e) => {
                const v = e.target.value;
                if (!/^#[0-9a-fA-F]{0,8}$/.test(v)) return;
                // commit only whole, valid colours — partials wait politely
                if (v === "" ) patchOverrides({ background: null }, true);
                else if (validHex(v)) patchOverrides({ background: v }, true);
              }}
              aria-label="Background colour hex"
              className="h-7 flex-1 text-[11.5px]"
            />
          </div>
        </Row>
        <ToggleRow
          label="Gradient wash"
          checked={gradientOn}
          onChange={(v) => patchOverrides({ gradientEnabled: v }, true)}
        />
        {gradientOn ? (
          <div className="flex items-center gap-2">
            <ColorChip
              value={gradientStops[0]}
              label="Gradient start"
              onChange={(hex) =>
                patchOverrides({ backgroundGradient: [hex, gradientStops[1]] }, true)
              }
            />
            <span aria-hidden className="h-[2px] flex-1 rounded-full bg-gradient-to-r from-gold/40 to-transparent" />
            <ColorChip
              value={gradientStops[1]}
              label="Gradient end"
              onChange={(hex) =>
                patchOverrides({ backgroundGradient: [gradientStops[0], hex] }, true)
              }
            />
          </div>
        ) : null}
        {!doc ? (
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            The canvas remembers your choices — the next board is born in them.
          </p>
        ) : null}
      </Section>

      <Section label="Card frames">
        <SliderRow
          label="Corner radius"
          value={resolved?.radius ?? 6}
          min={0}
          max={24}
          suffix="px"
          onChange={(v) => patchOverrides({ cardRadius: v })}
        />
        <SliderRow
          label="Border width"
          value={resolved?.borderWidth ?? 1}
          min={0}
          max={3}
          suffix="px"
          onChange={(v) => patchOverrides({ cardBorderWidth: v })}
        />
        <Row label="Elevation" stacked>
          <div className="grid grid-cols-3 gap-1.5">
            {(["none", "subtle", "lifted"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => patchOverrides({ cardShadow: s }, true)}
                className={cn(
                  "rounded-md border px-2 py-1 text-[10px] capitalize transition-colors",
                  (resolved?.shadow ?? "subtle") === s
                    ? "border-gold/60 bg-gold-soft"
                    : "border-border text-muted-foreground hover:border-gold/40",
                )}
              >
                {s}
              </button>
            ))}
          </div>
        </Row>
        <SliderRow
          label="Card padding"
          value={resolved?.cardPadding ?? 16}
          min={4}
          max={32}
          suffix="px"
          onChange={(v) => patchOverrides({ cardPadding: v })}
        />
      </Section>

      <Section label="Spacing & grid">
        <SliderRow
          label="Card gap"
          value={resolved?.cardGap ?? 20}
          min={8}
          max={48}
          suffix="px"
          onChange={(v) => patchOverrides({ cardGap: v })}
        />
        <SliderRow
          label="Canvas margin"
          value={resolved?.canvasMargin ?? 32}
          min={16}
          max={96}
          suffix="px"
          onChange={(v) => patchOverrides({ canvasMargin: v })}
        />
        <ToggleRow
          label="Dot grid while editing"
          checked={designCanvas.showGrid}
          onChange={(v) =>
            doc
              ? setCanvas({ showGrid: v })
              : useEditorStore.getState().updateCanvas({ showGrid: v })
          }
        />
        <ToggleRow
          label="Snap elements to grid"
          checked={snapToGrid}
          onChange={setSnapToGrid}
        />
        {doc ? (
          <Button
            variant="outline"
            size="sm"
            className="h-7 w-full gap-1.5 text-[10.5px]"
            onClick={tidyToGrid}
          >
            <Paintbrush className="size-3" />
            Tidy this page to the grid
          </Button>
        ) : null}
      </Section>

      <DesignReview />

      <p className="px-3.5 pb-4 pt-3 text-center text-[9.5px] leading-relaxed text-muted-foreground/70">
        Themes are presentation only — bindings, measures, filters and
        calculations live in Properties, untouched by design.
      </p>
    </div>
  );
}

/* The preset's own font choice, for the selects' resting value. */
function presetDisplayChoice(resolved: ResolvedTheme | null): FontChoice {
  return resolved?.displayFontChoice ?? "display";
}
function presetBodyChoice(resolved: ResolvedTheme | null): FontChoice {
  return resolved?.bodyFontChoice ?? "sans";
}

/** Whole, valid css hex colours only — partials are still being typed. */
function validHex(v: string): boolean {
  return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v);
}
