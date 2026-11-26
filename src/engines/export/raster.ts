/**
 * ATELIER — EXPORT ENGINE · RASTER (PNG)
 *
 * High-resolution PNG captures of rendered pages, taken on the device.
 * The page is rendered at its natural size (1600 × 900 and friends) and
 * rasterised at a chosen multiple — 1× natural, 2× double, 3× print
 * quality. Nothing is uploaded; the file lands in the downloads folder.
 */

/** Capture an already-rendered element as a PNG data URL. */
export async function captureNodeDataUrl(
  node: HTMLElement,
  opts: {
    width: number;
    height: number;
    /** raster multiple — 2 doubles the resolution */
    scale?: number;
    backgroundColor?: string;
  },
): Promise<string> {
  const { toPng } = await import("html-to-image");
  const scale = opts.scale ?? 2;

  // Let fonts settle before the flash goes off.
  try {
    await document.fonts.ready;
  } catch {
    /* older browsers */
  }

  return toPng(node, {
    width: opts.width,
    height: opts.height,
    pixelRatio: scale,
    backgroundColor: opts.backgroundColor,
    style: { margin: "0", boxShadow: "none" },
  });
}

/** Turn a data URL into a Blob (for downloads that prefer blobs). */
export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const response = await fetch(dataUrl);
  return response.blob();
}

/** Download a blob under a given filename. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Sanitise a file name fit for polite company. */
export function safeExportName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "")
    .replace(/\s+/g, "-")
    .slice(0, 60);
  return cleaned.length > 0 ? cleaned : "atelier-board";
}

/** Download one rendered page as a PNG at the requested resolution. */
export async function exportPagePng(
  node: HTMLElement,
  opts: {
    width: number;
    height: number;
    scale: number;
    backgroundColor?: string;
    fileName: string;
  },
): Promise<void> {
  const dataUrl = await captureNodeDataUrl(node, opts);
  const blob = await dataUrlToBlob(dataUrl);
  downloadBlob(blob, `${opts.fileName}.png`);
}

/** Sequential multiple downloads with a breath between each. */
export async function downloadSequentially(
  files: { blob: Blob; fileName: string }[],
  gapMs = 350,
): Promise<void> {
  for (const file of files) {
    downloadBlob(file.blob, file.fileName);
    await new Promise((resolve) => setTimeout(resolve, gapMs));
  }
}
