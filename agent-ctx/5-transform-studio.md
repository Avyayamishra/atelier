# Task 5 (Phase 6) — Transform Studio (the data-preparation sheet)

Agent: transform-studio
Scope: single new file — `src/components/analytics/transform-studio.tsx`. No existing
file touched (engine, stores, controls, data-table all consumed read-only).

## Public signature

```tsx
export function TransformStudio({ open, onOpenChange, datasetId }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  datasetId: string | null;
})
```

Not mounted anywhere yet — a later agent wires it into the workspace
(pass the active dataset id; open via a "Prepare" entry point).

## What it does

- Right `Sheet` (`w-[min(560px,92vw)] sm:max-w-2xl`, overflow-y-auto, p-0, gap-0)
  with eyebrow "Prepare" / `font-display` "The preparation room" / quiet description.
- **Draft model**: `steps` in local state, re-seeded from the dataset's persisted
  `transforms` whenever the sheet opens or retargets a dataset. Seeding uses the
  render-phase adjustment pattern (React docs; same as `DraftInput`'s external-value
  sync) because `react-hooks/set-state-in-effect` fails lint on the effect version.
- **Live preview**: `applyTransforms` folded INCREMENTALLY over the RAW record —
  `pipeline.states[i]` (input state of step i, feeding that card's column pickers),
  `pipeline.reports[i]` (per-step report line, aligned by index) and
  `pipeline.output` (final state → `DataTable` maxRows=8 showTypes, caption
  "First 8 rows of the prepared result"). Incremental folding of `[step]` per step
  is mathematically identical to one full fold (each step is pure) and gives the
  intermediate states in a single O(n) memo.
- Input/Output stat block at top (raw rows·columns → prepared rows·columns, gold
  arrow) + delta line ("2 rows removed · 1 column added").
- **Step cards**: ordinal 01, op kind label + small gold op icon, one-line human
  summary, inline editors, report line ("note — rows 4,998 · columns 9"), move
  up/down (disabled at ends) + remove icon buttons.
- **12 inline editors** built from `Row`/`ChoiceSelect`/`DraftInput`/`ToggleRow`:
  rename, retype, filter, dedupe (whole-row toggle + 3 key selects, `__none__`
  sentinel, union non-empty), fill-missing, calc-column (mono formula), split,
  merge, group-categories (top-6 values with "→ renamed to" inputs; optional
  "as new column" — empty means rename in place), pivot (measure = numeric
  columns of the previous state), unpivot (toggleable gold chips, ≥1 required),
  date-extract. New-name fields auto-uniquify on commit via `uniqueColumnName`
  against the step's input columns (rename excludes the column being renamed).
- **Add step**: 12-button grid (grid-cols-3 / sm:grid-cols-6), lucide icons
  (Type, Repeat, Filter, Copy, Paintbrush, FunctionSquare, Scissors, Merge,
  FolderInput, Table2, Columns3, CalendarClock), defaults from the current
  end-state per the task spec. Ids `t-${Date.now().toString(36)}-${seq}` with a
  module-level sequence (guaranteed unique even for same-millisecond adds).
- **Footer** (sticky bottom-0, bg-sidebar/95 backdrop-blur): "Nothing is written
  until applied." + Clear all steps (ghost, AlertDialog confirm when >0) +
  Apply (disabled when the draft JSON-equals the persisted pipeline; label
  "Apply N steps" / "Apply"; spinner while saving). On success:
  `saveTransforms(datasetId, steps)` → sonner toast → sheet closes.
- **Empty state**: quiet card (eyebrow "Twelve steps" + the spec's line) with the
  add grid right below — one click from empty to first step.
- Column pickers whose current value no longer exists in the input state show it
  as `name — missing` instead of silently dropping it.

## Deviations from the task sheet (all deliberate, all reasoned)

1. **`resolvedDataset` is not used.** Section 5's solution ("derive the baseline
   from the RAW dataset record… the draft pipeline is the ONLY pipeline applied —
   do exactly that") supersedes section 3's parenthetical ("first step options from
   `resolvedDataset`"): the engine resolves raw → transforms → calc-fields, so the
   pipeline only ever sees RAW columns; offering resolved columns to step pickers
   would author steps the engine must skip. Raw-baseline intermediate states match
   exactly what the engine folds.
2. **Draft seeding** uses render-phase adjustment instead of a `useEffect` — the
   project's lint (`react-hooks/set-state-in-effect`) rejects setState-in-effect,
   and `controls.tsx`'s `DraftInput` already establishes render-phase sync as the
   house pattern.
3. Step ids use a session counter instead of the array index ("ids LIKE …" — index
   collides when a step is removed and another added within the same millisecond).
4. `formatCompact` is unused on purpose: the report line's literal example is
   "rows 4,998 · columns 9", and pluralize already renders full numerals for the
   stat block — compact would show "5K" for 4,998. `pluralize` + `typeLabel` are used.
5. Report stat uses `toLocaleString()`; retype options/summaries use `typeLabel`
   (house formatter) rather than the spec's shorthand "True/False" → "True / False".
6. Preview section is hidden while the draft is empty (the empty state already
   communicates the pass-through; the data panel shows the raw ledger).

## Verification

- `bunx tsc --noEmit -p tsconfig.json` — clean (after filtering examples/skills).
- `bun run lint` — clean.
- `dev.log` tail — server healthy, page 200s (component not mounted yet, so no
  runtime path exercised; correctness rests on the engine contract + types).
