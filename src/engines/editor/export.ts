/**
 * ATELIER — DESIGN EDITOR · EXPORT
 *
 * Taking the board off the premises: a high-resolution PNG of the current
 * page (the artboard is rasterised exactly as composed, charts included)
 * and a JSON facsimile of the document — both produced on-device, both
 * privacy-preserving. Nothing is uploaded anywhere.
 */

import type { DashboardDoc } from "./types";

export interface PngExportOptions {
  /** natural page width/height in px */
  width: number;
  height: number;
  /** raster scale — 2 prints the page at double resolution */
  scale?: number;
  /** paper colour behind transparent areas */
  backgroundColor?: string;
  fileName: string;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Rasterise a live DOM page (already rendered at natural size) to PNG. */
export async function exportNodePng(node: HTMLElement, opts: PngExportOptions): Promise<void> {
  const { toPng } = await import("html-to-image");
  const scale = opts.scale ?? 2;

  // Let fonts settle before the flash goes off.
  try {
    await document.fonts.ready;
  } catch {
    /* older browsers */
  }

  const dataUrl = await toPng(node, {
    width: opts.width,
    height: opts.height,
    pixelRatio: scale,
    backgroundColor: opts.backgroundColor,
    style: { margin: "0", boxShadow: "none" },
  });

  const blob = await (await fetch(dataUrl)).blob();
  downloadBlob(blob, `${opts.fileName}.png`);
}

/** Download the dashboard document as JSON. */
export function exportDocJson(doc: DashboardDoc, fileName: string): void {
  const payload = JSON.stringify(doc, null, 2);
  const blob = new Blob([payload], { type: "application/json" });
  downloadBlob(blob, `${fileName}.atelier.json`);
}

/** Sanitise a file name fit for polite company. */
export function safeFileName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "")
    .replace(/\s+/g, "-")
    .slice(0, 60);
  return cleaned.length > 0 ? cleaned : "atelier-board";
}
