"use client";

import { Plus, Trash2, X } from "lucide-react";
import { useTheme } from "next-themes";

import type {
  CanvasNode,
  ChartBinding,
  ChartConfig,
  ChartConditionalRule,
  ChartRefLine,
  FilterBinding,
} from "@/engines/editor/types";
import { DEFAULT_CHART_CONFIG, STYLE_SWATCHES } from "@/engines/editor/types";
import type { ChartNodeSpec } from "@/engines/viz/types";
import { chartAxisDefaults } from "@/engines/viz/chart-options";
import { chartBindingComplete, computeFilterValues } from "@/engines/viz/compute";
import { TABLE_CALC_OPTIONS, tableCalcLabel, type TableCalcKind } from "@/engines/viz/table-calc";
import type { DatasetRecord } from "@/lib/projects/types";
import { useDesignStore } from "@/stores/use-design-store";
import { paperForCanvas } from "@/engines/theme/resolve";
import {
  ChoiceSelect,
  ColumnChip,
  DraftInput,
  FieldSelect,
  Row,
  Section,
  SliderRow,
  SwatchPicker,
  TinyIconButton,
  ToggleRow,
  type ColumnOption,
  type LabeledOption,
  type Swatch,
} from "./controls";
import { cn } from "@/lib/utils";

/**
 * ATELIER — CHART PROPERTIES
 *
 * The chart's full wardrobe: the kind of chart (nine, switched in place),
 * the wiring (dimension, one measure or several, the colour split, the
 * scatter's size encoding), the ordering — then the dressing, every
 * control in place: series colours, kind styling, axes, legend and
 * tooltip, annotations, conditional colour, typography.
 */

const KIND_OPTIONS: { value: ChartBinding["chartKind"]; label: string; hint: string }[] = [
  { value: "bar", label: "Bar", hint: "Compare a few categories" },
  { value: "line", label: "Line", hint: "Follow a trend over time" },
  { value: "area", label: "Area", hint: "Trend with filled volume" },
  { value: "pie", label: "Pie", hint: "Share of a whole" },
  { value: "donut", label: "Donut", hint: "Share with a quiet centre" },
  { value: "hbar", label: "Ranking", hint: "Top-N horizontal bars" },
  { value: "scatter", label: "Scatter", hint: "Two measures, correlated" },
  { value: "heatmap", label: "Heatmap", hint: "Two dimensions, one intensity" },
  { value: "treemap", label: "Treemap", hint: "Hierarchy by share" },
];

const AGG_OPTIONS: LabeledOption[] = [
  { value: "sum", label: "Sum" },
  { value: "avg", label: "Average" },
  { value: "count", label: "Count rows" },
  { value: "count-distinct", label: "Count distinct" },
  { value: "min", label: "Minimum" },
  { value: "max", label: "Maximum" },
  { value: "median", label: "Median" },
  { value: "stddev", label: "Std deviation" },
  { value: "variance", label: "Variance" },
  { value: "percentile", label: "Percentile" },
];

const PERCENTILE_OPTIONS: LabeledOption[] = [
  { value: "10", label: "P10" },
  { value: "25", label: "P25" },
  { value: "50", label: "P50" },
  { value: "75", label: "P75" },
  { value: "90", label: "P90" },
  { value: "95", label: "P95" },
];

const TABLE_CALC_CHOICES: LabeledOption[] = TABLE_CALC_OPTIONS.filter(
  (opt) => opt.value !== "none",
).map((opt) => ({ value: opt.value, label: opt.label }));

const GRAIN_OPTIONS: LabeledOption[] = [
  { value: "day", label: "Daily" },
  { value: "week", label: "Weekly" },
  { value: "month", label: "Monthly" },
  { value: "quarter", label: "Quarterly" },
  { value: "year", label: "Yearly" },
];

const SORT_OPTIONS: LabeledOption[] = [
  { value: "value-desc", label: "Largest first" },
  { value: "value-asc", label: "Smallest first" },
  { value: "label-asc", label: "By label" },
  { value: "none", label: "As encountered" },
];

const ORIENTATION_OPTIONS: LabeledOption[] = [
  { value: "vertical", label: "Vertical" },
  { value: "horizontal", label: "Horizontal" },
];

const BAR_LABEL_OPTIONS: LabeledOption[] = [
  { value: "outside", label: "Outside" },
  { value: "inside", label: "Inside" },
  { value: "none", label: "None" },
];

const SLICE_LABEL_OPTIONS: LabeledOption[] = [
  { value: "none", label: "None" },
  { value: "outside", label: "Outside" },
  { value: "inside", label: "Inside" },
];

const AXIS_DECIMALS_OPTIONS: LabeledOption[] = [
  { value: "auto", label: "Auto" },
  { value: "0", label: "0" },
  { value: "1", label: "1" },
  { value: "2", label: "2" },
];

const LEGEND_POSITION_OPTIONS: LabeledOption[] = [
  { value: "none", label: "None" },
  { value: "top", label: "Top" },
  { value: "bottom", label: "Bottom" },
];

const TOOLTIP_MODE_OPTIONS: LabeledOption[] = [
  { value: "crosshair", label: "Crosshair" },
  { value: "follow", label: "Follow" },
  { value: "none", label: "None" },
];

const REF_LINE_AXIS_OPTIONS: LabeledOption[] = [
  { value: "left", label: "Left axis" },
  { value: "right", label: "Right axis" },
];

const CONDITION_DIRECTION_OPTIONS: LabeledOption[] = [
  { value: "above", label: "Above" },
  { value: "below", label: "Below" },
];

const TYPEFACE_OPTIONS: LabeledOption[] = [
  { value: "sans", label: "Sans" },
  { value: "display", label: "Editorial serif" },
];

/** The house palette, offered to every series and rule. */
const SWATCHES: Swatch[] = STYLE_SWATCHES;

export function ChartProperties({
  node,
  datasets,
  columnsFor,
}: {
  node: CanvasNode;
  datasets: DatasetRecord[];
  columnsFor: (ds: DatasetRecord) => ColumnOption[];
}) {
  const updateNode = useDesignStore((s) => s.updateNode);
  const { resolvedTheme } = useTheme();
  const canvas = useDesignStore((s) => s.canvas);
  const paper = paperForCanvas(canvas, resolvedTheme === "dark" ? "dark" : "light");

  const binding = (node.binding as ChartBinding | null) ?? null;
  const spec = node.spec as ChartNodeSpec;
  /** the stored presentation config; every control reads through `cfg` below */
  const config: ChartConfig = spec.config ?? {};
  const cfg: ChartConfig = { ...DEFAULT_CHART_CONFIG, ...config };
  const ds = datasets.find((d) => d.id === binding?.datasetId) ?? null;
  const columns = ds ? columnsFor(ds) : [];
  const dates = columns.filter((c) => c.role === "date");
  const dimensionIsDate =
    ds && binding?.dimension
      ? ds.columns.some((c) => c.name === binding.dimension && c.type === "date")
      : false;

  /** phase 7 — the chart's private filter: the field it reads, the values
   *  it offers, and the values currently held in the fold */
  const localFilterField = binding?.localFilter?.field ?? "";
  const localFilterSelected = binding?.localFilter?.values ?? [];
  const localFilterValues =
    ds && localFilterField
      ? computeFilterValues(ds, { datasetId: ds.id, field: localFilterField } as FilterBinding)
      : [];

  const setBinding = (patch: Partial<ChartBinding>) => {
    if (!binding) return;
    updateNode(node.id, { binding: { ...binding, ...patch } });
  };

  /** presentation patches land on the spec's config — defaults first, so every read is stable */
  const setConfig = (patch: Partial<ChartConfig>) => {
    updateNode(node.id, {
      spec: { ...spec, config: { ...DEFAULT_CHART_CONFIG, ...config, ...patch } },
    });
  };

  /** a config patch that may also touch the binding (the back-compat gates) — one history entry */
  const setConfigAndBinding = (
    configPatch: Partial<ChartConfig>,
    bindingPatch?: Partial<ChartBinding>,
  ) => {
    if (!binding) return;
    updateNode(node.id, {
      ...(bindingPatch ? { binding: { ...binding, ...bindingPatch } } : {}),
      spec: { ...spec, config: { ...DEFAULT_CHART_CONFIG, ...config, ...configPatch } },
    });
  };

  if (!binding) {
    return (
      <Section label="Data" hint="This chart shows its generated snapshot. Bind it below to edit it live.">
        <Row label="Dataset" stacked>
          <ChoiceSelect
            value=""
            options={datasets.map((d) => ({ value: d.id, label: d.name }))}
            placeholder="Choose a dataset…"
            ariaLabel="Dataset"
            onChange={(v) => {
              const target = datasets.find((d) => d.id === v) ?? null;
              if (!target) return;
              const cols = columnsFor(target);
              const measure = cols.find((c) => c.role === "measure")?.name ?? null;
              const date = cols.find((c) => c.role === "date")?.name ?? null;
              const category = cols.find((c) => c.role === "dimension" || c.role === "geography")?.name ?? null;
              const dimension = date ?? category;
              updateNode(node.id, {
                binding: {
                  datasetId: v,
                  chartKind: "bar",
                  dimension,
                  dimension2: null,
                  dateGrain: dimension === date ? "month" : null,
                  measure,
                  agg: "sum",
                  sort: dimension === date ? "label-asc" : "value-desc",
                } satisfies ChartBinding,
              });
            }}
          />
        </Row>
      </Section>
    );
  }

  const kind = binding.chartKind;

  /* ---- which sections this kind carries ---- */
  const seriesKind = kind === "bar" || kind === "line" || kind === "area" || kind === "hbar";
  const styleKind = seriesKind || kind === "pie" || kind === "donut";
  const axesKind = seriesKind || kind === "scatter";
  const legendKind = kind === "pie" || kind === "donut" || kind === "treemap" || kind === "heatmap";
  const conditionalKind =
    kind === "bar" || kind === "hbar" || kind === "pie" || kind === "donut" || kind === "treemap";

  /* ---- the encoding model: the measure list, the colour split ---- */
  const measureList = binding.measures ?? (binding.measure ? [binding.measure] : []);
  const multiSeries = measureList.length >= 2 || Boolean(binding.colorBy);
  const seriesCount = binding.colorBy ? 6 : measureList.length;
  const seriesColors = cfg.seriesColors ?? [];
  const referenceLines: ChartRefLine[] = cfg.referenceLines ?? [];
  const conditional: ChartConditionalRule[] = cfg.conditional ?? [];
  /** phase 6 — is the primary measure a calculated field (its own aggregation)? */
  const primaryIsCalculated = measureList.some(
    (m) => columns.find((c) => c.name === m)?.calculated === true,
  );

  const addMeasure = (name: string) => {
    if (!name || measureList.includes(name) || measureList.length >= 4) return;
    const next = [...measureList, name];
    setBinding({
      measures: next,
      measure: next[0] ?? null,
      // a colour split and several measures cannot share one chart
      colorBy: next.length > 1 ? null : binding.colorBy,
    });
  };

  const removeMeasure = (name: string) => {
    const next = measureList.filter((m) => m !== name);
    setBinding({ measures: next, measure: next[0] ?? null });
  };

  const setColorBy = (v: string) => {
    const next = v === "__none__" ? null : v;
    if (!next) {
      setBinding({ colorBy: null });
      return;
    }
    // splitting by colour folds the measures back to the primary one
    const primary = binding.measure ?? measureList[0] ?? null;
    setBinding({ colorBy: next, measures: primary ? [primary] : [], measure: primary });
  };

  const setSeriesColor = (index: number, color: string | null) => {
    const next = Array.from({ length: seriesCount }, (_, j) => seriesColors[j] ?? null);
    next[index] = color;
    setConfig({ seriesColors: next });
  };

  const setReferenceLines = (next: ChartRefLine[]) => setConfig({ referenceLines: next });

  /** area fill breathes as a percent of opacity; null reads as the kind's default */
  const areaFillPct = Math.round((cfg.areaOpacity ?? (kind === "area" ? 0.14 : 0.06)) * 100);

  return (
    <>
      <Section label="Chart type" hint={KIND_OPTIONS.find((k) => k.value === kind)?.hint}>
        <div className="grid grid-cols-3 gap-1.5">
          {KIND_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => {
                const temporal = opt.value === "line" || opt.value === "area";
                setBinding({
                  chartKind: opt.value,
                  sort:
                    temporal || dimensionIsDate
                      ? binding.sort === "label-asc"
                        ? binding.sort
                        : "label-asc"
                      : binding.sort === "value-desc"
                        ? binding.sort
                        : "value-desc",
                });
              }}
              className={cn(
                "rounded-md border px-2 py-1.5 text-[10.5px] font-medium transition-colors",
                kind === opt.value
                  ? "border-gold/60 bg-gold-soft text-foreground"
                  : "border-border text-muted-foreground hover:border-gold/40 hover:text-foreground",
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </Section>

      <Section
        label="Data"
        hint={
          chartBindingComplete(binding)
            ? undefined
            : "Wire the remaining fields — the chart draws itself as soon as they are set."
        }
      >
        <Row label="Dataset" stacked>
          <ChoiceSelect
            value={binding.datasetId}
            options={datasets.map((d) => ({ value: d.id, label: d.name }))}
            ariaLabel="Dataset"
            onChange={(v) => {
              const target = datasets.find((d) => d.id === v) ?? null;
              if (!target) return;
              const cols = columnsFor(target);
              const measure = cols.find((c) => c.role === "measure")?.name ?? null;
              const date = cols.find((c) => c.role === "date")?.name ?? null;
              const category = cols.find((c) => c.role === "dimension" || c.role === "geography")?.name ?? null;
              const dimension = date ?? category;
              setBinding({
                datasetId: v,
                dimension,
                dimension2: null,
                dateGrain: dimension === date ? "month" : null,
                measure,
                measures: measure ? [measure] : [],
                colorBy: null,
                sizeBy: null,
                xMeasure: kind === "scatter" ? measure : binding.xMeasure,
              });
            }}
          />
        </Row>
        {kind === "scatter" ? (
          <>
            <Row label="X measure" stacked>
              <FieldSelect
                value={binding.xMeasure ?? ""}
                columns={columns.filter((c) => c.role === "measure")}
                placeholder="Horizontal axis…"
                onChange={(v) => setBinding({ xMeasure: v === "__none__" ? null : v })}
              />
            </Row>
            <Row label="Y measure" stacked>
              <FieldSelect
                value={binding.measure ?? ""}
                columns={columns.filter((c) => c.role === "measure")}
                placeholder="Vertical axis…"
                onChange={(v) => setBinding({ measure: v === "__none__" ? null : v })}
              />
            </Row>
            <Row label="Size by" stacked>
              <FieldSelect
                value={binding.sizeBy ?? ""}
                columns={columns.filter((c) => c.role === "measure")}
                includeNone
                noneLabel="Fixed size"
                placeholder="Fixed size"
                ariaLabel="Size by"
                onChange={(v) => setBinding({ sizeBy: v === "__none__" ? null : v })}
              />
            </Row>
          </>
        ) : (
          <>
            {kind === "heatmap" ? (
              <Row label="Rows (dimension)" stacked>
                <FieldSelect
                  value={binding.dimension ?? ""}
                  columns={columns.filter((c) => c.role === "dimension" || c.role === "geography")}
                  placeholder="Row categories…"
                  onChange={(v) => setBinding({ dimension: v === "__none__" ? null : v })}
                />
              </Row>
            ) : (
              <Row label={dimensionIsDate ? "Time axis" : "Dimension"} stacked>
                <FieldSelect
                  value={binding.dimension ?? ""}
                  columns={
                    kind === "line" || kind === "area"
                      ? columns
                      : columns.filter((c) => c.role === "dimension" || c.role === "geography" || c.role === "date")
                  }
                  includeNone={kind !== "line" && kind !== "area"}
                  noneLabel="No dimension"
                  placeholder={kind === "line" || kind === "area" ? "Choose a field…" : "Slice by…"}
                  onChange={(v) => {
                    const name = v === "__none__" ? null : v;
                    const isDate = ds?.columns.some((c) => c.name === name && c.type === "date") ?? false;
                    setBinding({
                      dimension: name,
                      dateGrain: isDate ? (binding.dateGrain ?? "month") : null,
                    });
                  }}
                />
              </Row>
            )}
            {kind === "heatmap" ? (
              <Row label="Columns (dimension)" stacked>
                <FieldSelect
                  value={binding.dimension2 ?? ""}
                  columns={columns.filter((c) => c.role === "dimension" || c.role === "geography")}
                  placeholder="Column categories…"
                  onChange={(v) => setBinding({ dimension2: v === "__none__" ? null : v })}
                />
              </Row>
            ) : null}
            {seriesKind ? (
              <Row label="Measures" stacked>
                {measureList.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {measureList.map((name) => (
                      <span
                        key={name}
                        className="inline-flex max-w-full items-center gap-1 rounded-md border border-border py-0.5 pl-1.5 pr-1"
                      >
                        <span className="min-w-0 truncate">
                          <ColumnChip
                            column={columns.find((c) => c.name === name) ?? { name, type: "number" }}
                          />
                        </span>
                        <button
                          type="button"
                          aria-label={`Remove ${name}`}
                          title={`Remove ${name}`}
                          onClick={() => removeMeasure(name)}
                          className="flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-destructive"
                        >
                          <X className="size-3" aria-hidden />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                    Plot one measure or several — each becomes its own series.
                  </p>
                )}
                {measureList.length < 4 ? (
                  <FieldSelect
                    value=""
                    columns={columns.filter((c) => c.role === "measure" || (c.calculated && c.type === "number"))}
                    placeholder="Add a measure…"
                    ariaLabel="Add a measure"
                    onChange={addMeasure}
                  />
                ) : (
                  <p className="text-[10px] text-muted-foreground">Four measures at most.</p>
                )}
              </Row>
            ) : (
              <Row label="Measure" stacked>
                <FieldSelect
                  value={binding.measure ?? ""}
                  columns={columns.filter((c) => c.role === "measure" || (c.calculated && c.type === "number"))}
                  includeNone
                  noneLabel="Count rows"
                  placeholder="Plot…"
                  onChange={(v) => setBinding({ measure: v === "__none__" ? null : v })}
                />
              </Row>
            )}
            {primaryIsCalculated ? (
              <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                A calculated measure carries its own aggregation — its formula decides the fold.
              </p>
            ) : (
              <>
                <Row label="Aggregation" stacked>
                  <ChoiceSelect
                    value={binding.agg}
                    options={AGG_OPTIONS}
                    onChange={(v) => setBinding({ agg: v as ChartBinding["agg"] })}
                  />
                </Row>
                {binding.agg === "percentile" ? (
                  <Row label="Percentile" stacked>
                    <ChoiceSelect
                      value={String(binding.percentileP ?? 50)}
                      options={PERCENTILE_OPTIONS}
                      onChange={(v) => setBinding({ percentileP: Number(v) })}
                    />
                  </Row>
                ) : null}
              </>
            )}
          </>
        )}
        {dimensionIsDate && (kind === "line" || kind === "area" || kind === "bar" || kind === "heatmap") ? (
          <Row label="Grain" stacked>
            <ChoiceSelect
              value={binding.dateGrain ?? "month"}
              options={GRAIN_OPTIONS}
              onChange={(v) => setBinding({ dateGrain: v as ChartBinding["dateGrain"] })}
            />
          </Row>
        ) : null}
        {dates.length > 0 && kind !== "scatter" && kind !== "heatmap" ? (
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            A date column as the axis groups itself by grain automatically.
          </p>
        ) : null}
      </Section>

      {kind !== "scatter" && kind !== "heatmap" ? (
        <Section label="Ordering">
          <Row label="Sort" stacked>
            <ChoiceSelect
              value={binding.sort ?? "value-desc"}
              options={SORT_OPTIONS}
              onChange={(v) => setBinding({ sort: v as ChartBinding["sort"] })}
            />
          </Row>
          {(kind === "hbar" || kind === "bar" || kind === "treemap") ? (
            <SliderRow
              label={kind === "hbar" ? "Ranking length" : "Entries shown"}
              value={binding.limit ?? (kind === "treemap" ? 12 : 10)}
              min={3}
              max={kind === "treemap" ? 20 : 15}
              onChange={(v) => setBinding({ limit: Math.round(v) })}
            />
          ) : null}
        </Section>
      ) : null}

      {/* Phase 6 — table calculations fold over the chart's own points */}
      {seriesKind ? (
        <Section
          label="Calculation"
          hint="Table calculations fold over the chart's own points — after the aggregation. Growth calcs need a date axis with a matching prior period."
        >
          <Row label="Along the axis" stacked>
            <ChoiceSelect
              value={binding.tableCalc?.kind ?? "none"}
              options={[{ value: "none", label: "None — raw values" }, ...TABLE_CALC_CHOICES]}
              onChange={(v) =>
                setBinding({
                  tableCalc: v === "none" ? null : { kind: v as TableCalcKind },
                })
              }
            />
          </Row>
          {binding.tableCalc &&
          (binding.tableCalc.kind === "moving-average" || binding.tableCalc.kind === "window-total") ? (
            <SliderRow
              label="Window"
              value={binding.tableCalc.window ?? 3}
              min={2}
              max={12}
              suffix=" periods"
              onChange={(v) =>
                setBinding({ tableCalc: { ...binding.tableCalc!, window: Math.round(v) } })
              }
            />
          ) : null}
          {binding.tableCalc ? (
            <p className="text-[10px] leading-relaxed text-muted-foreground">
              {tableCalcLabel(binding.tableCalc.kind, binding.tableCalc.window)} — nulls mean no
              prior period matched.
            </p>
          ) : null}
        </Section>
      ) : null}

      {seriesKind ? (
        <Section label="Series & colour">
          <Row label="Split colour by" stacked>
            <FieldSelect
              value={binding.colorBy ?? ""}
              columns={columns.filter((c) => c.role === "dimension" || c.role === "geography")}
              includeNone
              noneLabel="Single colour"
              placeholder="Single colour"
              ariaLabel="Split colour by"
              onChange={setColorBy}
            />
          </Row>
          {measureList.length >= 2 ? (
            <p className="text-[10px] text-muted-foreground">
              A colour split folds the chart back to its primary measure.
            </p>
          ) : null}
          {multiSeries ? (
            <ToggleRow
              label="Stacked"
              checked={Boolean(binding.stack)}
              onChange={(v) => setBinding({ stack: v })}
            />
          ) : (
            <p className="text-[10.5px] leading-relaxed text-muted-foreground">
              Stacking unlocks with a second measure or a colour split.
            </p>
          )}
          {kind === "bar" || kind === "line" || kind === "area" ? (
            measureList.length >= 2 ? (
              <ToggleRow
                label="Dual axis"
                checked={Boolean(binding.dualAxis)}
                onChange={(v) => setBinding({ dualAxis: v })}
              />
            ) : (
              <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                A second measure unlocks the right-hand value axis.
              </p>
            )
          ) : null}
          {multiSeries ? (
            <div className="space-y-1.5">
              {Array.from({ length: seriesCount }, (_, i) => (
                <Row key={`series-${i}`} label={`Series ${i + 1}`}>
                  <SwatchPicker
                    value={seriesColors[i] ?? null}
                    swatches={SWATCHES}
                    allowNone
                    onChange={(v) => setSeriesColor(i, v)}
                  />
                </Row>
              ))}
              <p className="text-[10px] text-muted-foreground">Unset series follow the house palette.</p>
            </div>
          ) : null}
        </Section>
      ) : null}

      {/* Phase 7 — how this chart answers the board's filters and the reader's clicks */}
      {ds ? (
        <Section
          label="Interactivity"
          hint="How this chart answers the board's filters and the reader's clicks."
        >
          <ToggleRow
            label="Respond to board filters"
            checked={!binding.ignoreFilters}
            onChange={(v) => setBinding({ ignoreFilters: !v })}
          />
          {chartBindingComplete(binding) ? (
            <Row label="Private filter" stacked>
              <FieldSelect
                value={binding.localFilter?.field ?? ""}
                columns={columns}
                includeNone
                noneLabel="None"
                placeholder="Filter this chart only…"
                ariaLabel="Private filter"
                onChange={(v) =>
                  setBinding({
                    localFilter: v === "__none__" ? null : { field: v, values: [] },
                  })
                }
              />
              {localFilterField ? (
                <div
                  className="flex flex-wrap items-center gap-1"
                  role="group"
                  aria-label={`Private filter values — ${localFilterField}`}
                >
                  <button
                    type="button"
                    aria-pressed={localFilterSelected.length === 0}
                    onClick={() =>
                      setBinding({ localFilter: { field: localFilterField, values: [] } })
                    }
                    className={cn(
                      "rounded-full border px-2 py-[3px] text-[10px] transition-colors",
                      localFilterSelected.length === 0
                        ? "border-foreground bg-foreground text-background"
                        : "border-border text-muted-foreground hover:border-gold/40",
                    )}
                  >
                    All
                  </button>
                  {localFilterValues.slice(0, 12).map((v) => {
                    const active = localFilterSelected.includes(v);
                    return (
                      <button
                        key={v}
                        type="button"
                        title={v}
                        aria-pressed={active}
                        onClick={() => {
                          const values = active
                            ? localFilterSelected.filter((x) => x !== v)
                            : [...localFilterSelected, v];
                          setBinding({ localFilter: { field: localFilterField, values } });
                        }}
                        className={cn(
                          "max-w-full truncate rounded-full border px-2 py-[3px] text-[10px] transition-colors",
                          active
                            ? "border-foreground bg-foreground text-background"
                            : "border-border text-muted-foreground hover:border-gold/40",
                        )}
                      >
                        {v}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </Row>
          ) : null}
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            Readers click values to cross-filter every chart on the board; time charts drill
            year → quarter → month → day. The ledger icon on a card shows the rows behind it.
          </p>
        </Section>
      ) : null}

      {styleKind ? (
        <Section label="Style">
          {kind === "bar" ? (
            <Row label="Orientation" stacked>
              <ChoiceSelect
                value={cfg.orientation ?? "vertical"}
                options={ORIENTATION_OPTIONS}
                ariaLabel="Bar orientation"
                onChange={(v) => setConfig({ orientation: v as ChartConfig["orientation"] })}
              />
            </Row>
          ) : null}
          {kind === "bar" || kind === "hbar" ? (
            <>
              <SliderRow
                label="Corner radius"
                value={cfg.barRadius ?? 3}
                min={0}
                max={12}
                step={1}
                suffix="px"
                onChange={(v) => setConfig({ barRadius: v })}
              />
              <SliderRow
                label="Bar spacing"
                value={cfg.barGapPct ?? 30}
                min={0}
                max={100}
                step={5}
                suffix="%"
                onChange={(v) => setConfig({ barGapPct: v })}
              />
              <SliderRow
                label="Category spacing"
                value={cfg.barCategoryGapPct ?? 20}
                min={10}
                max={100}
                step={5}
                suffix="%"
                onChange={(v) => setConfig({ barCategoryGapPct: v })}
              />
              <ToggleRow
                label="Gradient fill"
                checked={Boolean(cfg.barGradient)}
                onChange={(v) => setConfig({ barGradient: v })}
              />
              <Row label="Labels" stacked>
                <ChoiceSelect
                  value={cfg.labelPosition ?? "outside"}
                  options={BAR_LABEL_OPTIONS}
                  ariaLabel="Value labels"
                  onChange={(v) => {
                    // the binding gate only moves when the labels turn off or back on
                    const prev = cfg.labelPosition ?? "outside";
                    setConfigAndBinding(
                      { labelPosition: v as ChartConfig["labelPosition"] },
                      v === "none" || prev === "none" ? { showLabels: v !== "none" } : undefined,
                    );
                  }}
                />
              </Row>
            </>
          ) : null}
          {kind === "line" || kind === "area" ? (
            <>
              <ToggleRow
                label="Curved line"
                checked={cfg.curved !== false}
                onChange={(v) => setConfig({ curved: v })}
              />
              <SliderRow
                label="Line thickness"
                value={cfg.lineThickness ?? 1.6}
                min={1}
                max={4}
                step={0.5}
                suffix="px"
                onChange={(v) => setConfig({ lineThickness: v })}
              />
              <ToggleRow
                label="Point markers"
                checked={cfg.showMarkers !== false}
                onChange={(v) => setConfig({ showMarkers: v })}
              />
              {cfg.showMarkers !== false ? (
                <SliderRow
                  label="Marker size"
                  value={cfg.markerSize ?? 5}
                  min={2}
                  max={10}
                  step={1}
                  suffix="px"
                  onChange={(v) => setConfig({ markerSize: v })}
                />
              ) : null}
              <SliderRow
                label="Area fill"
                value={areaFillPct}
                min={0}
                max={60}
                step={5}
                suffix="%"
                onChange={(v) => setConfig({ areaOpacity: v / 100 })}
              />
              <ToggleRow
                label="Dashed line"
                checked={Boolean(cfg.dashed)}
                onChange={(v) => setConfig({ dashed: v })}
              />
              {binding.agg === "avg" ? (
                <div className="space-y-1">
                  <ToggleRow
                    label="Confidence band"
                    checked={Boolean(cfg.confidenceBand)}
                    onChange={(v) => setConfig({ confidenceBand: v })}
                  />
                  <p className="text-[10px] leading-relaxed text-muted-foreground">
                    Mean ± 95%, from the raw rows.
                  </p>
                </div>
              ) : null}
            </>
          ) : null}
          {kind === "pie" || kind === "donut" ? (
            <Row label="Labels" stacked>
              <ChoiceSelect
                value={cfg.labelPosition ?? "outside"}
                options={SLICE_LABEL_OPTIONS}
                ariaLabel="Labels"
                onChange={(v) => {
                  const prev = cfg.labelPosition ?? "outside";
                  setConfigAndBinding(
                    { labelPosition: v as ChartConfig["labelPosition"] },
                    v === "none" || prev === "none" ? { showLabels: v !== "none" } : undefined,
                  );
                }}
              />
            </Row>
          ) : null}
        </Section>
      ) : null}

      {axesKind ? (
        <Section label="Axes">
          <ToggleRow
            label="Gridlines"
            checked={cfg.showGridlines ?? chartAxisDefaults(kind).gridlines}
            onChange={(v) => setConfig({ showGridlines: v })}
          />
          <ToggleRow
            label="Category labels"
            checked={cfg.showXAxisLabels ?? chartAxisDefaults(kind).xLabels}
            onChange={(v) => setConfig({ showXAxisLabels: v })}
          />
          <ToggleRow
            label="Value labels"
            checked={cfg.showYAxisLabels ?? chartAxisDefaults(kind).yLabels}
            onChange={(v) => setConfig({ showYAxisLabels: v })}
          />
          <Row label="Decimals" stacked>
            <ChoiceSelect
              value={cfg.axisDecimals == null ? "auto" : String(cfg.axisDecimals)}
              options={AXIS_DECIMALS_OPTIONS}
              ariaLabel="Axis decimals"
              onChange={(v) => setConfig({ axisDecimals: v === "auto" ? null : Number(v) })}
            />
          </Row>
          <ToggleRow
            label="Compact numbers"
            checked={cfg.axisCompact !== false}
            onChange={(v) => setConfig({ axisCompact: v })}
          />
          <div className="grid grid-cols-2 gap-2">
            <Row label="Prefix" stacked>
              <DraftInput
                value={cfg.axisPrefix ?? ""}
                placeholder="$"
                ariaLabel="Axis prefix"
                className="w-full"
                maxLength={6}
                onChange={(v) => setConfig({ axisPrefix: v })}
              />
            </Row>
            <Row label="Suffix" stacked>
              <DraftInput
                value={cfg.axisSuffix ?? ""}
                placeholder="units"
                ariaLabel="Axis suffix"
                className="w-full"
                maxLength={6}
                onChange={(v) => setConfig({ axisSuffix: v })}
              />
            </Row>
          </div>
        </Section>
      ) : null}

      {multiSeries || legendKind ? (
        <Section label="Legend & tooltip">
          <Row label="Legend" stacked>
            <ChoiceSelect
              value={cfg.legendPosition ?? "bottom"}
              options={LEGEND_POSITION_OPTIONS}
              ariaLabel="Legend position"
              onChange={(v) => {
                // the binding gate only moves when the legend turns off or back on
                const prev = cfg.legendPosition ?? "bottom";
                setConfigAndBinding(
                  { legendPosition: v as ChartConfig["legendPosition"] },
                  v === "none" || prev === "none" ? { showLegend: v !== "none" } : undefined,
                );
              }}
            />
          </Row>
          <Row label="Tooltip" stacked>
            <ChoiceSelect
              value={cfg.tooltipMode ?? "crosshair"}
              options={TOOLTIP_MODE_OPTIONS}
              ariaLabel="Tooltip mode"
              onChange={(v) => setConfig({ tooltipMode: v as ChartConfig["tooltipMode"] })}
            />
          </Row>
        </Section>
      ) : null}

      {axesKind ? (
        <Section label="Annotations">
          <ToggleRow
            label="Trend line"
            checked={Boolean(cfg.showTrendLine)}
            onChange={(v) => setConfig({ showTrendLine: v })}
          />
          {referenceLines.length > 0 ? (
            <div className="space-y-2">
              {referenceLines.map((line, i) => (
                <div key={line.id} className="space-y-1.5 rounded-md border border-border p-2">
                  <div className="flex items-center gap-1.5">
                    <DraftInput
                      value={String(line.value)}
                      numeric
                      ariaLabel={`Reference line ${i + 1} value`}
                      placeholder="Value"
                      className="w-14"
                      onChange={(v) => {
                        const n = Number(v);
                        if (Number.isFinite(n)) {
                          setReferenceLines(
                            referenceLines.map((r, j) => (j === i ? { ...r, value: n } : r)),
                          );
                        }
                      }}
                    />
                    <DraftInput
                      value={line.label}
                      ariaLabel={`Reference line ${i + 1} label`}
                      placeholder="e.g. Target"
                      className="min-w-0 flex-1"
                      maxLength={24}
                      onChange={(v) =>
                        setReferenceLines(
                          referenceLines.map((r, j) => (j === i ? { ...r, label: v } : r)),
                        )
                      }
                    />
                    <TinyIconButton
                      onClick={() => setReferenceLines(referenceLines.filter((_, j) => j !== i))}
                      label={`Remove reference line ${i + 1}`}
                    >
                      <Trash2 className="size-3.5" />
                    </TinyIconButton>
                  </div>
                  {binding.dualAxis ? (
                    <Row label="Axis">
                      <ChoiceSelect
                        value={line.axis ?? "left"}
                        options={REF_LINE_AXIS_OPTIONS}
                        ariaLabel={`Reference line ${i + 1} axis`}
                        className="max-w-[110px]"
                        onChange={(v) =>
                          setReferenceLines(
                            referenceLines.map((r, j) =>
                              j === i ? { ...r, axis: v as "left" | "right" } : r,
                            ),
                          )
                        }
                      />
                    </Row>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[10.5px] leading-relaxed text-muted-foreground">
              Rule a line across the values — a target, a budget, a bound.
            </p>
          )}
          <button
            type="button"
            disabled={referenceLines.length >= 3}
            onClick={() =>
              setReferenceLines([
                ...referenceLines,
                { id: crypto.randomUUID(), value: 0, label: "", axis: "left", color: null, dashed: true },
              ])
            }
            className="flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-border px-2.5 py-1.5 text-[10.5px] text-muted-foreground transition-colors hover:border-gold/50 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="size-3" />
            Add reference line
          </button>
        </Section>
      ) : null}

      {conditionalKind ? (
        <Section label="Conditional colour">
          {conditional.map((rule, i) => (
            <div key={i} className="flex items-center gap-1.5 rounded-md border border-border p-2">
              <ChoiceSelect
                value={rule.direction}
                options={CONDITION_DIRECTION_OPTIONS}
                ariaLabel="Direction"
                className="max-w-[86px]"
                onChange={(v) => {
                  const next = conditional.map((r, j) =>
                    j === i ? { ...r, direction: v as "above" | "below" } : r,
                  );
                  setConfig({ conditional: next });
                }}
              />
              <DraftInput
                value={String(rule.threshold)}
                numeric
                ariaLabel="Threshold"
                className="w-16"
                onChange={(v) => {
                  const n = Number(v);
                  if (Number.isFinite(n)) {
                    const next = conditional.map((r, j) => (j === i ? { ...r, threshold: n } : r));
                    setConfig({ conditional: next });
                  }
                }}
              />
              <SwatchPicker
                value={rule.color}
                swatches={SWATCHES}
                onChange={(v) => {
                  const next = conditional.map((r, j) => (j === i ? { ...r, color: v ?? "gold" } : r));
                  setConfig({ conditional: next });
                }}
              />
              <button
                type="button"
                aria-label="Remove rule"
                title="Remove rule"
                onClick={() => setConfig({ conditional: conditional.filter((_, j) => j !== i) })}
                className="ml-auto flex size-5 items-center justify-center rounded text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="size-3" />
              </button>
            </div>
          ))}
          {conditional.length < 2 ? (
            <button
              type="button"
              onClick={() =>
                setConfig({
                  conditional: [
                    ...conditional,
                    { direction: "above", threshold: 0, color: "gold" },
                  ],
                })
              }
              className="flex items-center gap-1.5 rounded-md border border-dashed border-border px-2.5 py-1.5 text-[10.5px] text-muted-foreground transition-colors hover:border-gold/50 hover:text-foreground"
            >
              <Plus className="size-3" />
              Add a rule — values change colour when they cross a threshold
            </button>
          ) : (
            <p className="text-[10px] text-muted-foreground">Two rules at most; the first match wins.</p>
          )}
        </Section>
      ) : null}

      <Section label="Type">
        <Row label="Typeface" stacked>
          <ChoiceSelect
            value={cfg.fontFamily ?? "sans"}
            options={TYPEFACE_OPTIONS}
            ariaLabel="Typeface"
            onChange={(v) => setConfig({ fontFamily: v as ChartConfig["fontFamily"] })}
          />
        </Row>
        <SliderRow
          label="Label size"
          value={cfg.labelFontSize ?? 9.5}
          min={7}
          max={14}
          step={0.5}
          suffix="px"
          onChange={(v) => setConfig({ labelFontSize: v })}
        />
      </Section>

      {ds && binding.measure ? (
        <p className="px-3.5 pb-3.5 pt-1 text-[10px] text-muted-foreground">
          <ColumnChip
            column={columns.find((c) => c.name === binding.measure) ?? { name: binding.measure, type: "number" }}
          />
          {` · ${paper.dark ? "night" : "day"} paper`}
        </p>
      ) : null}
    </>
  );
}
