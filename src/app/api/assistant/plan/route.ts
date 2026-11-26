import { NextResponse } from "next/server";
import { z } from "zod";
import ZAI from "z-ai-web-dev-sdk";

/**
 * ATELIER — THE ANALYST · PLANNER (advisory, step 1)
 *
 * The language model translates a natural-language question into a
 * STRUCTURED PLAN of analytical operations. It receives the dataset
 * SCHEMA only — column names, types, roles, distinct counts and the
 * dashboard's active filters — never a single row. It returns no
 * numbers: every value the user will see is computed on-device by the
 * deterministic executor that consumes this plan.
 */

const MAX_TEXT = 120;

const columnSchema = z.object({
  name: z.string().min(1).max(80),
  type: z.string().max(24),
  role: z.string().max(24).optional(),
  presentation: z.string().max(24).optional(),
  distinct: z.number().int().nullable().optional(),
});

const requestSchema = z.object({
  question: z.string().min(1).max(400),
  datasets: z
    .array(
      z.object({
        id: z.string().min(1).max(60),
        name: z.string().min(1).max(80),
        rowCount: z.number().int().min(0),
        isPrimary: z.boolean().optional(),
        columns: z.array(columnSchema).min(1).max(40),
      }),
    )
    .min(1)
    .max(6),
  activeFilters: z.array(z.string().min(1).max(120)).max(8).optional(),
});

const OP_KINDS = [
  "metric",
  "aggregate",
  "trend",
  "compare",
  "contribution",
  "topn",
  "correlation",
  "anomaly",
  "distribution",
] as const;

const AGGS = [
  "sum",
  "avg",
  "count",
  "count-distinct",
  "min",
  "max",
  "median",
  "stddev",
  "variance",
  "percentile",
] as const;

const GRAINS = ["day", "week", "month", "quarter", "year"] as const;

const CHART_KINDS = [
  "bar",
  "line",
  "area",
  "pie",
  "donut",
  "hbar",
  "scatter",
  "heatmap",
  "treemap",
] as const;

const opSchema = z.object({
  op: z.enum(OP_KINDS),
  datasetId: z.string().max(60).optional(),
  dimension: z.string().max(80).optional(),
  measure: z.string().max(80).optional(),
  agg: z.enum(AGGS).optional(),
  dateField: z.string().max(80).optional(),
  grain: z.enum(GRAINS).optional(),
  n: z.number().int().min(1).max(20).optional(),
  direction: z.enum(["top", "bottom"]).optional(),
  fieldA: z.string().max(80).optional(),
  fieldB: z.string().max(80).optional(),
});

const chartSchema = z.object({
  kind: z.enum(CHART_KINDS),
  title: z.string().min(1).max(MAX_TEXT).optional(),
  dimension: z.string().max(80).optional(),
  measure: z.string().max(80).optional(),
  xMeasure: z.string().max(80).optional(),
  agg: z.enum(AGGS).optional(),
  dateGrain: z.enum(GRAINS).optional(),
  colorBy: z.string().max(80).optional(),
  sort: z.enum(["value-desc", "value-asc", "label-asc", "none"]).optional(),
  limit: z.number().int().min(1).max(40).optional(),
});

const planSchema = z.object({
  intent: z.enum(["answer", "chart", "board"]),
  headline: z.string().min(1).max(140),
  ops: z.array(opSchema).max(3),
  chart: chartSchema.nullable(),
  addToCanvas: z.boolean(),
  followUps: z.array(z.string().min(1).max(160)).max(3),
});

const SYSTEM_PROMPT = [
  "You are the Planner inside Atelier, a privacy-first data studio, and the first step of its analyst.",
  "You receive a user's question plus the SCHEMA of the project's datasets — column names, types,",
  "semantic roles, distinct counts — and the dashboard's active filters. You never receive row data.",
  "",
  "Your task: translate the question into a structured plan that Atelier's deterministic engine",
  "will execute on-device. The user then sees only numbers the engine computed — never yours.",
  "",
  "Operations (choose at most 3; the fewest that answer the question):",
  '- metric: one headline number. fields: measure, agg',
  '- aggregate: a measure grouped by a dimension. fields: dimension, measure, agg',
  '- trend: a measure across a date column. fields: dateField, grain, measure, agg',
  '- compare: the latest period vs the one before. fields: dateField, grain, measure, agg',
  '- contribution: which dimension values moved the measure between the two latest periods',
  "  (answers \"why did it change\"). fields: dimension, measure, dateField, grain",
  '- topn: the leading or trailing values. fields: dimension, measure, n (1-20), direction, agg',
  '- correlation: Pearson r between two numeric columns. fields: fieldA, fieldB',
  '- anomaly: z-score outliers over time, or IQR outliers of a column. fields: measure, dateField, grain, agg',
  '- distribution: descriptive statistics of one numeric column. fields: measure',
  "",
  "Chart creation: when the user asks for a chart or visualisation, also set \"chart\":",
  '{ kind, title?, dimension?, measure?, xMeasure? (scatter only), agg?, dateGrain?, colorBy? } —',
  "kind is one of bar, line, area, pie, donut, hbar, scatter, heatmap, treemap.",
  "Set addToCanvas true only when the user clearly wants it placed on the board.",
  'Board asks ("build a dashboard for management"): set intent "board" with empty ops and no chart.',
  "",
  "Rules:",
  "- Use ONLY column names exactly as listed in the schema. Never invent a column.",
  "- Set datasetId when a non-primary dataset is the right one to answer.",
  "- If the question cannot be answered exactly, plan the closest question the data CAN answer.",
  "- headline: a short line naming what is about to be computed, e.g. \"Attributing the change in Revenue\".",
  "- followUps: up to 3 short, natural next questions.",
  "- No numbers anywhere in your reply — you have none.",
  "",
  "Respond with STRICT JSON only — no markdown fences, no prose before or after — matching exactly:",
  '{"intent":"answer|chart|board","headline":string,"ops":[{"op":"metric|aggregate|trend|compare|contribution|topn|correlation|anomaly|distribution",...fields}],"chart":{...}|null,"addToCanvas":boolean,"followUps":string[]}',
].join("\n");

/** Extract the first balanced JSON object from a possibly fenced reply. */
function extractJson(raw: string): string | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(raw.trim());
  const candidate = fenced ? fenced[1] : raw;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  return candidate.slice(start, end + 1);
}

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "The request was not valid JSON." },
      { status: 400 },
    );
  }

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "The planner needs a question and at least one dataset schema." },
      { status: 400 },
    );
  }

  const payload = {
    question: parsed.data.question,
    activeFilters: parsed.data.activeFilters ?? [],
    datasets: parsed.data.datasets.map((ds) => ({
      id: ds.id,
      name: ds.name,
      rowCount: ds.rowCount,
      isPrimary: ds.isPrimary ?? false,
      columns: ds.columns.map((col) => ({
        name: col.name,
        type: col.type,
        role: col.role ?? null,
        presentation: col.presentation ?? null,
        distinct: col.distinct ?? null,
      })),
    })),
  };

  try {
    const zai = await ZAI.create();
    const completion = await zai.chat.completions.create({
      messages: [
        { role: "assistant", content: SYSTEM_PROMPT },
        { role: "user", content: JSON.stringify(payload) },
      ],
      thinking: { type: "disabled" },
    });

    const raw = completion.choices[0]?.message?.content ?? "";
    const jsonText = extractJson(raw);
    if (!jsonText) {
      return NextResponse.json(
        { error: "The planner did not reply with structured JSON." },
        { status: 502 },
      );
    }

    let json: unknown;
    try {
      json = JSON.parse(jsonText);
    } catch {
      return NextResponse.json(
        { error: "The planner's reply could not be parsed." },
        { status: 502 },
      );
    }

    const plan = planSchema.safeParse(json);
    if (!plan.success) {
      return NextResponse.json(
        { error: "The planner's reply was missing required fields." },
        { status: 502 },
      );
    }

    return NextResponse.json({ plan: plan.data });
  } catch (error) {
    console.warn("[atelier] assistant plan failed:", error);
    return NextResponse.json(
      { error: "The planner could not be reached. The deterministic analyst answers in its place." },
      { status: 502 },
    );
  }
}
