import { NextResponse } from "next/server";
import { z } from "zod";
import ZAI from "z-ai-web-dev-sdk";

/**
 * ATELIER — THE DASHBOARD NAMER (advisory layer, phase 3)
 *
 * The deterministic composer selects and computes every element of the
 * dashboard on-device. This route is the language model's only role in
 * generation: it receives column NAMES, role census counts and the
 * TITLES of the elements already selected — never the data, never a
 * number — and proposes the dashboard's display name, in the spirit of
 * "E-commerce Performance Overview". A deterministic fallback stands in
 * whenever this is unreachable; the generator never waits on AI alone.
 */

const MAX_NAME = 60;
const MAX_TEXT = 80;
const MAX_COLUMNS = 40;

const elementSchema = z.object({
  kind: z.enum(["trend", "comparison", "composition", "ranking", "correlation", "table", "kpi"]),
  title: z.string().min(1).max(120),
});

const requestSchema = z.object({
  datasetName: z.string().min(1).max(MAX_TEXT),
  rowCount: z.number().int().min(0),
  columnCount: z.number().int().min(0),
  measures: z.array(z.string().min(1).max(MAX_TEXT)).max(12),
  dimensions: z.array(z.string().min(1).max(MAX_TEXT)).max(12),
  geography: z.array(z.string().min(1).max(MAX_TEXT)).max(12),
  dateColumns: z.array(z.string().min(1).max(MAX_TEXT)).max(12),
  elements: z.array(elementSchema).min(1).max(12),
});

const briefSchema = z.object({
  title: z.string().min(4).max(MAX_NAME),
  subtitle: z.string().min(8).max(180),
});

const SYSTEM_PROMPT = [
  "You name dashboards inside Atelier, a privacy-first data studio.",
  "You receive the metadata of ONE dataset and the elements its deterministic",
  "engine has already selected for the dashboard: column names grouped by role",
  "(measures, dimensions, geography, dates) and element titles such as",
  "\"Monthly Sales\", \"Sales by Region\", \"Sales vs Profit\".",
  "",
  "You never receive the data itself, and you must not invent numbers.",
  "",
  "Your task: propose the dashboard's display title and subtitle.",
  "",
  "Rules:",
  "- Title: 3-6 words, Title Case, recognising the subject and the motion of",
  "  the data. Like \"E-commerce Performance Overview\" or \"Regional Sales",
  "  & Margin Review\". No quotes, no colons, no trailing period.",
  "- Subtitle: one line (max ~20 words) naming the angles the dashboard",
  "  covers, phrased from the element titles — like \"Sales performance,",
  "  profitability, regional distribution and product trends.\"",
  "- Ground both strictly in the provided metadata. If the subject is",
  "  unclear, prefer the measure names over vague words.",
  "- Calm, concrete English. No hype, no exclamation marks.",
  "",
  "Respond with STRICT JSON only — no markdown fences, no prose — matching:",
  '{"title":string,"subtitle":string}',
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
    return NextResponse.json({ error: "The request was not valid JSON." }, { status: 400 });
  }

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "The namer needs a dataset name and at least one selected element." },
      { status: 400 },
    );
  }

  const payload = {
    datasetName: parsed.data.datasetName,
    rowCount: parsed.data.rowCount,
    columnCount: parsed.data.columnCount,
    roleCensus: {
      measures: parsed.data.measures.slice(0, MAX_COLUMNS),
      dimensions: parsed.data.dimensions.slice(0, MAX_COLUMNS),
      geography: parsed.data.geography.slice(0, MAX_COLUMNS),
      dates: parsed.data.dateColumns.slice(0, MAX_COLUMNS),
    },
    selectedElements: parsed.data.elements.map((e) => ({ kind: e.kind, title: e.title })),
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
        { error: "The namer did not reply with structured JSON." },
        { status: 502 },
      );
    }

    let json: unknown;
    try {
      json = JSON.parse(jsonText);
    } catch {
      return NextResponse.json(
        { error: "The namer's reply could not be parsed." },
        { status: 502 },
      );
    }

    const brief = briefSchema.safeParse(json);
    if (!brief.success) {
      return NextResponse.json(
        { error: "The namer's reply was missing required fields." },
        { status: 502 },
      );
    }

    return NextResponse.json({ brief: brief.data });
  } catch (error) {
    console.warn("[atelier] dashboard-brief failed:", error);
    return NextResponse.json(
      { error: "The namer could not be reached. The deterministic title stands." },
      { status: 502 },
    );
  }
}
