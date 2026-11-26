"use client";

import { create } from "zustand";

/**
 * Application-level state: which view is on stage, whether the import
 * experience is open, and whether the board is being presented. Kept
 * deliberately tiny.
 */

export type View = "home" | "workspace";
export type ImportMode = "create" | "append";

interface AppState {
  view: View;
  activeProjectId: string | null;
  importOpen: boolean;
  importMode: ImportMode;
  /** when true, the import dialog starts immediately with the sample dataset */
  importSample: boolean;
  /** phase 11 — presentation mode over the whole screen */
  presentation: boolean;
  /** phase 11 — when the presentation opens solely to print the whole board */
  presentationAutoPrint: boolean;
  openProject: (projectId: string) => void;
  goHome: () => void;
  openImport: (mode: ImportMode, sample?: boolean) => void;
  closeImport: () => void;
  startPresentation: (opts?: { autoPrint?: boolean }) => void;
  endPresentation: () => void;
}

export const useAppStore = create<AppState>((set) => ({
  view: "home",
  activeProjectId: null,
  importOpen: false,
  importMode: "create",
  importSample: false,
  presentation: false,
  presentationAutoPrint: false,

  openProject: (projectId) => set({ view: "workspace", activeProjectId: projectId }),
  goHome: () => set({ view: "home" }),
  openImport: (mode, sample = false) =>
    set({ importOpen: true, importMode: mode, importSample: sample }),
  closeImport: () => set({ importOpen: false, importSample: false }),
  startPresentation: (opts) =>
    set({ presentation: true, presentationAutoPrint: Boolean(opts?.autoPrint) }),
  endPresentation: () => set({ presentation: false, presentationAutoPrint: false }),
}));
