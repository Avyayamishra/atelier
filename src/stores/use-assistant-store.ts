"use client";

/**
 * ATELIER — THE ANALYST STORE (phase 9)
 *
 * The conversational pipeline's conductor. Every question travels the
 * same grounded path: the model (or the offline router) translates it
 * into a structured plan; the deterministic engine executes that plan
 * against the filtered rows on-device; the model (or the template
 * fallback) then phrases the computed facts. The store also owns the
 * board actions: adding the chart it built, applying critique
 * suggestions, generating the management board, pinning an executive
 * summary card.
 *
 * AI never computes. It plans with column NAMES and phrases computed
 * FACTS. If it is unreachable, the offline brain answers in its place
 * with the same honesty.
 */

import { create } from "zustand";
import { toast } from "sonner";

import { resolveDataset } from "@/engines/data";
import { aiFetch, AiDisabledError, AI_OFF_MESSAGE } from "@/lib/privacy/ai-gate";
import { usePrivacyStore } from "@/stores/use-privacy-store";
import { effectiveFilters, describeFilter, liveFilterActive } from "@/engines/viz/filters";
import { executePlan, executeChart } from "@/engines/assistant/execute";
import { discoverInsights, executiveFacts } from "@/engines/assistant/insights";
import {
  fallbackPlan,
  fallbackExplain,
  fallbackCritique,
  sanitizeCritique,
} from "@/engines/assistant/fallback";
import type { ExecutedChart } from "@/engines/assistant/types";
import { useEditorStore } from "./use-editor-store";
import { useDesignStore } from "./use-design-store";
import type {
  AssistantExplainDto,
  AssistantExplainRequest,
  AssistantExplainResponse,
  AssistantFactDto,
  AssistantPlanDto,
  AssistantPlanRequest,
  AssistantPlanResponse,
  CritiqueRequest,
  CritiqueResponse,
  CritiqueSuggestionDto,
  SuggestionAction,
} from "@/lib/ai/types";
import type { CanvasNode, MetricBinding } from "@/engines/editor/types";

/* ------------------------------------------------------------------ *
 * Messages
 * ------------------------------------------------------------------ */

export interface ChatUserMessage {
  id: string;
  role: "user";
  at: number;
  text: string;
}

export interface ChatAnalystMessage {
  id: string;
  role: "analyst";
  at: number;
  question: string;
  intent: string;
  headline: string;
  paragraphs: string[];
  bullets: string[];
  facts: AssistantFactDto[];
  chart: ExecutedChart | null;
  followUps: string[];
  /** offer the deterministic board generator (management board asks) */
  offerGenerate: boolean;
  /** offer pinning the executive summary as an insight card */
  offerSummaryCard: boolean;
  provenance: { datasetName: string; rowCount: number; filters: number };
  /** true when the language model phrased the prose */
  phrasedByAi: boolean;
  /** node id once the chart was placed on the board */
  addedNodeId: string | null;
  /** critique suggestions attached to this message */
  suggestions: CritiqueSuggestionDto[];
  appliedSuggestionIds: string[];
  /** repairs the executor reported */
  notes: string[];
}

export type AssistantChatMessage = ChatUserMessage | ChatAnalystMessage;

type BusyStage = "planning" | "computing" | "explaining";

interface AssistantState {
  messages: AssistantChatMessage[];
  busy: { active: boolean; stage: BusyStage; label: string };
  /** ask a question in natural language — the full grounded pipeline */
  ask: (question: string) => Promise<void>;
  /** place the message's chart on the board as a live, editable node */
  addChartToBoard: (messageId: string) => void;
  /** run the deterministic board generator (management board asks) */
  generateBoard: () => void;
  /** automatic insight discovery on the active dataset */
  runInsights: () => Promise<void>;
  /** the executive summary of the active dataset */
  runSummary: () => Promise<void>;
  /** pin an executive summary message as an insight card on the board */
  addSummaryCard: (messageId: string) => void;
  /** read the board and propose deterministic improvements */
  runCritique: () => Promise<void>;
  /** apply one improvement suggestion (deterministic action) */
  applySuggestion: (messageId: string, suggestionId: string) => void;
  /** apply every suggestion of a message — the automatic redesign */
  applyAllSuggestions: (messageId: string) => void;
  /** start a fresh conversation */
  clear: () => void;
}

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

let messageCounter = 0;
function newMessageId(): string {
  messageCounter += 1;
  return `msg-${Date.now().toString(36)}-${messageCounter}`;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function postJson<T>(url: string, body: unknown, timeoutMs = 15_000): Promise<T> {
  // Phase 12 — the AI gate decides before any socket opens: with the
  // advisor off the call is refused locally and the offline brain answers.
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await aiFetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`${url} returned ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
}

/** The active dataset, resolved through the editor store. */
function activeDataset(): DatasetRecordLike | null {
  const editor = useEditorStore.getState();
  return editor.datasets.find((d) => d.id === editor.activeDatasetId) ?? editor.datasets[0] ?? null;
}

type DatasetRecordLike = ReturnType<typeof useEditorStore.getState>["datasets"][number];

/** The dashboard's live filter context for the current page. */
function liveRowFilters() {
  const editor = useEditorStore.getState();
  const design = useDesignStore.getState();
  return effectiveFilters(editor.dashboard, design.filterState, design.activePage);
}

/** Human descriptions of the active live filters (schema context, no data). */
function liveFilterDescriptions(): string[] {
  const design = useDesignStore.getState();
  return Object.values(design.filterState)
    .filter((live) => liveFilterActive(live))
    .map((live) => describeFilter(live))
    .slice(0, 8);
}

/** Where new board content should land: below the sheet's lowest element. */
function boardPlacement(kindHeight: number): { x: number; y: number } {
  const design = useDesignStore.getState();
  const doc = design.doc;
  if (!doc) return { x: 48, y: 48 };
  const nodes = doc.pages[design.activePage]?.nodes ?? [];
  if (nodes.length === 0) return { x: 48, y: 48 };
  const maxY = nodes.reduce((acc, n) => Math.max(acc, n.y + (n.hidden ? 0 : n.height)), 0);
  const y = maxY + 48;
  // grow the canvas when the new element would fall off the sheet
  if (y + kindHeight > design.canvas.height) {
    design.setCanvas({ height: y + kindHeight + 96 });
  }
  return { x: 48, y };
}

/** Place a prepared chart on the board as a live node (undoable, persisted). */
function placeChart(chart: ExecutedChart, question: string, rationale: string): string | null {
  const design = useDesignStore.getState();
  if (!design.doc) return null;
  const node = design.addElementAt("chart", chart.binding.chartKind, boardPlacement(320));
  if (!node) return null;
  design.updateNode(node.id, {
    binding: chart.binding,
    title: chart.title,
    name: chart.title,
    question,
    rationale,
  });
  return node.id;
}

/** Place a KPI card bound to a measure on the board. */
function placeKpi(datasetId: string, measure: string, agg: string): string | null {
  const design = useDesignStore.getState();
  if (!design.doc) return null;
  const editor = useEditorStore.getState();
  const ds = editor.datasets.find((d) => d.id === datasetId);
  const report = ds ? resolveDataset(ds).intelligence : null;
  const dateField = report?.dateColumns[0] ?? null;
  const dateGrain = report?.dateGrain?.grain ?? "month";
  const node = design.addElementAt("metric", undefined, boardPlacement(150));
  if (!node) return null;
  design.updateNode(node.id, {
    binding: {
      datasetId,
      mode: "measure",
      field: measure,
      agg: agg as MetricBinding["agg"],
      dateField,
      dateGrain: dateField ? dateGrain : null,
    } as MetricBinding,
    title: `Total ${measure}`,
    name: "KPI card",
    rationale: "Added by the analyst — the board should state its headline.",
  });
  return node.id;
}

/** Place a filter control bound to a field on the board. */
function placeFilter(datasetId: string, field: string, style: string | undefined): string | null {
  const design = useDesignStore.getState();
  if (!design.doc) return null;
  const node = design.addElementAt("filter", style ?? "pills", boardPlacement(72));
  if (!node) return null;
  design.updateNode(node.id, {
    binding: { datasetId, field, scope: "all-pages" },
    title: field,
    name: "Filter",
    rationale: "Added by the analyst — let readers answer their own questions.",
  });
  return node.id;
}

/** Apply one critique action — every branch is a deterministic mutation. */
function applyAction(action: SuggestionAction): boolean {
  const editor = useEditorStore.getState();
  const ds = activeDataset();
  if (!ds) {
    toast.error("No dataset is available for this improvement.");
    return false;
  }
  switch (action.type) {
    case "add-chart": {
      const filters = liveRowFilters();
      const chart = executeChart(ds, action.chart, filters);
      if (!chart) {
        toast.error("That chart could not be built from this dataset.");
        return false;
      }
      return placeChart(chart, "Suggested by the analyst", action.reason) !== null;
    }
    case "add-kpi":
      return placeKpi(ds.id, action.measure, action.agg ?? "sum") !== null;
    case "add-filter":
      return placeFilter(ds.id, action.field, action.style) !== null;
    case "retitle": {
      const design = useDesignStore.getState();
      design.setDocMeta({ title: action.title, subtitle: action.subtitle ?? undefined });
      return true;
    }
    case "regenerate":
      void useEditorStore.getState().generateDashboard();
      return true;
    default:
      return false;
  }
}

/* ------------------------------------------------------------------ *
 * The store
 * ------------------------------------------------------------------ */

export const useAssistantStore = create<AssistantState>((set, get) => ({
  messages: [],
  busy: { active: false, stage: "planning", label: "" },

  ask: async (question) => {
    const trimmed = question.trim();
    if (!trimmed || get().busy.active) return;

    const editor = useEditorStore.getState();
    const datasets = editor.datasets;
    if (datasets.length === 0) {
      toast.error("Nothing to study yet", {
        description: "Import a dataset first — the analyst only reads what the engine has computed.",
      });
      return;
    }
    const active = datasets.find((d) => d.id === editor.activeDatasetId) ?? datasets[0];
    const filters = liveRowFilters();
    const filterDescriptions = liveFilterDescriptions();

    set((s) => ({
      messages: [
        ...s.messages,
        { id: newMessageId(), role: "user", at: Date.now(), text: trimmed } satisfies ChatUserMessage,
      ],
      busy: { active: true, stage: "planning", label: "Planning the computation" },
    }));

    /* 1 — the plan (schema only; the offline router stands in on failure) */
    const planRequest: AssistantPlanRequest = {
      question: trimmed,
      datasets: datasets.slice(0, 6).map((d) => {
        const resolved = resolveDataset(d);
        const roles = new Map(resolved.profile.columns.map((c) => [c.name, c.role]));
        return {
          id: d.id,
          name: d.name,
          rowCount: d.rowCount,
          isPrimary: d.id === active.id,
          columns: resolved.columns.slice(0, 40).map((c) => ({
            name: c.name,
            type: c.type,
            role: roles.get(c.name),
            presentation: c.presentation,
            distinct: resolved.profile.columns.find((p) => p.name === c.name)?.distinct ?? null,
          })),
        };
      }),
      activeFilters: filterDescriptions,
    };

    let plan: AssistantPlanDto;
    try {
      const data = await postJson<AssistantPlanResponse>("/api/assistant/plan", planRequest, 16_000);
      if (!data.plan) throw new Error(data.error ?? "no plan");
      plan = data.plan;
    } catch {
      plan = fallbackPlan(trimmed, active);
    }

    /* 2 — the board intent is answered by the deterministic generator */
    if (plan.intent === "board") {
      set({ busy: { active: false, stage: "planning", label: "" } });
      set((s) => ({
        messages: [
          ...s.messages,
          {
            id: newMessageId(),
            role: "analyst",
            at: Date.now(),
            question: trimmed,
            intent: "board",
            headline: "A management board, composed deterministically",
            paragraphs: [
              `The composer will build the board from “${active.name}”: headline figures first, then the trend, comparisons, composition and a table — every element carrying its own rationale on the sheet.`,
            ],
            bullets: [],
            facts: [],
            chart: null,
            followUps: plan.followUps,
            offerGenerate: true,
            offerSummaryCard: false,
            provenance: { datasetName: active.name, rowCount: active.rowCount, filters: filters.length },
            phrasedByAi: false,
            addedNodeId: null,
            suggestions: [],
            appliedSuggestionIds: [],
            notes: [],
          } satisfies ChatAnalystMessage,
        ],
      }));
      return;
    }

    /* 3 — deterministic execution against the filtered rows */
    set({ busy: { active: true, stage: "computing", label: "Computing on-device" } });
    await wait(220);
    const executed = executePlan(datasets, plan, filters);

    /* 4 — the phrasing (facts only; templates stand in on failure) */
    set({ busy: { active: true, stage: "explaining", label: "Composing the explanation" } });
    const targetId = plan.ops.find((op) => op.datasetId)?.datasetId ?? active.id;
    const target = datasets.find((d) => d.id === targetId) ?? active;
    let phrasedByAi = false;
    let explanation: AssistantExplainDto;

    if (executed.facts.length === 0 && !executed.chart) {
      explanation = {
        headline: plan.headline,
        paragraphs: [
          `The plan could not be answered from “${target.name}” — ${executed.notes[0] ?? "the needed columns are not present in this dataset."} Try the Intelligence panel to see what this dataset can answer.`,
        ],
        bullets: [],
      };
    } else {
      try {
        const request: AssistantExplainRequest = {
          mode: "answer",
          question: trimmed,
          intent: plan.intent,
          dataset: { name: target.name, rowCount: executed.rowCount || target.rowCount },
          facts: executed.facts.slice(0, 8),
        };
        const data = await postJson<AssistantExplainResponse>("/api/assistant/explain", request, 16_000);
        if (!data.explanation) throw new Error(data.error ?? "no explanation");
        explanation = data.explanation;
        phrasedByAi = true;
      } catch {
        explanation = fallbackExplain("answer", trimmed, executed.facts, target.name);
      }
    }

    set({ busy: { active: false, stage: "planning", label: "" } });
    set((s) => ({
      messages: [
        ...s.messages,
        {
          id: newMessageId(),
          role: "analyst",
          at: Date.now(),
          question: trimmed,
          intent: plan.intent,
          headline: explanation.headline,
          paragraphs: explanation.paragraphs.slice(0, 3),
          bullets: explanation.bullets.slice(0, 6),
          facts: executed.facts,
          chart: executed.chart,
          followUps: plan.followUps.slice(0, 3),
          offerGenerate: false,
          offerSummaryCard: false,
          provenance: { datasetName: target.name, rowCount: executed.rowCount || target.rowCount, filters: filters.length },
          phrasedByAi,
          addedNodeId: null,
          suggestions: [],
          appliedSuggestionIds: [],
          notes: executed.notes.slice(0, 3),
        } satisfies ChatAnalystMessage,
      ],
    }));
  },

  addChartToBoard: (messageId) => {
    const design = useDesignStore.getState();
    if (!design.doc) {
      toast.error("No board to place the chart on", {
        description: "Generate a dashboard first — then the analyst can pin charts to it.",
      });
      return;
    }
    const message = get().messages.find((m) => m.id === messageId);
    if (!message || message.role !== "analyst" || !message.chart) return;
    if (message.addedNodeId) return;
    const nodeId = placeChart(message.chart, message.question, `Added by the analyst — ${message.headline}`);
    if (!nodeId) {
      toast.error("The chart could not be placed.");
      return;
    }
    set((s) => ({
      messages: s.messages.map((m) =>
        m.id === messageId && m.role === "analyst" ? { ...m, addedNodeId: nodeId } : m,
      ),
    }));
    toast.success("Chart placed on the board", {
      description: "It stays live and editable — filters and drilling apply like any element.",
    });
  },

  generateBoard: () => {
    void useEditorStore.getState().generateDashboard();
  },

  runInsights: async () => {
    if (get().busy.active) return;
    const ds = activeDataset();
    if (!ds) {
      toast.error("Nothing to study yet", {
        description: "Import a dataset first — the analyst only reads what the engine has computed.",
      });
      return;
    }
    const filters = liveRowFilters();

    set({ busy: { active: true, stage: "computing", label: "Scanning for what stands out" } });
    await wait(200);
    const insights = discoverInsights(ds, filters);

    set({ busy: { active: true, stage: "explaining", label: "Composing the findings" } });
    let phrasedByAi = false;
    let headline = `What stands out in ${ds.name}`;
    let paragraphs: string[] = [];
    let bullets: string[] = insights.map((i) => i.title);

    if (insights.length === 0) {
      paragraphs = [
        `Nothing unusual surfaced in “${ds.name}” — no strong trend, concentration, anomaly or correlation crossed the thresholds. That is itself a finding: the dataset reads steady.`,
      ];
    } else {
      paragraphs = [insights.map((i) => i.detail).slice(0, 3).join(" ")];
      try {
        const data = await postJson<AssistantExplainResponse>(
          "/api/assistant/explain",
          {
            mode: "insights",
            question: "Find unusual patterns",
            intent: "insights",
            dataset: { name: ds.name, rowCount: ds.rowCount },
            facts: insights.map((i) => i.fact).slice(0, 8),
          } satisfies AssistantExplainRequest,
          16_000,
        );
        if (data.explanation) {
          headline = data.explanation.headline;
          paragraphs = data.explanation.paragraphs.slice(0, 3);
          bullets = data.explanation.bullets.slice(0, 6);
          phrasedByAi = true;
        }
      } catch {
        // the deterministic findings already stand
      }
    }

    set({ busy: { active: false, stage: "planning", label: "" } });
    set((s) => ({
      messages: [
        ...s.messages,
        {
          id: newMessageId(),
          role: "analyst",
          at: Date.now(),
          question: "Find unusual patterns",
          intent: "insights",
          headline,
          paragraphs,
          bullets,
          facts: insights.map((i) => i.fact),
          chart: null,
          followUps: insights.map((i) => i.followUp).slice(0, 3),
          offerGenerate: false,
          offerSummaryCard: false,
          provenance: { datasetName: ds.name, rowCount: ds.rowCount, filters: filters.length },
          phrasedByAi,
          addedNodeId: null,
          suggestions: [],
          appliedSuggestionIds: [],
          notes: [],
        } satisfies ChatAnalystMessage,
      ],
    }));
  },

  runSummary: async () => {
    if (get().busy.active) return;
    const ds = activeDataset();
    if (!ds) {
      toast.error("Nothing to summarise yet", { description: "Import a dataset first." });
      return;
    }
    const filters = liveRowFilters();

    set({ busy: { active: true, stage: "computing", label: "Assembling the headline figures" } });
    await wait(200);
    const material = executiveFacts(ds, filters);

    set({ busy: { active: true, stage: "explaining", label: "Writing the summary" } });
    let phrasedByAi = false;
    let explanation = fallbackExplain("summary", "Summarise this dataset for me", material.facts, material.datasetName);
    if (material.facts.length > 0) {
      try {
        const data = await postJson<AssistantExplainResponse>(
          "/api/assistant/explain",
          {
            mode: "summary",
            question: "Write the executive summary",
            intent: "summary",
            dataset: { name: material.datasetName, rowCount: material.rowCount },
            facts: material.facts.slice(0, 8),
          } satisfies AssistantExplainRequest,
          16_000,
        );
        if (data.explanation) {
          explanation = data.explanation;
          phrasedByAi = true;
        }
      } catch {
        // the deterministic summary stands
      }
    }

    set({ busy: { active: false, stage: "planning", label: "" } });
    set((s) => ({
      messages: [
        ...s.messages,
        {
          id: newMessageId(),
          role: "analyst",
          at: Date.now(),
          question: "Write the executive summary",
          intent: "summary",
          headline: explanation.headline,
          paragraphs: explanation.paragraphs.slice(0, 3),
          bullets: explanation.bullets.slice(0, 6),
          facts: material.facts,
          chart: null,
          followUps: [
            "What changed recently?",
            material.facts.length > 0 ? "Build a dashboard for management" : "What stands out?",
          ].slice(0, 3),
          offerGenerate: false,
          offerSummaryCard: true,
          provenance: { datasetName: material.datasetName, rowCount: material.rowCount, filters: filters.length },
          phrasedByAi,
          addedNodeId: null,
          suggestions: [],
          appliedSuggestionIds: [],
          notes: [],
        } satisfies ChatAnalystMessage,
      ],
    }));
  },

  addSummaryCard: (messageId) => {
    const design = useDesignStore.getState();
    if (!design.doc) {
      toast.error("No board to pin the summary on", {
        description: "Generate a dashboard first.",
      });
      return;
    }
    const message = get().messages.find((m) => m.id === messageId);
    if (!message || message.role !== "analyst") return;

    const lines = [
      message.headline,
      ...message.paragraphs.map((p) => p),
      ...message.bullets.map((b) => `— ${b}`),
    ].slice(0, 10);

    const node = design.addElementAt("insight", undefined, boardPlacement(260));
    if (!node) {
      toast.error("The summary card could not be placed.");
      return;
    }
    design.updateNode(node.id, {
      spec: { heading: message.headline, lines },
      title: "Executive summary",
      name: "Insight card",
      rationale: `Pinned by the analyst — ${message.provenance.rowCount.toLocaleString()} rows, computed on-device.`,
    });
    toast.success("Executive summary pinned to the board", {
      description: "It reads like any insight card and stays editable.",
    });
  },

  runCritique: async () => {
    if (get().busy.active) return;
    const editor = useEditorStore.getState();
    const design = useDesignStore.getState();
    const ds = activeDataset();
    if (!ds) {
      toast.error("Nothing to critique yet", { description: "Import a dataset first." });
      return;
    }

    set({ busy: { active: true, stage: "computing", label: "Reading the board" } });
    const resolved = resolveDataset(ds);
    const doc = editor.dashboard;
    const roles = new Map(resolved.profile.columns.map((c) => [c.name, c.role]));

    const nodes = doc
      ? doc.pages.flatMap((page) => page.nodes).slice(0, 40).map((node: CanvasNode) => {
          const binding = node.binding && "chartKind" in node.binding ? node.binding : null;
          return {
            kind: node.kind,
            title: node.title ?? node.name ?? node.kind,
            ...(binding
              ? {
                  chartKind: binding.chartKind,
                  dimension: binding.dimension ?? undefined,
                  measure: binding.measure ?? undefined,
                }
              : {}),
          };
        })
      : [];

    const datasetContext = {
      name: ds.name,
      rowCount: ds.rowCount,
      columns: resolved.columns.slice(0, 40).map((c) => ({
        name: c.name,
        type: c.type,
        role: roles.get(c.name),
        presentation: c.presentation,
        distinct: resolved.profile.columns.find((p) => p.name === c.name)?.distinct ?? null,
      })),
      intelligence: {
        measures: resolved.intelligence.measures.slice(0, 12),
        dimensions: resolved.intelligence.dimensions.slice(0, 12),
        dateColumns: resolved.intelligence.dateColumns.slice(0, 8),
      },
    };
    const dashboardContext = {
      exists: doc !== null,
      title: doc?.title ?? "",
      subtitle: doc?.subtitle ?? null,
      pageCount: doc?.pages.length ?? 0,
      nodes,
      hasFilters: nodes.some((n) => n.kind === "filter"),
    };

    let critique;
    let phrasedByAi = false;
    try {
      const data = await postJson<CritiqueResponse>(
        "/api/assistant/critique",
        { dataset: datasetContext, dashboard: dashboardContext } satisfies CritiqueRequest,
        16_000,
      );
      if (!data.critique) throw new Error(data.error ?? "no critique");
      critique = {
        summary: data.critique.summary,
        suggestions: sanitizeCritique(data.critique.suggestions, datasetContext),
      };
      phrasedByAi = true;
    } catch {
      critique = fallbackCritique(datasetContext, dashboardContext);
    }

    set({ busy: { active: false, stage: "planning", label: "" } });
    set((s) => ({
      messages: [
        ...s.messages,
        {
          id: newMessageId(),
          role: "analyst",
          at: Date.now(),
          question: "Improve this dashboard",
          intent: "critique",
          headline: critique.summary,
          paragraphs: [],
          bullets: [],
          facts: [],
          chart: null,
          followUps: ["Build a dashboard for management", "Write the executive summary"].slice(0, 2),
          offerGenerate: !doc,
          offerSummaryCard: false,
          provenance: { datasetName: ds.name, rowCount: ds.rowCount, filters: 0 },
          phrasedByAi,
          addedNodeId: null,
          suggestions: critique.suggestions,
          appliedSuggestionIds: [],
          notes: [],
        } satisfies ChatAnalystMessage,
      ],
    }));
  },

  applySuggestion: (messageId, suggestionId) => {
    const message = get().messages.find((m) => m.id === messageId);
    if (!message || message.role !== "analyst") return;
    const suggestion = message.suggestions.find((s) => s.id === suggestionId);
    if (!suggestion || message.appliedSuggestionIds.includes(suggestionId)) return;

    const ok = applyAction(suggestion.action);
    if (!ok) return;

    set((s) => ({
      messages: s.messages.map((m) =>
        m.id === messageId && m.role === "analyst"
          ? { ...m, appliedSuggestionIds: [...m.appliedSuggestionIds, suggestionId] }
          : m,
      ),
    }));
    toast.success(suggestion.title, { description: "Applied — with undo available in the editor." });
  },

  applyAllSuggestions: (messageId) => {
    const message = get().messages.find((m) => m.id === messageId);
    if (!message || message.role !== "analyst") return;
    for (const suggestion of message.suggestions) {
      if (message.appliedSuggestionIds.includes(suggestion.id)) continue;
      if (suggestion.action.type === "regenerate") continue; // one pass is enough
      applyAction(suggestion.action);
    }
    set((s) => ({
      messages: s.messages.map((m) =>
        m.id === messageId && m.role === "analyst"
          ? {
              ...m,
              appliedSuggestionIds: message.suggestions
                .filter((sug) => sug.action.type !== "regenerate")
                .map((sug) => sug.id),
            }
          : m,
      ),
    }));
    toast.success("The redesign was applied", {
      description: "Every suggestion landed on the board — undo is available in the editor.",
    });
  },

  clear: () => {
    if (get().busy.active) return;
    set({ messages: [] });
  },
}));

/** Forget the conversation when the workspace opens another project. */
let lastProjectId: string | null = null;
useEditorStore.subscribe((state) => {
  if (state.projectId !== lastProjectId) {
    lastProjectId = state.projectId;
    useAssistantStore.getState().clear();
  }
});
