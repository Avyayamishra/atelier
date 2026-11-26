"use client";

import {
  ArrowDownToLine,
  ArrowUpToLine,
  Copy,
  Eye,
  EyeOff,
  Group,
  Lock,
  LockOpen,
  Trash2,
  Ungroup,
} from "lucide-react";

import type { CanvasNode, ElementStyle, TextStyle } from "@/engines/editor/types";
import { DEFAULT_STYLE, STYLE_SWATCHES } from "@/engines/editor/types";
import { activeNodes, useDesignStore } from "@/stores/use-design-store";
import { frameCss, resolveColor } from "../node-content";
import { paperForCanvas } from "@/engines/theme/resolve";
import { useTheme } from "next-themes";
import {
  DraftInput,
  Row,
  Section,
  SliderRow,
  SwatchPicker,
  TinyIconButton,
  ToggleRow,
  type Swatch,
} from "./controls";
import { cn } from "@/lib/utils";

/**
 * ATELIER — SHARED PROPERTY SECTIONS
 *
 * Frame, position, layer order, grouping, the editorial "why" — the
 * sections every selected element shares, whatever its kind. Multiple
 * selections edit together, Canva-style.
 */

const SWATCHES: Swatch[] = STYLE_SWATCHES;

/* ------------------------------------------------------------------ *
 * Frame — background, border, radius, shadow, padding
 * ------------------------------------------------------------------ */

export function FrameSection({ nodes }: { nodes: CanvasNode[] }) {
  const updateNode = useDesignStore((s) => s.updateNode);
  const patchStyles = useDesignStore((s) => s.patchStyles);
  const canvas = useDesignStore((s) => s.canvas);
  const { resolvedTheme } = useTheme();
  const paper = paperForCanvas(canvas, resolvedTheme === "dark" ? "dark" : "light");

  const first = nodes[0];
  const style: ElementStyle = { ...DEFAULT_STYLE, ...first.style };
  const single = nodes.length === 1;

  const patchStyle = (patch: Partial<ElementStyle>) => {
    if (single) {
      updateNode(first.id, { style: { ...style, ...patch } });
    } else {
      patchStyles(
        nodes.map((n) => n.id),
        patch,
      );
    }
  };

  // a live preview chip of the frame
  const preview = frameCss(style, paper);

  return (
    <Section label="Frame">
      <Row label="Surface" stacked>
        <div className="flex items-center gap-2">
          <div
            aria-hidden
            className="h-7 w-7 shrink-0 rounded-md border"
            style={{ backgroundColor: preview.backgroundColor, borderColor: (preview.borderColor as string) ?? "transparent" }}
          />
          <SwatchPicker
            value={style.background}
            swatches={SWATCHES}
            allowPaper
            allowNone
            onChange={(v) => patchStyle({ background: v ?? "none" })}
          />
        </div>
      </Row>
      <Row label="Border">
        <div className="flex items-center gap-1.5">
          <DraftInput
            value={String(style.borderWidth ?? 1)}
            numeric
            ariaLabel="Border width"
            className="w-14"
            onChange={(v) => {
              const n = Math.max(0, Math.min(3, Number(v)));
              patchStyle({ borderWidth: Number.isFinite(n) ? n : 0 });
            }}
          />
          <SwatchPicker
            value={style.borderColor ?? "taupe"}
            swatches={SWATCHES}
            onChange={(v) => patchStyle({ borderColor: v })}
          />
        </div>
      </Row>
      <SliderRow
        label="Corner radius"
        value={style.radius ?? 6}
        min={0}
        max={20}
        onChange={(v) => patchStyle({ radius: v })}
        suffix="px"
      />
      <Row label="Shadow" stacked>
        <div className="flex items-center gap-1.5">
          {(["none", "subtle", "lifted"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => patchStyle({ shadow: s })}
              className={cn(
                "rounded-md border px-2 py-1 text-[10.5px] capitalize transition-colors",
                (style.shadow ?? "subtle") === s
                  ? "border-gold/60 bg-gold-soft text-foreground"
                  : "border-border text-muted-foreground hover:border-gold/40",
              )}
            >
              {s}
            </button>
          ))}
        </div>
      </Row>
      <SliderRow
        label="Inner padding"
        value={style.padding ?? 16}
        min={0}
        max={24}
        onChange={(v) => patchStyle({ padding: v })}
        suffix="px"
      />
    </Section>
  );
}

/* ------------------------------------------------------------------ *
 * Position & size
 * ------------------------------------------------------------------ */

export function PositionSection({ nodes }: { nodes: CanvasNode[] }) {
  const moveNodes = useDesignStore((s) => s.moveNodes);
  const geometryNodes = useDesignStore((s) => s.geometryNodes);
  const alignSelection = useDesignStore((s) => s.alignSelection);
  const selection = useDesignStore((s) => s.selection);
  const multi = nodes.length > 1;

  const setGeometry = (patch: Partial<{ x: number; y: number; width: number; height: number }>) => {
    for (const n of nodes) {
      const next = { x: n.x, y: n.y, width: n.width, height: n.height, ...patch };
      geometryNodes([{ id: n.id, ...next }]);
    }
  };

  return (
    <Section label={multi ? "Selection bounds" : "Position & size"}>
      <div className="grid grid-cols-2 gap-2">
        <Row label="X">
          <DraftInput
            value={String(Math.round(nodes[0].x))}
            numeric
            ariaLabel="X position"
            className="w-full"
            onChange={(v) => {
              const n = Number(v);
              if (Number.isFinite(n)) moveNodes(nodes.map((m) => ({ id: m.id, x: n, y: m.y })));
            }}
          />
        </Row>
        <Row label="Y">
          <DraftInput
            value={String(Math.round(nodes[0].y))}
            numeric
            ariaLabel="Y position"
            className="w-full"
            onChange={(v) => {
              const n = Number(v);
              if (Number.isFinite(n)) moveNodes(nodes.map((m) => ({ id: m.id, x: m.x, y: n })));
            }}
          />
        </Row>
      </div>
      {nodes.length === 1 ? (
        <div className="grid grid-cols-2 gap-2">
          <Row label="Width">
            <DraftInput
              value={String(Math.round(nodes[0].width))}
              numeric
              ariaLabel="Width"
              className="w-full"
              onChange={(v) => {
                const n = Number(v);
                if (Number.isFinite(n)) setGeometry({ width: Math.max(24, n) });
              }}
            />
          </Row>
          <Row label="Height">
            <DraftInput
              value={String(Math.round(nodes[0].height))}
              numeric
              ariaLabel="Height"
              className="w-full"
              onChange={(v) => {
                const n = Number(v);
                if (Number.isFinite(n)) setGeometry({ height: Math.max(24, n) });
              }}
            />
          </Row>
        </div>
      ) : null}
      {multi ? (
        <Row label="Align">
          <div className="flex items-center gap-1">
            {(
              [
                ["left", "Align left edges"],
                ["centerX", "Align centres horizontally"],
                ["right", "Align right edges"],
                ["top", "Align top edges"],
                ["centerY", "Align centres vertically"],
                ["bottom", "Align bottom edges"],
              ] as const
            ).map(([axis, label]) => (
              <TinyIconButton key={axis} onClick={() => alignSelection(axis)} label={label}>
                <span className="text-[10px] uppercase tracking-[0.06em]">{axis.replace(/[XY]/, "")}</span>
              </TinyIconButton>
            ))}
          </div>
        </Row>
      ) : null}
      <p className="text-[10px] text-muted-foreground/80">
        {selection.length} selected · arrow keys nudge · shift + arrows stride
      </p>
    </Section>
  );
}

/* ------------------------------------------------------------------ *
 * Layer actions
 * ------------------------------------------------------------------ */

export function LayerSection({ nodes }: { nodes: CanvasNode[] }) {
  const reorderSelection = useDesignStore((s) => s.reorderSelection);
  const groupSelection = useDesignStore((s) => s.groupSelection);
  const ungroupSelection = useDesignStore((s) => s.ungroupSelection);
  const toggleNodeLock = useDesignStore((s) => s.toggleNodeLock);
  const toggleNodeHidden = useDesignStore((s) => s.toggleNodeHidden);
  const duplicateSelection = useDesignStore((s) => s.duplicateSelection);
  const deleteSelection = useDesignStore((s) => s.deleteSelection);
  const doc = useDesignStore((s) => s.doc);
  const activePage = useDesignStore((s) => s.activePage);

  const hasGroups =
    doc &&
    activeNodes({ doc, activePage }).some((n) => n.groupId && nodes.some((m) => m.id === n.id));

  return (
    <Section label="Layer">
      <Row label="Order">
        <div className="flex items-center gap-1">
          <TinyIconButton onClick={() => reorderSelection("front")} label="Bring to front">
            <ArrowUpToLine className="size-3.5" />
          </TinyIconButton>
          <TinyIconButton onClick={() => reorderSelection("forward")} label="Bring forward">
            <ArrowUpToLine className="size-3.5 rotate-45" />
          </TinyIconButton>
          <TinyIconButton onClick={() => reorderSelection("backward")} label="Send backward">
            <ArrowDownToLine className="size-3.5 rotate-45" />
          </TinyIconButton>
          <TinyIconButton onClick={() => reorderSelection("back")} label="Send to back">
            <ArrowDownToLine className="size-3.5" />
          </TinyIconButton>
        </div>
      </Row>
      <Row label="Group">
        <div className="flex items-center gap-1">
          <TinyIconButton onClick={groupSelection} label="Group selection">
            <Group className="size-3.5" />
          </TinyIconButton>
          <TinyIconButton onClick={ungroupSelection} label="Ungroup" active={Boolean(hasGroups)}>
            <Ungroup className="size-3.5" />
          </TinyIconButton>
        </div>
      </Row>
      <Row label="State">
        <div className="flex items-center gap-1">
          <TinyIconButton
            onClick={() => nodes.forEach((n) => toggleNodeLock(n.id))}
            label={nodes[0].locked ? "Unlock" : "Lock"}
            active={nodes[0].locked}
          >
            {nodes[0].locked ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
          </TinyIconButton>
          <TinyIconButton
            onClick={() => nodes.forEach((n) => toggleNodeHidden(n.id))}
            label={nodes[0].hidden ? "Show" : "Hide"}
            active={nodes[0].hidden}
          >
            {nodes[0].hidden ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
          </TinyIconButton>
          <TinyIconButton onClick={duplicateSelection} label="Duplicate">
            <Copy className="size-3.5" />
          </TinyIconButton>
          <TinyIconButton
            onClick={deleteSelection}
            label="Delete"
            className="hover:text-destructive"
          >
            <Trash2 className="size-3.5" />
          </TinyIconButton>
        </div>
      </Row>
    </Section>
  );
}

/* ------------------------------------------------------------------ *
 * The editorial "why" — every element explains itself
 * ------------------------------------------------------------------ */

export function WhySection({ node }: { node: CanvasNode }) {
  const updateNode = useDesignStore((s) => s.updateNode);
  return (
    <Section
      label="Why this element"
      hint="The generator's account — editable, like everything else here."
      defaultOpen={false}
    >
      <Row stacked label="Rationale">
        <DraftInput
          value={node.rationale ?? ""}
          placeholder="Why this element exists…"
          ariaLabel="Rationale"
          className="w-full"
          maxLength={280}
          onChange={(v) => updateNode(node.id, { rationale: v })}
        />
      </Row>
      <Row stacked label="Question it answers">
        <DraftInput
          value={node.question ?? ""}
          placeholder="The question it answers…"
          ariaLabel="Question"
          className="w-full"
          maxLength={160}
          onChange={(v) => updateNode(node.id, { question: v })}
        />
      </Row>
    </Section>
  );
}

/* ------------------------------------------------------------------ *
 * Typography (text-ish elements)
 * ------------------------------------------------------------------ */

export function TypographySection({
  node,
  spec,
  apply,
}: {
  node: CanvasNode;
  spec: { style?: TextStyle };
  apply: (patch: { style?: TextStyle }) => void;
}) {
  const ts: TextStyle = spec.style ?? {};
  const set = (patch: Partial<TextStyle>) => apply({ style: { ...ts, ...patch } });
  return (
    <Section label="Typography">
      <Row label="Typeface" stacked>
        <div className="flex items-center gap-1.5">
          {(["display", "sans", "mono"] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => set({ fontFamily: f })}
              className={cn(
                "rounded-md border px-2.5 py-1 text-[10.5px] capitalize transition-colors",
                (ts.fontFamily ?? (node.kind === "title" ? "display" : "sans")) === f
                  ? "border-gold/60 bg-gold-soft"
                  : "border-border text-muted-foreground hover:border-gold/40",
              )}
            >
              {f === "display" ? "Serif" : f === "mono" ? "Mono" : "Sans"}
            </button>
          ))}
        </div>
      </Row>
      <SliderRow
        label="Size"
        value={ts.fontSize ?? (node.kind === "title" ? 30 : node.kind === "subtitle" ? 13.5 : 12.5)}
        min={8}
        max={64}
        step={0.5}
        onChange={(v) => set({ fontSize: v })}
        suffix="px"
      />
      <Row label="Weight" stacked>
        <div className="flex items-center gap-1.5">
          {[400, 500, 600, 700].map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => set({ fontWeight: w })}
              className={cn(
                "rounded-md border px-2 py-1 text-[10px] transition-colors",
                (ts.fontWeight ?? (node.kind === "title" ? 600 : 400)) === w
                  ? "border-gold/60 bg-gold-soft"
                  : "border-border text-muted-foreground hover:border-gold/40",
              )}
            >
              {w}
            </button>
          ))}
        </div>
      </Row>
      <Row label="Align" stacked>
        <div className="flex items-center gap-1.5">
          {(["left", "center", "right"] as const).map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => set({ align: a })}
              className={cn(
                "rounded-md border px-2.5 py-1 text-[10.5px] capitalize transition-colors",
                (ts.align ?? "left") === a
                  ? "border-gold/60 bg-gold-soft"
                  : "border-border text-muted-foreground hover:border-gold/40",
              )}
            >
              {a}
            </button>
          ))}
        </div>
      </Row>
      <Row label="Colour" stacked>
        <SwatchPicker
          value={ts.color ?? "ink"}
          swatches={SWATCHES}
          allowPaper
          onChange={(v) => set({ color: v })}
        />
      </Row>
      <ToggleRow
        label="Italic"
        checked={Boolean(ts.italic)}
        onChange={(v) => set({ italic: v })}
      />
      <ToggleRow
        label="Uppercase"
        checked={Boolean(ts.uppercase)}
        onChange={(v) => set({ uppercase: v })}
      />
    </Section>
  );
}

/** Resolved colour for previews. */
export { resolveColor };
