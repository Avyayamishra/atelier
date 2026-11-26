# Task 8b — Relational sample dataset + "import all worksheets" (import dialog)

Agent: import-relational-sample (Task 8b, Phase 8)
Files touched (ONLY these two, per task constraints):

1. `src/engines/data/sample.ts` — added `createRelationalSampleFiles(): File[]`
2. `src/components/import/import-dialog.tsx` — relational-sample invitation + worksheet fan-out button

## What was built

### 1. Relational sample (`sample.ts`, new section appended; `createSampleFile` untouched)

New fixed seed `RELATIONAL_SEED = 20250811`, same `lcg`/`round2`/`isoDate` helpers, one
sequential LCG stream consumed in fixed order → byte-identical output for the same "today".
No Math.random, no Date.now inside values (today only anchors the 120-day order window).

Schema / row counts (verified with a scratch bun script, then deleted):

| file | rows | notes |
|---|---|---|
| customers-sample.csv | 60 | C001..C060; Retail/Wholesale/VIP bands (60/25/15); 12-city fixed City→Region map (North/South/East/West/Central all present); JoinedDate 2022..2024; 60 distinct names (30 first × 29 last names, coprime lengths) |
| products-sample.csv | 12 | P01..P12, 3 per category (Ready-to-wear/Accessories/Footwear/Jewellery); UnitCost ≈ 38–60% of UnitPrice; some .5/.25/.75 prices to exercise 2-decimal discipline |
| orders-sample.csv | 400 | OrderID 10001..10400; Date = even sweep over last 120 days ending today + seeded jitter (all 120 distinct dates present); CustomerID/ProductID drawn from parent key spaces (0 FK violations); Channel via existing `CHANNELS` const; Units 1..10; DiscountPct 0/5/10/15/20/25 via bands (131 zero-discount orders) |
| payments-sample.csv | 431 | 400 one-per-order + 31 second installments (~60/40 split, parts sum EXACTLY to Units × UnitPrice × (1 − Discount/100) — 0 mismatches); PAY-1001..PAY-1431; Method Card/Cash/Transfer seeded; PaidDate = order date + 0..14 seeded days |

Join keys guaranteed by construction (ids drawn only from parent key spaces). orders→payments
is deliberately one-to-many (31 split orders) for the workspace-planner demo.
Formatting: comma delimiter, header row, ≤2 decimals, no thousands separators, ISO dates,
trailing newline. Return order: customers → products → orders → payments (dimension tables
first; the project-name default therefore lands on "customers-sample").

**Workaround to note:** `createRelationalSampleFiles` is NOT re-exported from the facade
`src/engines/data/index.ts` (line 162 only re-exports `createSampleFile`), and the facade was
outside my allowed edit set. The import dialog therefore imports it directly from
`"@/engines/data/sample"` — exactly the fallback the task sanctioned.

### 2. Import dialog (`import-dialog.tsx`)

**(a) Relational invitation** — empty/landing state (items.length === 0). The existing
single-sample link ("No file at hand? Explore a sample", tied to `importSample` /
`createSampleFile`) is untouched; it now sits inside a right-aligned two-link stack
(`flex flex-col items-center gap-1.5 sm:items-end`) together with the new quiet link
"Explore a relational sample — four connected tables" (lucide `Network`, same
gold underline-offset classes/voice) calling `addFiles(createRelationalSampleFiles())`.
The four files flow through the existing queue pump unchanged.

**(b) "Import all N worksheets"** — review step of the ACTIVE file. Computed just before
`confirmLabel`: `fanoutSheets` = sheetNames array when `active.status === "ready"` and
`diagnostics.sheetNames.length > 1` (CSV/single-sheet → null, button hidden). Rendered
immediately after the `SettingsControls` block in the "How this file is read" section,
right-aligned (`mt-2.5 flex justify-end`) under the Worksheet column idea: outline/sm
Button, lucide `Layers` icon, label `Import all {N} worksheets`, title
"Queue every worksheet as its own dataset". onClick removes the active item and pushes one
queued item per sheet (keys minted OUTSIDE the setItems updater, mirroring `addFiles`),
each with `settings: { sheetName, ...hasHeader carry-over }`; then clears activeKey so the
"active missing" fallback (`?? items[0]`) selects the first remaining item. The pump
re-parses each sheet sequentially; the engine names each dataset "File stem · SheetName";
the confirm flow already handles N ready items. Double-click is naturally guarded: the
button's host item disappears once replaced.

Cosmetic note (accepted, per the task's sketch): the N fan-out items share one `File`
object, so the header's total byte count double-counts the workbook size. Harmless.

## Verification

- `bunx tsc --noEmit 2>&1 | grep -v "examples/\|skills/"` → NO output (only pre-existing
  example/skill errors exist, untouched).
- `bun run lint` → clean (no output).
- Scratch bun script confirmed: determinism across calls, 0 FK violations, 431 payments
  (31 installments, ~60/40, exact sum to order total), 0..14-day paid lags, ISO dates,
  ≤2-decimal formatting, trailing newlines, `createSampleFile` untouched and still working.
- dev.log tail: no compile errors from these files.
