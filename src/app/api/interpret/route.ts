import { NextResponse } from "next/server";
import { z } from "zod";
import ZAI from "z-ai-web-dev-sdk";

/**
 * ATELIER — THE INTERPRETER (advisory layer)
 *
 * The deterministic engine computes every statistic on-device. This route
 * is the only place a language model is invited: it receives column
 * NAMES, types, cardinalities and up to three sample values per column —
 * never the full dataset — and returns an interpretation of what the
 * data is about. The client renders it clearly marked as advisory.
 */

const MAX_COLUMNS = 60;
const MAX_SAMPLES = 3;
const MAX_TEXT = 80;

const columnSchema = z.object({
  name: z.string().min(1).max(MAX_TEXT),
  type: z.string().max(24),
  role: z.string().max(24).optional(),
  presentation: z.string().max(24).optional(),
  distinct: z.number().int().nullable().optional(),
  nulls: z.number().int().min(0).optional(),
  sample: z
    .array(
      z.union([z.string(), z.number(), z.boolean(), z.null()]),
    )
    .max(6)
    .optional(),
});

const requestSchema = z.object({
  datasetName: z.string().min(1).max(MAX_TEXT),
  rowCount: z.number().int().min(0),
  columns: z.array(columnSchema).min(1).max(MAX_COLUMNS),
});

const interpretationSchema = z.object({
  domain: z.string().min(1).max(120),
  summary: z.string().min(1).max(600),
  columnMeanings: z
    .array(z.object({ column: z.string().min(1).max(120), meaning: z.string().min(1).max(240) }))
    .max(16),
  insights: z.array(z.string().min(1).max(300)).max(8),
  questions: z.array(z.string().min(1).max(200)).max(5),
});

const SYSTEM_PROMPT = [
  "You are the Interpreter inside Atelier, a privacy-first data studio.",
  "You receive the schema of ONE dataset: column names, types, semantic roles,",
  "distinct/missing counts and up to three sample values per column.",
  "You never receive the full data, and you must never pretend you did.",
  "",
  "Your task: recognise what this dataset is about and explain it plainly.",
  "",
  "Rules:",
  "- Ground every statement in the given metadata. Do not invent numbers.",
  "- columnMeanings: for up to 12 columns that genuinely benefit from a",
  "  domain reading (skip obvious ones like a column already labelled",
  "\"Total profit\" unless you can add nuance).",
  "- insights: 3-5 observations a domain expert would make from this schema",
  "  (e.g. \"With both revenue and cost present, margin analysis is possible\").",
  "- questions: 3 sharp questions this dataset could answer.",
  "- Write in clear, calm English. No jargon walls, no exclamation marks.",
  "",
  "Respond with STRICT JSON only — no markdown fences, no prose before or",
  "after — matching exactly:",
  '{"domain":string,"summary":string,"columnMeanings":[{"column":string,"meaning":string}],"insights":string[],"questions":string[]}',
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

function sanitiseSample(
  value: string | number | boolean | null | undefined,
): string | number | boolean | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean") return value;
  const s = value.trim().slice(0, MAX_TEXT);
  return s.length === 0 ? null : s;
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
      { error: "The interpreter needs a dataset name, row count and at least one column." },
      { status: 400 },
    );
  }

  const payload = {
    datasetName: parsed.data.datasetName,
    rowCount: parsed.data.rowCount,
    columns: parsed.data.columns.map((col) => ({
      name: col.name,
      type: col.type,
      role: col.role ?? null,
      presentation: col.presentation ?? null,
      distinct: col.distinct ?? null,
      nulls: col.nulls ?? 0,
      sample: (col.sample ?? [])
        .slice(0, MAX_SAMPLES)
        .map(sanitiseSample),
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
        { error: "The interpreter did not reply with structured JSON." },
        { status: 502 },
      );
    }

    let json: unknown;
    try {
      json = JSON.parse(jsonText);
    } catch {
      return NextResponse.json(
        { error: "The interpreter's reply could not be parsed." },
        { status: 502 },
      );
    }

    const interpretation = interpretationSchema.safeParse(json);
    if (!interpretation.success) {
      return NextResponse.json(
        { error: "The interpreter's reply was missing required fields." },
        { status: 502 },
      );
    }

    return NextResponse.json({ interpretation: interpretation.data });
  } catch (error) {
    console.warn("[atelier] interpret failed:", error);
    return NextResponse.json(
      { error: "The interpreter could not be reached. Deterministic statistics remain available." },
      { status: 502 },
    );
  }
}
