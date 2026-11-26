"use client";

import { useState } from "react";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  Calendar,
  CircleDot,
  FunctionSquare,
  Hash,
  MapPin,
  Type as TypeIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

/**
 * ATELIER — PROPERTIES CONTROLS
 *
 * The small, quiet instruments of the properties panel: sections,
 * labelled rows, field pickers wired to dataset columns, toggles,
 * swatches and sliders. Nothing here opens a modal — every control
 * works in place, Canva-style.
 */

/* ------------------------------------------------------------------ *
 * Sections & rows
 * ------------------------------------------------------------------ */

export function Section({
  label,
  children,
  defaultOpen = true,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
  hint?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="border-b border-border last:border-b-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-3.5 py-2.5 text-left transition-colors hover:bg-accent/50"
        aria-expanded={open}
      >
        <span className="text-[9.5px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          {label}
        </span>
        <span
          aria-hidden
          className={cn(
            "text-[10px] text-muted-foreground transition-transform duration-200 ease-luxe",
            open ? "rotate-90" : "rotate-0",
          )}
        >
          ▸
        </span>
      </button>
      {open ? (
        <div className="space-y-2.5 px-3.5 pb-3.5 pt-0.5">
          {hint ? <p className="text-[10.5px] leading-relaxed text-muted-foreground">{hint}</p> : null}
          {children}
        </div>
      ) : null}
    </section>
  );
}

export function Row({
  label,
  children,
  stacked = false,
}: {
  label?: string;
  children: React.ReactNode;
  stacked?: boolean;
}) {
  if (!label) return <div className="flex items-center gap-2">{children}</div>;
  if (stacked) {
    return (
      <div className="space-y-1.5">
        <Label className="text-[10.5px] font-medium text-muted-foreground">{label}</Label>
        {children}
      </div>
    );
  }
  return (
    <div className="flex items-center justify-between gap-2">
      <Label className="shrink-0 text-[10.5px] font-medium text-muted-foreground">{label}</Label>
      <div className="flex min-w-0 flex-1 justify-end">{children}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Selects
 * ------------------------------------------------------------------ */

export interface LabeledOption {
  value: string;
  label: string;
}

export function ChoiceSelect({
  value,
  options,
  onChange,
  placeholder,
  ariaLabel,
  className,
}: {
  value: string | null | undefined;
  options: LabeledOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <Select value={value ?? ""} onValueChange={onChange}>
      <SelectTrigger
        size="sm"
        aria-label={ariaLabel ?? placeholder}
        className={cn("h-7 w-full max-w-[190px] text-[11.5px]", className)}
      >
        <SelectValue placeholder={placeholder ?? "Choose…"} />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {options.map((opt) => (
            <SelectItem key={opt.value} value={opt.value} className="text-[11.5px]">
              {opt.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

export interface ColumnOption {
  name: string;
  type: string;
  role?: string;
  presentation?: string;
  /** phase 6 — a calculated field (shows the ƒ mark and its own group) */
  calculated?: boolean;
}

const ROLE_ICONS: Record<string, typeof Hash> = {
  measure: Hash,
  dimension: TypeIcon,
  date: Calendar,
  geography: MapPin,
  identifier: Hash,
  flag: CircleDot,
  calculated: FunctionSquare,
};

/** The field picker — columns grouped by their semantic role. */
export function FieldSelect({
  value,
  columns,
  onChange,
  placeholder,
  ariaLabel,
  includeNone = false,
  noneLabel = "None",
}: {
  value: string | null | undefined;
  columns: ColumnOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  includeNone?: boolean;
  noneLabel?: string;
}) {
  const groups: { role: string; title: string }[] = [
    { role: "measure", title: "Measures" },
    { role: "dimension", title: "Dimensions" },
    { role: "geography", title: "Geography" },
    { role: "date", title: "Dates" },
    { role: "calculated", title: "Calculated" },
  ];
  const known = new Set(groups.map((g) => g.role));
  const rest = columns.filter((c) => !known.has(c.role ?? ""));

  return (
    <Select value={value ?? (includeNone ? "__none__" : "")} onValueChange={onChange}>
      <SelectTrigger
        size="sm"
        aria-label={ariaLabel ?? placeholder}
        className="h-7 w-full max-w-[190px] text-[11.5px]"
      >
        <SelectValue placeholder={placeholder ?? "Choose a field…"} />
      </SelectTrigger>
      <SelectContent>
        {includeNone ? (
          <SelectItem value="__none__" className="text-[11.5px] text-muted-foreground">
            {noneLabel}
          </SelectItem>
        ) : null}
        {groups.map((group) => {
          const members = columns.filter((c) => c.role === group.role);
          if (members.length === 0) return null;
          return (
            <SelectGroup key={group.role}>
              <SelectLabel className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                {group.title}
              </SelectLabel>
              {members.map((c) => (
                <SelectItem key={c.name} value={c.name} className="text-[11.5px]">
                  <ColumnChip column={c} />
                </SelectItem>
              ))}
            </SelectGroup>
          );
        })}
        {rest.length > 0 ? (
          <SelectGroup>
            <SelectLabel className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Other columns
            </SelectLabel>
            {rest.map((c) => (
              <SelectItem key={c.name} value={c.name} className="text-[11.5px]">
                <ColumnChip column={c} />
              </SelectItem>
            ))}
          </SelectGroup>
        ) : null}
      </SelectContent>
    </Select>
  );
}

export function ColumnChip({ column }: { column: ColumnOption }) {
  const Icon = ROLE_ICONS[column.role ?? ""] ?? TypeIcon;
  return (
    <span className="inline-flex items-center gap-1 truncate text-[11px]">
      <Icon
        className={cn("size-3 shrink-0", column.calculated ? "text-gold-strong" : "text-muted-foreground")}
        aria-hidden
      />
      {column.name}
    </span>
  );
}

/* ------------------------------------------------------------------ *
 * Text & number inputs (drafted, committed on blur / Enter)
 * ------------------------------------------------------------------ */

export function DraftInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  numeric = false,
  className,
  maxLength,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  numeric?: boolean;
  className?: string;
  maxLength?: number;
}) {
  const [draft, setDraft] = useState(value);
  const [committed, setCommitted] = useState(value);
  const [editing, setEditing] = useState(false);
  // Render-phase adjustment: when the committed value changes from outside
  // while the field is not being edited, the draft follows. (React docs.)
  if (value !== committed) {
    setCommitted(value);
    if (!editing) setDraft(value);
  }
  return (
    <Input
      value={draft}
      type={numeric ? "number" : "text"}
      inputMode={numeric ? "decimal" : undefined}
      maxLength={maxLength}
      placeholder={placeholder}
      aria-label={ariaLabel ?? placeholder}
      className={cn("h-7 text-[11.5px]", className)}
      onFocus={() => setEditing(true)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        setEditing(false);
        if (draft !== value) onChange(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

/* ------------------------------------------------------------------ *
 * Toggle & slider
 * ------------------------------------------------------------------ */

export function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between">
      <Label className="text-[10.5px] font-medium text-muted-foreground">{label}</Label>
      <Switch checked={checked} onCheckedChange={onChange} className="scale-90" />
    </div>
  );
}

export function SliderRow({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  suffix,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  suffix?: string;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <Label className="text-[10.5px] font-medium text-muted-foreground">{label}</Label>
        <span className="text-[10.5px] tabular text-muted-foreground">
          {value}
          {suffix ?? ""}
        </span>
      </div>
      <Slider
        value={[value]}
        min={min}
        max={max}
        step={step}
        onValueChange={(v) => onChange(v[0] ?? min)}
        className="py-1"
      />
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Swatches
 * ------------------------------------------------------------------ */

export interface Swatch {
  id: string;
  label: string;
  value: string;
}

export function SwatchPicker({
  value,
  swatches,
  onChange,
  allowNone,
  allowPaper,
}: {
  value: string | null | undefined;
  swatches: Swatch[];
  onChange: (v: string | null) => void;
  allowNone?: boolean;
  allowPaper?: boolean;
}) {
  const current = value ?? "paper";
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {allowPaper ? (
        <button
          type="button"
          aria-label="Card surface"
          title="Card surface"
          onClick={() => onChange("paper")}
          className={cn(
            "size-6 rounded-md border shadow-sm transition-transform hover:scale-110",
            current === "paper" ? "border-gold ring-1 ring-gold" : "border-border",
          )}
          style={{ backgroundColor: "var(--card)" }}
        />
      ) : null}
      {allowNone ? (
        <button
          type="button"
          aria-label="Transparent"
          title="Transparent"
          onClick={() => onChange(null)}
          className={cn(
            "flex size-6 items-center justify-center rounded-md border transition-transform hover:scale-110",
            current === "none" ? "border-gold ring-1 ring-gold" : "border-border",
          )}
        >
          <span className="h-px w-3.5 rotate-45 bg-destructive/70" aria-hidden />
        </button>
      ) : null}
      {swatches.map((s) => (
        <button
          key={s.id}
          type="button"
          aria-label={s.label}
          title={s.label}
          onClick={() => onChange(s.id)}
          className={cn(
            "size-6 rounded-md border border-border shadow-sm transition-transform hover:scale-110",
            current === s.id && "ring-1 ring-gold ring-offset-1",
          )}
          style={{ backgroundColor: s.value }}
        />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Icon button row (alignment &c.)
 * ------------------------------------------------------------------ */

export function IconRow({
  children,
  label,
}: {
  children: React.ReactNode;
  label?: string;
}) {
  return (
    <div className="space-y-1.5">
      {label ? <Label className="text-[10.5px] font-medium text-muted-foreground">{label}</Label> : null}
      <div className="flex items-center gap-1">{children}</div>
    </div>
  );
}

export function TinyIconButton({
  onClick,
  label,
  active,
  className,
  children,
}: {
  onClick: () => void;
  label: string;
  active?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        "size-7 rounded-md text-muted-foreground hover:text-foreground",
        active && "bg-accent text-foreground",
        className,
      )}
    >
      {children}
    </Button>
  );
}

export const ALIGN_ICONS = {
  left: AlignStartHorizontal,
  centerX: AlignCenterHorizontal,
  right: AlignEndHorizontal,
  top: AlignStartVertical,
  centerY: AlignCenterVertical,
  bottom: AlignEndVertical,
} as const;

export function AlignButton({
  axis,
  label,
  onClick,
}: {
  axis: keyof typeof ALIGN_ICONS;
  label: string;
  onClick: () => void;
}) {
  const Icon = ALIGN_ICONS[axis];
  return (
    <TinyIconButton onClick={onClick} label={label}>
      <Icon className="size-3.5" />
    </TinyIconButton>
  );
}
