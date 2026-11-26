"use client";

import { create } from "zustand";

/**
 * ATELIER — THE PRIVACY STORE (phase 12)
 *
 * One switch decides whether this studio may ever talk to its advisory
 * model, and a small journal of the conversation when it does. The
 * default is OFF: a fresh session is local-only, every feature works
 * through its deterministic offline brain, and no request of any kind
 * is made. Turning the advisor on is an explicit, informed act — the
 * consent dialog is the only place the switch moves to ON, and it can
 * be switched off again at any moment from the privacy centre.
 *
 * The setting persists in localStorage (a device-local store, same as
 * the rest of the studio's local-first posture — nothing is ever sent).
 */

const LS_KEY = "atelier-privacy";

export interface PrivacySettings {
  /** may the app contact its AI advisory routes at all? (default false) */
  aiEnabled: boolean;
  /** when the user last consented (epoch ms) — null when never */
  consentedAt: number | null;
  /** when the user explicitly declined (they will not be re-prompted silently) */
  declinedAt: number | null;
}

function readPersisted(): PrivacySettings {
  if (typeof localStorage === "undefined") {
    return { aiEnabled: false, consentedAt: null, declinedAt: null };
  }
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return { aiEnabled: false, consentedAt: null, declinedAt: null };
    const parsed = JSON.parse(raw) as Partial<PrivacySettings>;
    return {
      aiEnabled: parsed.aiEnabled === true,
      consentedAt: typeof parsed.consentedAt === "number" ? parsed.consentedAt : null,
      declinedAt: typeof parsed.declinedAt === "number" ? parsed.declinedAt : null,
    };
  } catch {
    return { aiEnabled: false, consentedAt: null, declinedAt: null };
  }
}

function persist(settings: PrivacySettings): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(settings));
  } catch {
    /* private mode — the setting lives for this session only */
  }
}

interface PrivacyState extends PrivacySettings {
  /** advisory calls made since the page loaded (session evidence) */
  aiCallsThisSession: number;
  /** an advisory call is in flight right now (the indicator's pulse) */
  aiInFlight: boolean;
  /** whether this browser reports being offline */
  offline: boolean;

  /* ---- actions ---- */
  /** the informed ON: only the consent dialog may call this */
  grantConsent: () => void;
  /** OFF, immediately and unconditionally */
  revokeConsent: () => void;
  /** remember an explicit "not now" (silences future auto-offers) */
  noteDeclined: () => void;
  /** counted by the AI gate as each advisory call begins */
  noteAiCall: () => void;
  noteAiCallEnded: () => void;
  setOffline: (offline: boolean) => void;
}

export const usePrivacyStore = create<PrivacyState>((set, get) => {
  const persisted = readPersisted();

  const write = (patch: Partial<PrivacySettings>): void => {
    const next = { ...readPersisted(), ...get(), ...patch };
    persist({
      aiEnabled: next.aiEnabled,
      consentedAt: next.consentedAt,
      declinedAt: next.declinedAt,
    });
  };

  return {
    ...persisted,
    aiCallsThisSession: 0,
    aiInFlight: false,
    offline: typeof navigator !== "undefined" ? !navigator.onLine : false,

    grantConsent: () => {
      set({ aiEnabled: true, consentedAt: Date.now() });
      write({ aiEnabled: true, consentedAt: Date.now() });
    },

    revokeConsent: () => {
      set({ aiEnabled: false });
      write({ aiEnabled: false });
    },

    noteDeclined: () => {
      const at = Date.now();
      set({ declinedAt: at });
      write({ declinedAt: at });
    },

    noteAiCall: () => {
      set((s) => ({ aiCallsThisSession: s.aiCallsThisSession + 1, aiInFlight: true }));
    },

    noteAiCallEnded: () => {
      set({ aiInFlight: false });
    },

    setOffline: (offline) => set({ offline }),
  };
});

/** Whether an advisory call may leave the device right now. */
export function aiAllowed(): boolean {
  return usePrivacyStore.getState().aiEnabled;
}
