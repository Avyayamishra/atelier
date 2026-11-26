/**
 * ATELIER — THE ANALYSIS WORKER (phase 12)
 *
 * The back room where heavy calculations run so the studio's main
 * thread stays free: primary/foreign-key detection across the whole
 * archive, the intelligence study of a dataset, and full-column
 * profiling. Everything here is the SAME deterministic engine the app
 * uses synchronously — imported, not reimplemented — so a worker-side
 * answer and a main-thread fallback answer are identical by
 * construction.
 *
 * The module ships pre-compiled to /public/workers/analysis-worker.js
 * (bun bundles this file with the engines it imports; see the
 * `build:worker` script). The worker holds no state beyond one message
 * at a time; data travels in by structured clone and the result
 * travels back the same way. Nothing leaves the device.
 */

import { buildIntelligence } from "../engines/data/intelligence";
import { profileDataset, type ColumnInference } from "../engines/data/infer";
import {
  detectRelationshipCandidates,
  type GridLike,
} from "../engines/data/relationships";
import type {
  CellValue,
  DatasetProfile,
  IntelligenceReport,
  RelationshipCandidate,
} from "../engines/data/types";

interface DetectMessage {
  id: number;
  kind: "detect-relationships";
  grids: GridLike[];
}

interface IntelligenceMessage {
  id: number;
  kind: "intelligence";
  profile: DatasetProfile;
  columns: GridLike["columns"];
  rows: CellValue[][];
}

interface ProfileMessage {
  id: number;
  kind: "profile";
  columns: GridLike["columns"];
  rows: CellValue[][];
  hints?: Map<string, ColumnInference>;
}

type Inbound = DetectMessage | IntelligenceMessage | ProfileMessage;

interface OutboundOk {
  id: number;
  ok: true;
  value: RelationshipCandidate[] | IntelligenceReport | DatasetProfile;
}
interface OutboundErr {
  id: number;
  ok: false;
  error: string;
}

self.addEventListener("message", (event: MessageEvent<Inbound>) => {
  const message = event.data;
  try {
    switch (message.kind) {
      case "detect-relationships": {
        const value = detectRelationshipCandidates(message.grids);
        reply({ id: message.id, ok: true, value });
        return;
      }
      case "intelligence": {
        const value = buildIntelligence(message.profile, message.columns, message.rows);
        reply({ id: message.id, ok: true, value });
        return;
      }
      case "profile": {
        const value = profileDataset(message.columns, message.rows, message.hints);
        reply({ id: message.id, ok: true, value });
        return;
      }
    }
  } catch (error) {
    reply({
      id: message.id,
      ok: false,
      error: error instanceof Error ? error.message : "The calculation failed.",
    });
  }
});

function reply(payload: OutboundOk | OutboundErr): void {
  (self as unknown as Worker).postMessage(payload);
}

export {};
