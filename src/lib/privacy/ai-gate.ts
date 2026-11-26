/**
 * ATELIER — THE AI GATE (privacy layer)
 *
 * The single door every advisory request passes through. Its rules are
 * the product's privacy contract, enforced in code:
 *
 *   1. LOCAL-ONLY BY DEFAULT. When the advisor is off (the default),
 *      aiFetch refuses before a socket opens — AiDisabledError — and
 *      the caller answers through its deterministic offline fallback.
 *      Nothing is attempted, nothing leaves the device.
 *   2. EXPLICIT CONSENT ONLY. The switch moves to ON solely inside the
 *      consent dialog, where exactly what would be transmitted is
 *      spelled out.
 *   3. DISCLOSED WHEN IT HAPPENS. Every call is counted and shown on
 *      the badge, and the network journal records the route — the
 *      privacy centre is the receipt.
 *
 * This module is imported by the stores (client code) and touches no
 * React, so it stays a plain library.
 */

import { usePrivacyStore } from "@/stores/use-privacy-store";

/** Thrown when an advisory call was attempted while the advisor is off. */
export class AiDisabledError extends Error {
  constructor() {
    super("The AI advisor is off — this request was not sent.");
    this.name = "AiDisabledError";
  }
}

/** True when the advisor is on and the browser is not known-offline. */
export function aiReady(): boolean {
  const { aiEnabled, offline } = usePrivacyStore.getState();
  return aiEnabled && !offline;
}

/**
 * The advisory fetch. Same signature/semantics as window.fetch — but it
 * refuses locally when the advisor is off, counts and pulses while the
 * call is in flight, and never retries on its own.
 */
export async function aiFetch(url: string, init?: RequestInit): Promise<Response> {
  if (!usePrivacyStore.getState().aiEnabled) {
    // Refused at the door: no socket, no request, no telemetry.
    throw new AiDisabledError();
  }
  const privacy = usePrivacyStore.getState();
  privacy.noteAiCall();
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timeout);
    }
  } finally {
    usePrivacyStore.getState().noteAiCallEnded();
  }
}

/** The human line shown wherever a request was refused locally. */
export const AI_OFF_MESSAGE =
  "The AI advisor is off — nothing was sent. Local statistics answered instead.";
