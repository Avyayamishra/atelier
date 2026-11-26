/**
 * ATELIER — THE ANALYST · DETERMINISTIC FALLBACKS
 *
 * The analyst must never depend on the language model. This module is
 * the offline brain: a keyword router that turns a question into the
 * same structured plan shape the /api/assistant/plan route produces;
 * sentence templates that phrase computed facts into honest prose; and
 * the rule-based dashboard critique. Same house rule as everywhere else
 * — these templates only arrange numbers the engine already computed.
 */

import { resolveDataset } from "@/engines/data";
import { aggregateLabel } from "@/engines/data/aggregate-utils";
import { correlationLabel, formatByPresentation } from "@/lib/format";
import type { DatasetRecord } from "@/lib/projects/types";
import type {
  AssistantChartSpec,
  AssistantExplainDto,
  AssistantFactDto,
  AssistantPlanDto,
  AssistantPlanOp,
  CritiqueDatasetContext,
  CritiqueDashboardContext,
  CritiqueSuggestionDto,
} from "@/lib/ai/types";
import { pickDate, pickDimension, pickGrain, pickMeasure, findColumn } from "./execute";

/* ------------------------------------------------------------------ *
 * Question → plan (the offline planner)
 * ------------------------------------------------------------------ */

/** Normalised token form of a column name for question matching. */
function token(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Columns the question explicitly mentions (measures and dimensions). */
function mentionedColumns(question: string, ds: DatasetRecord): { measure?: string; dimension?: string; date?: string } {
  const q = ` ${token(question)} `;
  const resolved = resolveDataset(ds);
  let measure: string | undefined;
  let dimension: string | undefined;
  let date: string | undefined;
  for (const column of resolved.columns) {
    const t = token(column.name);
    if (!t || t.length < 3) continue;
    if (!q.includes(` ${t} `)) continue;
    if (column.type === "number" && !measure) measure = column.name;
    else if (column.type === "date" && !date) date = column.name;
    else if (column.type !== "number" && !dimension) dimension = column.name;
  }
  return { measure, dimension, date };
}

const has = (question: string, ...patterns: RegExp[]): boolean =>
  patterns.some((p) => p.test(question));

/**
 * The offline planner: a conservative keyword router that produces the
 * same plan shape the language model would. It reads column names the
 * question mentions and falls back to the study's most meaningful ones.
 */
export function fallbackPlan(question: string, ds: DatasetRecord): AssistantPlanDto {
  const report = resolveDataset(ds).intelligence;
  const mentioned = mentionedColumns(question, ds);
  const measure = mentioned.measure ?? pickMeasure(ds);
  const dimension = mentioned.dimension ?? pickDimension(ds);
  const dateField = mentioned.date ?? pickDate(ds);
  const grain = pickGrain(ds);
  const ops: AssistantPlanOp[] = [];
  let chart: AssistantChartSpec | null = null;
  let headline = "Reading the dataset";
  const followUps: string[] = [];

  const temporal = dateField !== null;

  // "build a dashboard" — the board intent, answered by the generator
  if (has(question, /\b(dashboard|board|report)\b/i, /\bfor (management|executives|leadership)\b/i)) {
    return {
      intent: "board",
      headline: "A management board from the deterministic composer",
      ops: [],
      chart: null,
      addToCanvas: false,
      followUps: [
        measure ? `Which ${dimension ?? "category"} has the highest ${measure}?` : "What stands out?",
        temporal ? "Compare this month with last month" : "What are the headline figures?",
        "Find unusual patterns",
      ],
    };
  }

  // "why did it change" — trend + contribution
  if (has(question, /\bwhy\b/i, /what (caused|drove|explains)/i, /\bdrivers?\b/i, /root cause/i)) {
    if (temporal && measure) {
      ops.push({ op: "trend", measure, dateField, grain });
      ops.push({ op: "contribution", measure, dimension: dimension ?? undefined, dateField, grain });
      headline = `Attributing the change in ${measure}`;
      followUps.push(`Which ${dimension ?? "category"} leads ${measure}?`);
    } else {
      ops.push({ op: "aggregate", measure, dimension: dimension ?? undefined });
      headline = "Comparing the groups";
    }
  }
  // explicit comparison asks
  else if (has(question, /\bcompar/i, /\bversus\b|\bvs\.?\b/i, /last (month|period|quarter|week)/i, /previous (month|period|quarter|week)/i, /month over month|\bmom\b/i)) {
    if (temporal) {
      ops.push({ op: "compare", measure, dateField, grain });
      ops.push({ op: "trend", measure, dateField, grain });
      headline = `Comparing the latest ${grain} with the one before`;
      followUps.push(`Why did ${measure ?? "the total"} change?`);
    } else {
      ops.push({ op: "aggregate", measure, dimension: dimension ?? undefined });
      headline = "Comparing the groups";
    }
  }
  // anomalies
  else if (has(question, /anomal/i, /unusual|strange|odd|weird/i, /outlier/i, /pattern/i)) {
    ops.push({ op: "anomaly", measure, dateField: dateField ?? undefined, grain });
    if (temporal && measure) ops.push({ op: "trend", measure, dateField, grain });
    headline = `Scanning ${measure ?? "the series"} for unusual values`;
    followUps.push(`Why did ${measure ?? "the series"} move?`);
  }
  // correlations
  else if (has(question, /correlat/i, /relate|relationship|associated/i, /\bdrivers of\b/i)) {
    const pair = report.relationships.find((rel) => rel.correlation !== undefined);
    ops.push({
      op: "correlation",
      fieldA: pair?.a ?? measure ?? undefined,
      fieldB: pair?.b ?? report.measures[1] ?? undefined,
    });
    headline = "Testing the relationship between the leading measures";
    followUps.push("What are the headline figures?");
  }
  // rankings
  else if (has(question, /\b(top|best|worst|most|least|bottom|leading|rank)\b/i, /which .* (highest|lowest|largest|smallest|biggest)/i)) {
    const direction = has(question, /\b(worst|least|bottom|lowest|smallest)\b/i) ? "bottom" : "top";
    ops.push({ op: "topn", measure, dimension: dimension ?? undefined, n: 5, direction });
    headline = `Ranking ${dimension ?? "the categories"} by ${measure ?? "value"}`;
    followUps.push(`Why did the leader reach the top?`);
  }
  // distributions
  else if (has(question, /distribut/i, /\bspread\b|\brange\b/i, /\b(average|mean|median|typical|variance)\b/i)) {
    ops.push({ op: "distribution", measure });
    headline = `Describing how ${measure ?? "the values"} are distributed`;
    followUps.push("Find unusual patterns");
  }
  // trends / declines / growth
  else if (has(question, /declin|drop|fall|decreas/i, /grow|increas|improv/i, /trend|over time|performance/i, /by (month|quarter|week|year)/i)) {
    if (temporal) {
      ops.push({ op: "trend", measure, dateField, grain });
      ops.push({ op: "contribution", measure, dimension: dimension ?? undefined, dateField, grain });
      headline = `Following ${measure ?? "the total"} across ${grain}s`;
      followUps.push(`Which ${dimension ?? "category"} moved it most?`);
    } else {
      ops.push({ op: "aggregate", measure, dimension: dimension ?? undefined });
      headline = "Comparing the groups";
    }
  }
  // chart creation
  else if (has(question, /\bchart\b|\bplot\b|\bgraph\b/i, /\bvisuali[sz]e?\b/i, /show .* by/i, /\bdraw\b/i)) {
    const isTemporal = dimension !== null && findColumn(resolveDataset(ds), dimension)?.type === "date";
    const kind = isTemporal ? "line" : has(question, /share|composition|proportion|percentage of total/i) ? "donut" : "bar";
    ops.push({ op: "aggregate", measure, dimension: dimension ?? undefined });
    chart = {
      kind,
      dimension: dimension ?? undefined,
      measure: measure ?? undefined,
      agg: "sum",
      dateGrain: isTemporal ? grain : undefined,
    };
    headline = `Preparing ${kind === "line" ? "a trend" : kind === "donut" ? "a composition" : "a ranking"} of ${measure ?? "rows"}${dimension ? ` by ${dimension}` : ""}`;
  }
  // default: the shape of the whole dataset
  else {
    ops.push({ op: "aggregate", measure, dimension: dimension ?? undefined });
    if (temporal && measure) ops.push({ op: "trend", measure, dateField, grain });
    headline = `How ${measure ?? "the rows"} divide by ${dimension ?? "their groups"}`;
    followUps.push("Find unusual patterns");
  }

  if (followUps.length < 2 && temporal) followUps.push("Compare this month with last month");
  if (followUps.length < 2 && measure && dimension) {
    followUps.push(`Which ${dimension} has the highest ${measure}?`);
  }

  return {
    intent: chart ? "chart" : "answer",
    headline,
    ops: ops.slice(0, 3),
    chart,
    addToCanvas: chart !== null,
    followUps: followUps.slice(0, 3),
  };
}

/* ------------------------------------------------------------------ *
 * Facts → prose (the offline phrasing)
 * ------------------------------------------------------------------ */

function fmt(n: number, presentation?: string, currencySymbol?: string): string {
  return formatByPresentation(n, presentation as never, currencySymbol);
}

function pct(n: number): string {
  const sign = n > 0 ? "+" : "";
  return `${sign}${n.toFixed(1)}%`;
}

/** The deterministic narration of computed facts — used when the AI is unreachable. */
export function fallbackExplain(
  mode: "answer" | "insights" | "summary",
  question: string,
  facts: AssistantFactDto[],
  datasetName: string,
): AssistantExplainDto {
  const bullets: string[] = [];
  const paragraphs: string[] = [];
  let headline = "What the data says";

  for (const fact of facts) {
    switch (fact.kind) {
      case "metric":
        bullets.push(`${fact.label}: ${fmt(fact.value, fact.presentation, fact.currencySymbol)}`);
        break;
      case "points": {
        const top = fact.points[0];
        if (top) {
          bullets.push(
            `${top.label} leads ${fact.measure} at ${fmt(top.value, fact.presentation, fact.currencySymbol)}${
              fact.topShare ? ` (${(fact.topShare * 100).toFixed(0)}% of the total)` : ""
            }`,
          );
        }
        break;
      }
      case "trend": {
        const change =
          fact.changePct === undefined ? "a flat series" : `${pct(fact.changePct)} overall`;
        headline = `${fact.measure} moved ${change === "a flat series" ? "sideways" : fact.changePct && fact.changePct >= 0 ? "up" : "down"} across ${fact.points.length} ${fact.grain}s`;
        paragraphs.push(
          `${fact.measure} went from ${fmt(fact.first.value, fact.presentation, fact.currencySymbol)} (${fact.first.label}) to ${fmt(fact.last.value, fact.presentation, fact.currencySymbol)} (${fact.last.label}) — ${change}. The peak was ${fmt(fact.peak.value, fact.presentation, fact.currencySymbol)} in ${fact.peak.label}.`,
        );
        break;
      }
      case "comparison": {
        headline = `${fact.toLabel} vs ${fact.fromLabel}: ${
          fact.changePct === undefined ? "no comparable base" : pct(fact.changePct)
        }`;
        paragraphs.push(
          `${fact.toLabel} closed at ${fmt(fact.toValue, fact.presentation, fact.currencySymbol)} against ${fmt(fact.fromValue, fact.presentation, fact.currencySymbol)} in ${fact.fromLabel}${
            fact.changePct !== undefined ? ` — a move of ${pct(fact.changePct)}` : ""
          }.`,
        );
        break;
      }
      case "contribution": {
        const lead = fact.movers[0];
        if (lead) {
          headline = `${lead.name} moved ${fact.measure} the most`;
          paragraphs.push(
            `Between ${fact.fromLabel} and ${fact.toLabel}, ${lead.name} went from ${fmt(lead.from, fact.presentation, fact.currencySymbol)} to ${fmt(lead.to, fact.presentation, fact.currencySymbol)} (${lead.delta >= 0 ? "+" : ""}${fmt(lead.delta, fact.presentation, fact.currencySymbol)}${
              lead.deltaPct !== undefined ? `, ${pct(lead.deltaPct)}` : ""
            }). ${fact.note ?? ""}`,
          );
        }
        for (const mover of fact.movers.slice(0, 4)) {
          bullets.push(
            `${mover.name}: ${fmt(mover.from, fact.presentation, fact.currencySymbol)} → ${fmt(mover.to, fact.presentation, fact.currencySymbol)} (${mover.delta >= 0 ? "+" : ""}${fmt(mover.delta, fact.presentation, fact.currencySymbol)})`,
          );
        }
        break;
      }
      case "correlation":
        bullets.push(
          `${fact.a} ↔ ${fact.b}: r = ${fact.r.toFixed(2)} (${correlationLabel(fact.r)}, ${fact.n.toLocaleString()} pairs)`,
        );
        break;
      case "anomalies": {
        if (fact.anomalies.length === 0) {
          bullets.push(`No unusual values in ${fact.measure} (${fact.note ?? ""})`);
        } else {
          headline = `${fact.anomalies.length} unusual ${fact.measure} value${fact.anomalies.length === 1 ? "" : "s"}`;
          const lead = fact.anomalies[0];
          bullets.push(
            `${lead.label}: ${fmt(lead.value, fact.presentation, fact.currencySymbol)} (${lead.z.toFixed(1)}σ from the ${fmt(fact.baseline, fact.presentation, fact.currencySymbol)} baseline)`,
          );
        }
        break;
      }
      case "distribution":
        bullets.push(
          `${fact.field}: median ${fmt(fact.stats.median, fact.presentation, fact.currencySymbol)}, mean ${fmt(fact.stats.mean, fact.presentation, fact.currencySymbol)}, range ${fmt(fact.stats.min, fact.presentation, fact.currencySymbol)}–${fmt(fact.stats.max, fact.presentation, fact.currencySymbol)}`,
        );
        break;
    }
  }

  if (mode === "summary") {
    headline = `Executive summary of ${datasetName}`;
    paragraphs.unshift(`${facts.length} headline figures computed from ${datasetName}:`);
  } else if (mode === "insights") {
    headline = `What stands out in ${datasetName}`;
  } else if (paragraphs.length === 0 && bullets.length > 0) {
    headline = `${datasetName}: ${bullets.length} finding${bullets.length === 1 ? "" : "s"}`;
  }

  if (paragraphs.length === 0 && bullets.length > 0) {
    paragraphs.push(`Computed from ${datasetName}.`);
  }

  return { headline, paragraphs, bullets: bullets.slice(0, 6) };
}

/* ------------------------------------------------------------------ *
 * Starter questions (from the deterministic study)
 * ------------------------------------------------------------------ */

/** Three or four sharp questions the active dataset can genuinely answer. */
export function starterQuestions(ds: DatasetRecord): string[] {
  const report = resolveDataset(ds).intelligence;
  const measure = report.measures[0] ?? null;
  const dimension = pickDimension(ds);
  const hasDate = report.dateColumns.length > 0;
  const questions: string[] = [];

  if (measure && dimension) {
    questions.push(`Which ${dimension} has the highest ${measure}?`);
  }
  if (measure && hasDate) {
    questions.push(`Why did ${measure} change recently?`);
    questions.push("Compare this month with last month");
  }
  if (measure) {
    questions.push(`Find unusual patterns in ${measure}`);
  }
  if (questions.length < 3) {
    questions.push("What are the headline figures?");
    questions.push("Build a dashboard for management");
  }
  return questions.slice(0, 4);
}

/* ------------------------------------------------------------------ *
 * The offline dashboard critique (rule-based)
 * ------------------------------------------------------------------ */

/**
 * The rule-based critic: it reads what the board has — and what the
 * dataset offers that the board lacks — and proposes deterministic,
 * applicable improvements. Used verbatim when the model is unreachable,
 * and as the guard rail for its suggestions.
 */
export function fallbackCritique(
  dataset: CritiqueDatasetContext,
  dashboard: CritiqueDashboardContext,
): { summary: string; suggestions: CritiqueSuggestionDto[] } {
  const suggestions: CritiqueSuggestionDto[] = [];
  let counter = 0;
  const id = () => `sug-local-${(counter += 1)}`;

  if (!dashboard.exists) {
    return {
      summary: `No board exists yet — the deterministic composer can build one from ${dataset.name} in a single pass.`,
      suggestions: [
        {
          id: id(),
          title: "Generate the board",
          reason: "Every board begins with the composer's study: headline figures, trends, comparisons and a table, all explained.",
          action: { type: "regenerate" },
        },
      ],
    };
  }

  const chartNodes = dashboard.nodes.filter((n) => n.kind === "chart");
  const hasTemporalChart = chartNodes.some(
    (n) => n.dimension !== undefined && dataset.intelligence.dateColumns.includes(n.dimension),
  );
  const hasKpi = dashboard.nodes.some((n) => n.kind === "metric");
  const hasFilter = dashboard.hasFilters;
  const primaryMeasure = dataset.intelligence.measures[0];
  const primaryDimension = dataset.intelligence.dimensions[0];

  if (dataset.intelligence.dateColumns.length > 0 && !hasTemporalChart && primaryMeasure) {
    suggestions.push({
      id: id(),
      title: "Add a trend chart",
      reason: `The board never shows ${primaryMeasure} over time, yet ${dataset.intelligence.dateColumns[0]} exists — management will ask what changed.`,
      action: {
        type: "add-chart",
        chart: {
          kind: "line",
          dimension: dataset.intelligence.dateColumns[0],
          measure: primaryMeasure,
          agg: "sum",
        },
      },
    });
  }

  if (!hasKpi && primaryMeasure) {
    suggestions.push({
      id: id(),
      title: "Lead with a KPI card",
      reason: `A board should state its headline before charting it — total ${primaryMeasure} answers the first question every reader has.`,
      action: { type: "add-kpi", measure: primaryMeasure, agg: "sum" },
    });
  }

  if (!hasFilter && primaryDimension) {
    suggestions.push({
      id: id(),
      title: "Add a filter control",
      reason: `One ${primaryDimension} filter lets readers answer their own questions without leaving the board.`,
      action: { type: "add-filter", field: primaryDimension, style: "pills" },
    });
  }

  if (chartNodes.length > 0 && chartNodes.length < 3 && primaryDimension && primaryMeasure) {
    suggestions.push({
      id: id(),
      title: "Show the ranking",
      reason: `A ranking of ${primaryMeasure} by ${primaryDimension} gives the board a focus — who or what leads.`,
      action: {
        type: "add-chart",
        chart: { kind: "hbar", dimension: primaryDimension, measure: primaryMeasure, agg: "sum" },
      },
    });
  }

  if (dashboard.nodes.length > 14 && dashboard.pageCount === 1) {
    suggestions.push({
      id: id(),
      title: "Consider a second page",
      reason: `${dashboard.nodes.length} elements on one sheet is a dense read — a second page keeps the headline calm.`,
      action: { type: "regenerate" },
    });
  }

  const summary =
    suggestions.length === 0
      ? `The board is well-rounded: ${dashboard.nodes.length} elements across ${dashboard.pageCount} page${dashboard.pageCount === 1 ? "" : "s"}, with ${hasFilter ? "filters in place" : "no filters yet"}.`
      : `${suggestions.length} improvement${suggestions.length === 1 ? "" : "s"} computed from what the board has — and what it lacks.`;

  return { summary, suggestions };
}

/** Guard: keep only suggestions whose fields exist in the dataset. */
export function sanitizeCritique(
  suggestions: CritiqueSuggestionDto[],
  dataset: CritiqueDatasetContext,
): CritiqueSuggestionDto[] {
  const columnNames = new Set(dataset.columns.map((c) => c.name.toLowerCase()));
  const out: CritiqueSuggestionDto[] = [];
  for (const suggestion of suggestions.slice(0, 4)) {
    const action = suggestion.action;
    if (action.type === "add-chart") {
      const dimensionOk =
        action.chart.dimension === undefined || columnNames.has(action.chart.dimension.toLowerCase());
      const measureOk =
        action.chart.measure === undefined || columnNames.has(action.chart.measure.toLowerCase());
      if (!dimensionOk || !measureOk) continue;
    } else if (action.type === "add-kpi") {
      if (!columnNames.has(action.measure.toLowerCase())) continue;
    } else if (action.type === "add-filter") {
      if (!columnNames.has(action.field.toLowerCase())) continue;
    }
    out.push(suggestion);
  }
  return out;
}

/** aggregateLabel re-export for consumers building titles. */
export { aggregateLabel };
