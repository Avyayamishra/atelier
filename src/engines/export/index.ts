/**
 * ATELIER — EXPORT ENGINES (public surface)
 *
 * Phase 11's portfolio, one entry per format family:
 *   - pure     — the board as computed payloads (filters folded in)
 *   - raster   — high-resolution PNG captures
 *   - pdf      — a real PDF document, one board page per paper page
 *   - svg      — vector files for the elements that support them (charts)
 *   - tabular  — CSV and Excel of the numbers behind the pictures
 *   - html     — the self-contained interactive dashboard file
 *
 * Everything is produced on the user's device; nothing is uploaded.
 */

export * from "./pure";
export * from "./raster";
export * from "./pdf";
export * from "./svg";
export * from "./tabular";
export * from "./interactive-html";
