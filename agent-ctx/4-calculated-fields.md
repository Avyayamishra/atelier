# Task 4 (Phase 6) — Calculated Fields (formula dialog + panel section)

Agent: calculated-fields
Scope: two new files — `src/components/analytics/formula-dialog.tsx` and
`src/components/analytics/calculated-fields.tsx`. No existing file touched
(engine, store, controls, type-badge all consumed read-only; the sibling
`transform-studio.tsx` from task 5 was left alone).

## Public signatures

```tsx
// formula-dialog.tsx
export function FormulaDialog({ open, onOpenChange, datasetId, field }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  datasetId: string | null;
  field?: CalculatedField | null;   // null / undefined = authoring a new field
})

// calculated-fields.tsx
export function CalculatedFieldsSection({ datasetId }: { datasetId: string | null })
// renders nothing when datasetId is null; owns a FormulaDialog internally
// (local `editing` state; "New field" passes null, pencil passes the field).
```

Not mounted anywhere yet — a later agent wires the section into the data panel
(rhythm: `border-t border-border` header row with eyebrow + count, list of
`rounded-md border border-border/70 bg-card/50 px-3 py-2.5` cards, exactly like
the column studies in data-panel.tsx).

## What the dialog does

- Centered Dialog (`flex max-h-[92vh] flex-col gap-0 overflow-hidden p-0
  sm:max-w-2xl`), eyebrow "Calculated field", `font-display` title "A new
  measure" / the field's name, short description. Footer: Cancel + "Save field"
  (variant default, size sm, disabled while unsavable) + a quiet left hint that
  says WHY (name empty / name taken / findings / no dataset).
- **Name + kind**: `DraftInput` (max 60 chars); a two-button segmented control
  (role="radiogroup", arrow-key switchable) mapping "Measure (aggregate)" /
  "Column (per row)"; row context reveals a type select (number / text /
  true-false) via `ChoiceSelect`; numbers (either context) get a presentation
  select (auto/integer/decimal/currency/percent — "auto" stores an absent
  `presentation`). Default context "aggregate" for new fields.
- **Syntax-highlighted editor** — classic overlay: `relative h-36` wrapper,
  `pre[aria-hidden]` + transparent `textarea` both `absolute inset-0` with
  identical `px-3 py-2.5 font-mono text-[12.5px] leading-6
  whitespace-pre-wrap break-words` (pre also `m-0 overflow-hidden`), scroll-sync
  via `onScroll` mirroring scrollTop/Left. Textarea is the only focusable
  element: `text-transparent caret-foreground bg-transparent resize-none
  outline-none`, spellcheck/autocapitalize/autocorrect off, placeholder
  "SUM(Profit) / SUM(Sales) * 100". Highlighting from `parseFormula(source).tokens`
  (one parse feeds highlight AND underlines; gap text inserted between tokens).
  Function names classified by `lookupFunction(...).scope` (aggregate →
  champagne semibold; scalar → sage italic); bare identifiers that name a
  resolved column get the column colour; brackets/ops/commas muted.
- **Error underlines**: positioned `FormulaError.start/end` matched to tokens by
  overlap (`token.start < e.end && token.end > e.start` — verified the validator
  emits token-aligned ranges); the matched span gains
  `underline decoration-wavy decoration-destructive/70 underline-offset-4`
  while keeping its syntax colour. Null-position errors appear only in findings.
- **Autocomplete**: seed = `/[A-Za-z_][A-Za-z0-9_]*$/` over text before caret,
  refreshed on change + click (and closed on blur); popover anchored at a fixed
  spot under the editor (the sanctioned simple option), `role="listbox"`,
  max 7 functions + 6 columns ranked (startsWith < includes, functions before
  columns, then name). Rows: name in its highlight colour, one-line
  signature — description `text-[10px]`, category pill
  `bg-gold-soft text-gold-strong text-[9px] uppercase`. Keyboard: ArrowUp/Down
  cycle, Enter/Tab insert (preventDefault — textarea keeps focus, caret set
  through a `pendingCaret` ref applied in a post-render effect), Escape closes
  suggestions without closing the dialog (stopPropagation on the textarea +
  `DialogContent.onEscapeKeyDown` guard via a ref synced in an effect). Functions
  insert `NAME(` with the caret inside; columns/fields insert `[The Name]`.
  Column pool = `resolvedDataset(datasetId).columns` + other aggregate
  calculated fields (minus self) marked "calculated measure — reuse".
- **"f(x) Try:" chips** above the editor — the 4 hardcoded starters, click
  replaces the source (caret parked at end via pendingCaret).
- **Findings**: errors (destructive dot) + warnings (gold dot)
  `text-[11px] leading-relaxed`; empty + valid → "Valid — reads as" + a
  `→ {type}` gold chip; blank source → a quiet placeholder line.
- **Test bench** (collapsible `Section` "Test on the data"): aggregate →
  `runAggregateFormula(source, resolved.columns, resolved.rows)` formatted with
  `formatMetricValue`, caption "over N rows — folds all N rows on this device";
  row → `runRowFormula` over the first 8 rows, compact table of the first 4
  referenced columns (extracted from `[...]` refs + bare identifiers matching
  column names) + a gold-tinted `ƒ {name}` result column, caption
  "N of 8 rows read null" / "every row reads cleanly". Invalid formula → a quiet
  "resolve the findings" note. All memos recompute per keystroke.
- **Save gating**: dataset present + name + formula + no errors + no name
  collision (resolved columns ∪ calculatedFieldsOf minus self id). On save:
  `id` kept when editing else `field-${Date.now().toString(36)}`, aggregate type
  forced "number" (presentation kept), row type = chosen; `createdAt` kept when
  editing; `await saveCalculatedField` → sonner `toast.success("Field saved")`
  → `onOpenChange(false)`. Store handles the failure toast.

## Deviations from the task sheet (all deliberate)

1. **Token colours read through the theme's chart variables** instead of the
   literal hexes: `#A4863C`=var(--chart-2) champagne, `#7C9689`=var(--chart-3)
   sage, `#8F3A2D`=var(--chart-4) oxblood, `#5C5A4E`=var(--chart-5) taupe,
   `#1E3B2C`≈var(--primary) forest. The vars resolve to EXACTLY the mandated
   hexes in light mode while staying legible on dark `bg-card` (the brief's own
   rule: "never hard-coded colors" / dark mode through variables).
2. **`lex` is not re-exported from `@/engines/data`** (only from the formula
   sub-module), so highlighting uses `parseFormula(source).tokens` from the
   facade — the option the brief explicitly allows, parsed once and shared
   with underlining.
3. **Draft re-seeding** uses the render-phase adjustment pattern (guarded
   `setState` during render, keyed on `open:${field.id}`) rather than a
   `useEffect` — `react-hooks/set-state-in-effect` fails lint, and
   `DraftInput`/task-5 already establish render-phase sync as house practice.
4. **`ValidationContext.columns`** = resolved columns + other aggregate
   calculated fields (minus the edited field, so self-reference errors) —
   the validator's own doc ("base + calculated"). Note evaluation
   (`runAggregateFormula`) only resolves real columns, so a formula that
   references a calculated MEASURE validates but folds to null in the test
   bench ("—") — engine-truthful, flagged here so a later agent may resolve it
   at the compute layer if desired.
5. Autocomplete refresh listens to `onChange` + `onClick` only (not keyUp) —
   arrow-key caret moves don't reopen suggestions; Enter-while-open was
   consumed for insertion and re-triggering off keyUp raced the pendingCaret.
6. Aggregate test value formats via `formatMetricValue` (per spec), not the
   field's chosen presentation.

## Verification

- `bunx tsc --noEmit -p tsconfig.json` — clean.
- `bun run lint` — clean (first pass had a `react-hooks/refs` render-phase ref
  write and a `jsx-a11y` aria-expanded-on-textbox warning; fixed via effect-synced
  ref + `role="combobox"`).
- Engine surface smoke-tested live with bun: all six imports callable;
  53 catalogue entries; validator ranges are token-aligned
  (e.g. `Zzz` err 4-7 = ident token 4-7, `[Nope]` err 11-17 = column token
  11-17); `runAggregateFormula("SUM(Profit)", …)` → 6; `runRowFormula` → [2,4].
- `dev.log` tail healthy (component not mounted by any route yet, so runtime
  rests on the engine contract + the type-clean, lint-clean build).
