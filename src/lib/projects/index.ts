/**
 * ATELIER — PROJECT MANAGEMENT LAYER (PUBLIC API)
 *
 * Single entry point for the application: re-exports the high-level project
 * manager and the persistence type contracts. Import from "@/lib/projects",
 * never from the internal modules directly.
 */
export * from "./backup";
export * from "./manager";
export * from "./port";
export * from "./types";
