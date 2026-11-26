"use client";

import { create } from "zustand";
import type { ProjectMeta } from "@/lib/projects/types";
import * as manager from "@/lib/projects/manager";

/**
 * The project gallery state — a mirror of IndexedDB, refreshed after
 * every mutation so the UI never drifts from what is persisted.
 */

interface ProjectsState {
  projects: ProjectMeta[];
  loaded: boolean;
  ensureLoaded: () => Promise<void>;
  refresh: () => Promise<void>;
  createProject: (name: string, dataset: Parameters<typeof manager.createProject>[1]) => Promise<ProjectMeta>;
  renameProject: (id: string, name: string) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  duplicateProject: (id: string) => Promise<void>;
}

export const useProjectsStore = create<ProjectsState>((set, get) => ({
  projects: [],
  loaded: false,

  ensureLoaded: async () => {
    if (get().loaded) return;
    await get().refresh();
  },

  refresh: async () => {
    const projects = await manager.listProjects();
    set({ projects, loaded: true });
  },

  createProject: async (name, dataset) => {
    const meta = await manager.createProject(name, dataset);
    await get().refresh();
    return meta;
  },

  renameProject: async (id, name) => {
    await manager.renameProject(id, name);
    await get().refresh();
  },

  deleteProject: async (id) => {
    await manager.deleteProject(id);
    await get().refresh();
  },

  duplicateProject: async (id) => {
    await manager.duplicateProject(id);
    await get().refresh();
  },
}));
