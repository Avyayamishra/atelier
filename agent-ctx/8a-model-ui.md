# Task 8a (Phase 8) — The visual relationship editor (Model panel + dialogs)

Agent: model-ui
Scope: four NEW files under `src/components/model/`, plus the two sanctioned small edits
(`workspace/rail.tsx`, `workspace/workspace-view.tsx`). No store/engine/lib file touched —
`useEditorStore`, `@/engines/data` and `@/lib/projects/*` were consumed read-only.

## Files

1. `src/components/model/model-panel.tsx` — the "Model" tool's panel (The model room)
2. `src/components/model/relationship-dialog.tsx` — create/edit one edge (`sm:max-w-md`)
3. `src/components/model/join-dialog.tsx` — join preview + blend creation (`sm:max-w-2xl`)
4. `src/components/model/union-dialog.tsx` — union preview + creation (`sm:max-w-xl`)
5. `rail.tsx` — `Waypoints` icon + `{ id: "model" }` in BASE_TOOLS (exact spec form)
6. `workspace-view.tsx` — `import { ModelPanel }` + `panel === "model"` branch in panelNode

## Panel anatomy (top → bottom)

- Header: eyebrow "Model" / `font-display` "The model room".
- **Toolbar** (`px-2 py-2.5`, wraps): "Detect keys" (KeyRound; `Loader2` spin while
  `modelDetecting`), "Connect…" (Link2 → RelationshipDialog create mode), "Union…" (Layers →
  UnionDialog), "Workspace" (Combine, `variant="default"` — the primary feel; spinner while
  awaiting `createUnifiedWorkspace`, toasts come from the store). All disabled under 2 datasets.
- **Graph canvas** `h-[320px] lg:h-[380px]`, `overflow-hidden rounded-md border bg-card/40`:
  - **SVG layer** (`absolute inset-0 z-0 pointer-events-none`): per relationship a 1.5px
    `stroke-gold/60` cubic bezier between node CENTRES (fixed node footprint 140×48), endpoint
    dots (`fill-gold/70`), plus a 12px `stroke="transparent"` hit path with
    `style={{ pointerEvents: "stroke" }}` + `cursor-pointer` drawn last → click opens
    RelationshipDialog EDIT mode. (Tailwind has no `pointer-events-stroke` utility, hence the
    inline style on the hit path — the visual layer keeps the class.)
  - **Cardinality labels**: real `<button>`s at the bezier midpoint (the control points are
    symmetric so t=0.5 = average of endpoints): glyphs "1—1", "1—*", "*—1", "*—*" (left side
    first per the stored `cardinality`), gold-styled, keyboard reachable → edit mode.
  - **Node chips** z-20: 140×48 cards, `cursor-grab active:cursor-grabbing touch-none`,
    FileSpreadsheet (csv/xlsx) vs Combine + `border-dashed border-gold/50` (derived), name
    `truncate text-[11.5px]`, meta `${pluralize(rowCount,"row")} · ${cols} cols`; active
    dataset gets gold left-edge marker + ring; click selects it (`setActiveDataset`) — drag
    does not fight the click.
  - **Positions**: `modelLayout[id]` first; missing → spec auto-grid
    (`x = col*150+12, y = row*84+12`, col=index%2) over the ordered list
    (base tables first, blends after). Positions live in a local `layout` state merged via
    guarded render-phase adjustment (`layoutKey = ids + JSON(modelLayout)`; effect-based
    setState is lint-forbidden here) — prev(local drag) wins over saved, saved wins over auto.
  - **Dragging**: `onPointerDown` (button 0) attaches window `pointermove/pointerup`
    closures; deltas are computed from the ORIGINAL position (no functional-setState needed);
    clamped to `[0, canvasWidth−140] × [0, canvasHeight−48]` from a one-shot
    `getBoundingClientRect()`; live updates go through `layoutRef` (event-handler context —
    render-phase ref writes trip `react-hooks/refs`, hence a `useEffect` re-sync) and
    `setLayout(next)`; `pointerup` persists ALL positions via `saveModelLayout({...ref})`.
- **Candidates review** (only after a detect run): rows with `Checkbox` (all checked by
  default) inside `<label htmlFor>` (button-based checkbox is labelable → the whole row
  toggles), line `Orders.CustomerID → Customers.CustomerID · many-to-one · 96% match ·
  60 of 60 values` (dataset name muted, field foreground); footer "Apply N relationships"
  (primary) + "Dismiss". Dedupe against existing edges with the store's orientation-agnostic
  pair key (`[leftId, leftField, rightId, rightField].sort().join("→")`); merge = existing +
  additions, never drops saved edges. Notice-only outcomes ("no keys detected" / "every key
  already on the model") render a quiet line + dismiss.
- **Relationships ledger**: row = clickable summary (edit), cardinality pill, match % (or
  "detected"/"by hand"), and two ghost icon buttons — Combine ("Blend" → JoinDialog pre-filled
  from the edge) and Pencil (edit).
- **Blends section**: derived datasets with `ds.sourceName` lineage line (recipe summary from
  the store), hover-revealed X (→ `removeDataset`, spinner while awaiting) — data-panel styling.
- Empty states: <2 datasets → "Add another table to begin relating them."; ≥2 + no edges +
  no review → "No relationships yet — detect the keys…". Pinned footer line
  "Blends recompute when their tables change." (outside the scroll body).

## RelationshipDialog

- Props `{ open, onOpenChange, relationship }`; edit mode keeps `id`/`detected`/`createdAt`
  (matchRate refreshes from a live hint when the pair is verified, else keeps the old value;
  create defaults to `many-to-one` + `detected: false` when no hint matches).
- Two dataset Selects + two field Selects (`ChoiceSelect` from the house controls, w-full);
  switching a dataset resets that side's field; same-table guard shows a quiet line and
  blocks save.
- **Live hints**: `detectRelationshipCandidates([leftGrid, rightGrid])` memoized over the
  two `resolvedDataset` records (stable thanks to the engine's fingerprint cache) → top 6,
  each `leftField ↔ rightField` + `% match · cardinality · leftDistinct of rightDistinct values`;
  first (best confidence) row gets `border-gold/60`, the row matching the CURRENT pair gets
  `border-gold bg-gold-soft/40`. Clicking a hint maps its orientation onto the dialog's
  current left/right tables (a candidate's "left" may be the dialog's right).
- Cardinality line shows hint cardinality + match %, else "unverified — read as many-to-one".
- Save dedupes orientation-agnostically (filter same-pair, append); success toast + close.
  Edit mode adds a destructive "Remove edge" (filters by id, applies, closes).

## JoinDialog

- Props pre-fill from an edge's Blend button; seeding on open is render-phase with props
  read at open time. Defaults: first non-derived dataset as fact, next distinct as joined;
  pre-filled fields validated against the RESOLVED column set.
- Join type = the formula-dialog segmented control (`role="radiogroup"`, gold active state,
  ArrowLeft/Right keys) with the spec's one-line helps under it; default Left.
- "Skip the duplicate key column" Switch (default ON) + hint.
- Live `computeJoin(...)` memo (try/catch): stats block (result rows/columns, fact+joined
  rows, matched %, unmatched counts, fan-out warnings in `text-gold-strong`), `DataTable`
  maxRows 8, caption with the qualified-clash note when `sources` shows renamed right columns.
  Engine refusals (missing field / row cap) render in the import-dialog-style
  `role="alert"` destructive block and disable Create.
- Name: `DraftInput` seeded with `${base} × ${right}`, follows selection changes until the
  user commits their own value (touched flag; empty commit → store falls back to `blendName`).
- "Create blended dataset" → `createDerivedDataset({kind:"join", baseDatasetId, hops:[…]},
  name?)`; closes on a non-null record (store owns the toasts).

## UnionDialog

- Ordered `selected: string[]` (array, not a Set) with checkbox rows (`label htmlFor` wrap,
  `#position` order badge for ticked tables); <2 ticked disables Create with a quiet hint.
- Preview: `computeUnion(resolvedGrids)` in a try/catch → per-part line
  (`name — N rows · +N columns · N absent (null cells)`), totals line, `DataTable` maxRows 6;
  row-cap refusals hit the same alert block.
- Name defaults via `blendName({kind:"union",datasetIds}, nameOf)` (engine helper).
- Create → `createDerivedDataset({kind:"union",datasetIds}, name?)`, close on success.

## Workarounds / notes for the next agent

- **Auto-grid vs narrow panel**: the spec formula (`col*150+12`) assumes the lg (320px)
  panel; on the 288px mobile panel a right-column node can overflow the canvas by ~30px —
  kept the literal formula (nodes are `overflow-hidden`-clipped and instantly draggable into
  bounds, which clamps to the measured canvas) rather than silently deviating from spec.
- **`pointer-events-stroke`** is not a Tailwind 4 utility — the hit path uses an inline
  `style={{ pointerEvents: "stroke" }}` (the SVG root carries `pointer-events-none`).
- Dialog state is seeded with guarded render-phase adjustments (the repo's DraftInput /
  transform-studio pattern) because the lint config rejects setState-in-effect.
- Both preview memos type their results as discriminated unions
  (`{result; error:null} | {result:null; error:string}`) — TS won't narrow a truthiness check
  on `error`, so the JSX compares `error === null` / uses pre-narrowed locals.
- Success toasts were added where the store only toasts failures (relationship save/remove);
  the blend dialogs rely on the store's own toasts.
- No engine/store gaps found otherwise — every promised API existed as specified.

## Verification

- `bunx tsc --noEmit` (excluding examples/skills): **clean**.
- `bun run lint`: **clean** (the only new rule hit — render-phase ref write — was refactored
  away before the final run).
- Dev server log shows successful compiles of all five files; no runtime errors logged.
