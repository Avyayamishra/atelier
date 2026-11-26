import { NextResponse } from "next/server";
import { z } from "zod";
import ZAI from "z-ai-web-dev-sdk";

/**
 * ATELIER — THE ANALYST · CRITIC (advisory)
 *
 * The language model reads what the dashboard HAS — element kinds and
 * titles, which columns are charted, page count, filter presence — and
 * what the dataset OFFERS (measures, dimensions, date columns), then
 * proposes at most four improvements. Each proposal maps to exactly one
 * DETERMINISTIC action the client can apply (add-chart / add-kpi /
 * add-filter / retitle / regenerate). No numbers are involved; the
 * client re-validates every field against the real schema before
 * applying anything.
 */

const columnSchema = z.object({
  name: z.string().min(1).max(80),
  type: z.string().max(24),
  role: z.string().max(24).optional(),
  presentation: z.string().max(24).optional(),
  distinct: z.number().int().nullable().optional(),
});

const nodeSchema = z.object({
  kind: z.string().max(16),
  title: z.string().max(120),
  chartKind: z.string().max(16).optional(),
  dimension: z.string().max(80).optional(),
  measure: z.string().max(80).optional(),
});

const requestSchema = z.object({
  dataset: z.object({
    name: z.string().min(1).max(80),
    rowCount: z.number().int().min(0),
    columns: z.array(columnSchema).min(1).max(40),
    intelligence: z.object({
      measures: z.array(z.string().max(80)).max(12),
      dimensions: z.array(z.string().max(80)).max(12),
      dateColumns: z.array(z.string().max(80)).max(8),
    }),
  }),
  dashboard: z.object({
    exists: z.boolean(),
    title: z.string().max(160),
    subtitle: z.string().max(200).nullable().optional(),
    pageCount: z.number().int().min(0).max(20),
    nodes: z.array(nodeSchema).max(40),
    hasFilters: z.boolean(),
  }),
});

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

const chartSpecSchema = z.object({
  kind: z.enum(CHART_KINDS),
  title: z.string().min(1).max(120).optional(),
  dimension: z.string().max(80).optional(),
  measure: z.string().max(80).optional(),
  xMeasure: z.string().max(80).optional(),
  agg: z.enum(AGGS).optional(),
  dateGrain: z.enum(GRAINS).optional(),
  colorBy: z.string().max(80).optional(),
  sort: z.enum(["value-desc", "value-asc", "label-asc", "none"]).optional(),
  limit: z.number().int().min(1).max(40).optional(),
});

const actionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("add-chart"), chart: chartSpecSchema }),
  z.object({ type: z.literal("add-kpi"), measure: z.string().min(1).max(80), agg: z.enum(AGGS).optional() }),
  z.object({
    type: z.literal("add-filter"),
    field: z.string().min(1).max(80),
    style: z.enum(["pills", "select", "multiselect", "search", "daterange", "range"]).optional(),
  }),
  z.object({
    type: z.literal("retitle"),
    title: z.string().min(1).max(120),
    subtitle: z.string().max(160).optional(),
  }),
  z.object({ type: z.literal("regenerate") }),
]);

const critiqueSchema = z.object({
  summary: z.string().min(1).max(300),
  suggestions: z
    .array(
      z.object({
        id: z.string().min(1).max(48),
        title: z.string().min(1).max(120),
        reason: z.string().min(1).max(280),
        action: actionSchema,
      }),
    )
    .max(4),
});

const SYSTEM_PROMPT = [
  "You are the Critic inside Atelier, a privacy-first data studio.",
  "You receive a dashboard's INVENTORY (element kinds, titles, charted columns, page and",
  "filter state) and its dataset's OFFER (measures, dimensions, date columns). Never row data.",
  "",
  "Your task: propose at most 3 concrete improvements the board visibly needs — a missing",
  "trend when a date column exists but no chart uses it, a missing headline KPI, a missing",
  "filter control, a misleading title, a scatter for a known pairing, and so on. Every",
  "suggestion must map to EXACTLY ONE applicable action:",
  '- {"type":"add-chart","chart":{...}} — a chart worth adding (kind, dimension, measure, agg, dateGrain…)',
  '- {"type":"add-kpi","measure":...,"agg":...} — a headline figure the board should state',
  '- {"type":"add-filter","field":...,"style":...} — a filter control for a dimension',
  '- {"type":"retitle","title":...,"subtitle":...} — when the current title misleads',
  '- {"type":"regenerate"} — when the board needs a fresh composition, or none exists yet',
  "",
  "Rules:",
  "- Use ONLY column names from the dataset offer. Never invent a column.",
  "- Prefer the fewest, highest-impact suggestions (3 is usually the ceiling).",
  "- reason: one grounded sentence — what the board lacks and why it matters to a reader.",
  "- If the board is already well-rounded, return few or no suggestions and say so in summary.",
  "- No numbers — you have none.",
  "",
  "Respond with STRICT JSON only — no markdown fences — matching exactly:",
  '{"summary":string,"suggestions":[{"id":string,"title":string,"reason":string,"action":{...}}]}',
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
      { error: "The critic needs the dataset offer and the dashboard inventory." },
      { status: 400 },
    );
  }

  const payload = parsed.data;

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
        { error: "The critic did not reply with structured JSON." },
        { status: 502 },
      );
    }

    let json: unknown;
    try {
      json = JSON.parse(jsonText);
    } catch {
      return NextResponse.json(
        { error: "The critic's reply could not be parsed." },
        { status: 502 },
      );
    }

    const critique = critiqueSchema.safeParse(json);
    if (!critique.success) {
      return NextResponse.json(
        { error: "The critic's reply was missing required fields." },
        { status: 502 },
      );
    }

    return NextResponse.json({ critique: critique.data });
  } catch (error) {
    console.warn("[atelier] assistant critique failed:", error);
    return NextResponse.json(
      { error: "The critic could not be reached. The rule-based critique stands in." },
      { status: 502 },
    );
  }
}
