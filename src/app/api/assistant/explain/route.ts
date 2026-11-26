import { NextResponse } from "next/server";
import { z } from "zod";
import ZAI from "z-ai-web-dev-sdk";

/**
 * ATELIER — THE ANALYST · VOICE (advisory, step 3)
 *
 * The language model receives FACTS — statistics already computed
 * on-device by the deterministic executor — and words what they mean.
 * It never computes, never estimates, never invents: every number it
 * cites arrives in this request and returns verbatim (lightly rounded
 * for readability at most). This route is the only place prose is
 * written; the numbers themselves were decided before it was called.
 */

const pointSchema = z.object({ label: z.string().min(1).max(80), value: z.number() });

const factSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("metric"),
    label: z.string().min(1).max(120),
    value: z.number(),
    presentation: z.string().max(24).optional(),
    currencySymbol: z.string().max(8).optional(),
    sub: z.string().max(120).optional(),
  }),
  z.object({
    kind: z.literal("points"),
    label: z.string().min(1).max(120),
    dimension: z.string().min(1).max(80),
    measure: z.string().min(1).max(80),
    agg: z.string().max(24),
    presentation: z.string().max(24).optional(),
    currencySymbol: z.string().max(8).optional(),
    points: z.array(pointSchema).max(16),
    topShare: z.number().optional(),
    note: z.string().max(160).optional(),
  }),
  z.object({
    kind: z.literal("trend"),
    label: z.string().min(1).max(120),
    measure: z.string().min(1).max(80),
    grain: z.string().max(12),
    presentation: z.string().max(24).optional(),
    currencySymbol: z.string().max(8).optional(),
    points: z.array(pointSchema).max(24),
    first: pointSchema,
    last: pointSchema,
    changePct: z.number().optional(),
    peak: pointSchema,
    trough: pointSchema,
    note: z.string().max(160).optional(),
  }),
  z.object({
    kind: z.literal("comparison"),
    label: z.string().min(1).max(120),
    fromLabel: z.string().min(1).max(80),
    fromValue: z.number(),
    toLabel: z.string().min(1).max(80),
    toValue: z.number(),
    changePct: z.number().optional(),
    presentation: z.string().max(24).optional(),
    currencySymbol: z.string().max(8).optional(),
    note: z.string().max(160).optional(),
  }),
  z.object({
    kind: z.literal("contribution"),
    label: z.string().min(1).max(120),
    dimension: z.string().min(1).max(80),
    measure: z.string().min(1).max(80),
    presentation: z.string().max(24).optional(),
    currencySymbol: z.string().max(8).optional(),
    fromLabel: z.string().min(1).max(80),
    toLabel: z.string().min(1).max(80),
    movers: z
      .array(
        z.object({
          name: z.string().min(1).max(80),
          from: z.number(),
          to: z.number(),
          delta: z.number(),
          deltaPct: z.number().optional(),
        }),
      )
      .max(8),
    note: z.string().max(160).optional(),
  }),
  z.object({
    kind: z.literal("correlation"),
    label: z.string().min(1).max(160),
    a: z.string().min(1).max(80),
    b: z.string().min(1).max(80),
    r: z.number(),
    n: z.number().int().min(0),
    note: z.string().max(160).optional(),
  }),
  z.object({
    kind: z.literal("anomalies"),
    label: z.string().min(1).max(120),
    measure: z.string().min(1).max(80),
    method: z.string().max(80),
    baseline: z.number(),
    presentation: z.string().max(24).optional(),
    currencySymbol: z.string().max(8).optional(),
    anomalies: z
      .array(z.object({ label: z.string().max(80), value: z.number(), z: z.number() }))
      .max(8),
    note: z.string().max(160).optional(),
  }),
  z.object({
    kind: z.literal("distribution"),
    label: z.string().min(1).max(120),
    field: z.string().min(1).max(80),
    presentation: z.string().max(24).optional(),
    currencySymbol: z.string().max(8).optional(),
    stats: z.object({
      n: z.number().int().min(0),
      mean: z.number(),
      median: z.number(),
      stdDev: z.number(),
      min: z.number(),
      max: z.number(),
      p25: z.number(),
      p75: z.number(),
      outliers: z.number().int().min(0),
    }),
    note: z.string().max(160).optional(),
  }),
]);

const requestSchema = z.object({
  mode: z.enum(["answer", "insights", "summary"]),
  question: z.string().min(1).max(400),
  intent: z.string().max(80),
  dataset: z.object({ name: z.string().min(1).max(80), rowCount: z.number().int().min(0) }),
  facts: z.array(factSchema).min(1).max(8),
});

const explanationSchema = z.object({
  headline: z.string().min(1).max(140),
  paragraphs: z.array(z.string().min(1).max(400)).min(0).max(3),
  bullets: z.array(z.string().min(1).max(200)).min(0).max(6),
});

const SYSTEM_PROMPT = [
  "You are the Voice inside Atelier, a privacy-first data studio, and the last step of its analyst.",
  "You receive FACTS — statistics already computed on-device by its deterministic engine — and you",
  "write what they mean for the user.",
  "",
  "House rules, unbreakable:",
  "- You never compute. Cite numbers exactly as given (light rounding for readability is fine).",
  "- You never invent a number, a trend, a cause or a rank that is not in the facts.",
  "- If the facts do not answer something, say what they DO establish — never speculate.",
  "- Every quantitative claim must trace to a value in this request.",
  "",
  "Voice: calm, editorial English. Short, clear sentences. No exclamation marks, no filler,",
  "no hedging. Lead with the answer to the question, then the supporting detail.",
  "1-3 short paragraphs, then 2-4 crisp bullets for the numbers worth remembering.",
  "",
  "Modes:",
  '- "answer": explain the computed answer to the user\'s question.',
  '- "insights": narrate the discovered findings (facts are the findings).',
  '- "summary": an executive summary — headline figures, direction, leader, anything unusual.',
  "",
  "Respond with STRICT JSON only — no markdown fences — matching exactly:",
  '{"headline":string,"paragraphs":string[],"bullets":string[]}',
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
      { error: "The voice needs a mode, a question and at least one computed fact." },
      { status: 400 },
    );
  }

  const payload = parsed.data;

  try {
    const zai = await ZAI.create();
    const completion = await zai.chat.completions.create({
      messages: [
        { role: "assistant", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: JSON.stringify({
            mode: payload.mode,
            question: payload.question,
            intent: payload.intent,
            dataset: payload.dataset,
            facts: payload.facts,
          }),
        },
      ],
      thinking: { type: "disabled" },
    });

    const raw = completion.choices[0]?.message?.content ?? "";
    const jsonText = extractJson(raw);
    if (!jsonText) {
      return NextResponse.json(
        { error: "The voice did not reply with structured JSON." },
        { status: 502 },
      );
    }

    let json: unknown;
    try {
      json = JSON.parse(jsonText);
    } catch {
      return NextResponse.json(
        { error: "The voice's reply could not be parsed." },
        { status: 502 },
      );
    }

    const explanation = explanationSchema.safeParse(json);
    if (!explanation.success) {
      return NextResponse.json(
        { error: "The voice's reply was missing required fields." },
        { status: 502 },
      );
    }

    return NextResponse.json({ explanation: explanation.data });
  } catch (error) {
    console.warn("[atelier] assistant explain failed:", error);
    return NextResponse.json(
      { error: "The voice could not be reached. The deterministic phrasing stands in." },
      { status: 502 },
    );
  }
}
