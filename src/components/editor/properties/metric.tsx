"use client";

import { Plus, Trash2 } from "lucide-react";
import { useTheme } from "next-themes";

import type { CanvasNode, ConditionalRule, MetricBinding, MetricConfig } from "@/engines/editor/types";
import { STYLE_SWATCHES } from "@/engines/editor/types";
import type { MetricNodeSpec } from "@/engines/viz/types";
import type { DatasetRecord } from "@/lib/projects/types";
import { useDesignStore } from "@/stores/use-design-store";
import { paperForCanvas } from "@/engines/theme/resolve";
import { KPI_ICON_NAMES, KPI_ICONS } from "../kpi-icons";
import {
  ChoiceSelect,
  ColumnChip,
  DraftInput,
  FieldSelect,
  Row,
  Section,
  SwatchPicker,
  ToggleRow,
  type ColumnOption,
  type LabeledOption,
} from "./controls";
import { cn } from "@/lib/utils";

/**
 * ATELIER — KPI CARD PROPERTIES
 *
 * The full wardrobe of a headline figure: what it measures and how, how
 * the number is dressed (prefix, suffix, decimals, presentation), the
 * glyph it carries, whether it shows its trend and its comparison
 * period, and the conditional colours that celebrate or warn.
 */

const AGG_OPTIONS: LabeledOption[] = [
  { value: "sum", label: "Sum" },
  { value: "avg", label: "Average" },
  { value: "min", label: "Minimum" },
  { value: "max", label: "Maximum" },
  { value: "count-distinct", label: "Distinct count" },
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

const PRESENTATION_OPTIONS: LabeledOption[] = [
  { value: "auto", label: "Auto (from column)" },
  { value: "integer", label: "Integer" },
  { value: "decimal", label: "Decimal" },
  { value: "currency", label: "Currency" },
  { value: "percent", label: "Percent" },
];

const GRAIN_OPTIONS: LabeledOption[] = [
  { value: "day", label: "Daily" },
  { value: "week", label: "Weekly" },
  { value: "month", label: "Monthly" },
  { value: "quarter", label: "Quarterly" },
  { value: "year", label: "Yearly" },
];

export function MetricProperties({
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

  const binding = (node.binding as MetricBinding | null) ?? null;
  const spec = node.spec as MetricNodeSpec;
  const config: MetricConfig = spec.config ?? {};
  const ds = datasets.find((d) => d.id === binding?.datasetId) ?? null;

  const setBinding = (patch: Partial<MetricBinding>) => {
    if (!binding) return;
    updateNode(node.id, { binding: { ...binding, ...patch } });
  };

  const setConfig = (patch: Partial<MetricConfig>) => {
    updateNode(node.id, { spec: { ...spec, config: { ...config, ...patch } } });
  };

  const setSpec = (patch: Partial<MetricNodeSpec>) => {
    updateNode(node.id, { spec: { ...spec, ...patch } });
  };

  const columns = ds ? columnsFor(ds) : [];
  const measures = columns.filter((c) => c.role === "measure");
  const dates = columns.filter((c) => c.role === "date");

  const conditional: ConditionalRule[] = config.conditional ?? [];

  return (
    <>
      <Section
        label="Data"
        hint={
          binding
            ? undefined
            : "This card shows its generated snapshot. Bind it to a field to make it live."
        }
      >
        {datasets.length > 0 ? (
          <Row label="Dataset" stacked>
            <ChoiceSelect
              value={binding?.datasetId ?? ""}
              options={datasets.map((d) => ({ value: d.id, label: d.name }))}
              placeholder="Choose a dataset…"
              ariaLabel="Dataset"
              onChange={(v) => {
                const target = datasets.find((d) => d.id === v) ?? null;
                const firstMeasure = target
                  ? columnsFor(target).find((c) => c.role === "measure")
                  : undefined;
                updateNode(node.id, {
                  binding: {
                    datasetId: v,
                    mode: firstMeasure ? "measure" : "count",
                    field: firstMeasure?.name ?? null,
                    agg: "sum",
                    dateField: target
                      ? columnsFor(target).find((c) => c.role === "date")?.name ?? null
                      : null,
                    dateGrain: "month",
                  } satisfies MetricBinding,
                });
              }}
            />
          </Row>
        ) : null}
        {binding ? (
          <>
            <Row label="Figures" stacked>
              <div className="flex items-center gap-1.5">
                {(
                  [
                    ["measure", "Field"],
                    ["count", "Count"],
                    ["derived", "Ratio"],
                    ["formula", "ƒ Formula"],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setBinding({ mode })}
                    className={cn(
                      "rounded-md border px-2 py-1 text-[10.5px] transition-colors",
                      binding.mode === mode
                        ? "border-gold/60 bg-gold-soft"
                        : "border-border text-muted-foreground hover:border-gold/40",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </Row>
            {binding.mode === "measure" ? (
              <>
                <Row label="Field" stacked>
                  <FieldSelect
                    value={binding.field ?? ""}
                    columns={columns.filter((c) => c.role === "measure" || (c.calculated && c.type === "number"))}
                    placeholder="Choose a measure…"
                    onChange={(v) => setBinding({ field: v === "__none__" ? null : v })}
                  />
                </Row>
                <Row label="Aggregation" stacked>
                  <ChoiceSelect
                    value={binding.agg ?? "sum"}
                    options={AGG_OPTIONS}
                    onChange={(v) => setBinding({ agg: v as MetricBinding["agg"] })}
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
            ) : null}
            {binding.mode === "count" ? (
              <Row label="Counts" stacked>
                <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                  Every row in the dataset (filters respected).
                </p>
              </Row>
            ) : null}
            {binding.mode === "derived" ? (
              <>
                <Row label="Numerator" stacked>
                  <FieldSelect
                    value={binding.numerator ?? ""}
                    columns={columns}
                    placeholder="÷ top"
                    onChange={(v) => setBinding({ numerator: v === "__none__" ? null : v })}
                  />
                </Row>
                <Row label="Denominator" stacked>
                  <FieldSelect
                    value={binding.denominator ?? ""}
                    columns={columns}
                    placeholder="÷ bottom"
                    onChange={(v) => setBinding({ denominator: v === "__none__" ? null : v })}
                  />
                </Row>
              </>
            ) : null}
            {binding.mode === "formula" ? (
              <>
                <Row label="Formula" stacked>
                  <DraftInput
                    value={binding.formula ?? ""}
                    placeholder="SUM(Profit) / SUM(Sales) * 100"
                    ariaLabel="The KPI formula"
                    className="w-full font-mono text-[11px]"
                    maxLength={200}
                    onChange={(v) => setBinding({ formula: v })}
                  />
                </Row>
                <p className="text-[10px] leading-relaxed text-muted-foreground">
                  An aggregate formula — every column reference sits inside SUM, AVG, COUNTD…
                  Compose it in the data panel's calculated fields to reuse it.
                </p>
              </>
            ) : null}
            {dates.length > 0 ? (
              <>
                <Row label="Trend date" stacked>
                  <FieldSelect
                    value={binding.dateField ?? ""}
                    columns={dates}
                    includeNone
                    noneLabel="No trend"
                    placeholder="No trend"
                    onChange={(v) => setBinding({ dateField: v === "__none__" ? null : v })}
                  />
                </Row>
                {binding.dateField ? (
                  <Row label="Grain" stacked>
                    <ChoiceSelect
                      value={binding.dateGrain ?? "month"}
                      options={GRAIN_OPTIONS}
                      onChange={(v) => setBinding({ dateGrain: v as MetricBinding["dateGrain"] })}
                    />
                  </Row>
                ) : null}
              </>
            ) : null}
          </>
        ) : null}
        <Row label="Label" stacked>
          <DraftInput
            value={spec.label}
            ariaLabel="Card label"
            className="w-full"
            maxLength={60}
            onChange={(v) => setSpec({ label: v })}
          />
        </Row>
        {ds && binding?.field ? (
          <p className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
            <ColumnChip column={columns.find((c) => c.name === binding.field) ?? { name: binding.field, type: "number" }} />
            {` · ${ds.rowCount.toLocaleString()} rows on this device`}
          </p>
        ) : null}
      </Section>

      <Section label="Number">
        <Row label="Format" stacked>
          <ChoiceSelect
            value={config.presentation ?? "auto"}
            options={PRESENTATION_OPTIONS}
            onChange={(v) => setConfig({ presentation: v as MetricConfig["presentation"] })}
          />
        </Row>
        <Row label="Decimals" stacked>
          <div className="flex items-center gap-1.5">
            {[0, 1, 2].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setConfig({ decimals: d })}
                className={cn(
                  "rounded-md border px-2.5 py-1 text-[10.5px] tabular transition-colors",
                  (config.decimals ?? null) === d
                    ? "border-gold/60 bg-gold-soft"
                    : "border-border text-muted-foreground hover:border-gold/40",
                )}
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setConfig({ decimals: null })}
              className={cn(
                "rounded-md border px-2 py-1 text-[10px] transition-colors",
                config.decimals === undefined || config.decimals === null
                  ? "border-gold/60 bg-gold-soft"
                  : "border-border text-muted-foreground hover:border-gold/40",
              )}
            >
              auto
            </button>
          </div>
        </Row>
        <div className="grid grid-cols-2 gap-2">
          <Row label="Prefix" stacked>
            <DraftInput
              value={config.prefix ?? ""}
              placeholder="$"
              ariaLabel="Prefix"
              className="w-full"
              maxLength={6}
              onChange={(v) => setConfig({ prefix: v })}
            />
          </Row>
          <Row label="Suffix" stacked>
            <DraftInput
              value={config.suffix ?? ""}
              placeholder="units"
              ariaLabel="Suffix"
              className="w-full"
              maxLength={10}
              onChange={(v) => setConfig({ suffix: v })}
            />
          </Row>
        </div>
      </Section>

      <Section label="Presence">
        <Row label="Icon" stacked>
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setConfig({ icon: null })}
              className={cn(
                "rounded-md border px-2 py-1 text-[10px] transition-colors",
                !config.icon ? "border-gold/60 bg-gold-soft" : "border-border text-muted-foreground",
              )}
            >
              none
            </button>
            {KPI_ICON_NAMES.map((name) => (
              <IconPill
                key={name}
                name={name}
                active={config.icon === name}
                color={paper.goldRule}
                onClick={() => setConfig({ icon: name })}
              />
            ))}
          </div>
        </Row>
        {binding?.dateField ? (
          <>
            <ToggleRow
              label="Trend indicator"
              checked={config.showTrend !== false}
              onChange={(v) => setConfig({ showTrend: v })}
            />
            <ToggleRow
              label={`Compare vs prior ${binding.dateGrain ?? "month"}`}
              checked={config.showComparison !== false}
              onChange={(v) => setConfig({ showComparison: v })}
            />
          </>
        ) : (
          <p className="text-[10.5px] leading-relaxed text-muted-foreground">
            Wire a trend date in Data to unlock the sparkline and the period comparison.
          </p>
        )}
      </Section>

      <Section label="Conditional colour">
        {conditional.map((rule, i) => (
          <div key={i} className="flex items-center gap-1.5 rounded-md border border-border p-2">
            <ChoiceSelect
              value={rule.direction}
              options={[
                { value: "above", label: "Above" },
                { value: "below", label: "Below" },
              ]}
              ariaLabel="Direction"
              className="max-w-[86px]"
              onChange={(v) => {
                const next = conditional.map((r, j) => (j === i ? { ...r, direction: v as "above" | "below" } : r));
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
              swatches={STYLE_SWATCHES.map(({ id, label, value }) => ({ id, label, value }))}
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
            Add a rule — the figure changes colour when it crosses a threshold
          </button>
        ) : (
          <p className="text-[10px] text-muted-foreground">Two rules at most; the first match wins.</p>
        )}
      </Section>
    </>
  );
}

function IconPill({
  name,
  active,
  color,
  onClick,
}: {
  name: string;
  active: boolean;
  color: string;
  onClick: () => void;
}) {
  const Icon = name ? KPI_ICONS[name] : undefined;
  return (
    <button
      type="button"
      aria-label={`Icon ${name}`}
      title={name}
      onClick={onClick}
      className={cn(
        "flex size-6 items-center justify-center rounded-md border transition-colors",
        active ? "border-gold/60 bg-gold-soft" : "border-border text-muted-foreground hover:border-gold/40",
      )}
      style={active ? { color } : undefined}
    >
      {Icon ? <Icon className="size-3.5" /> : null}
    </button>
  );
}
