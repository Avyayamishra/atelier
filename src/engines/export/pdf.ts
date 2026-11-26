/**
 * ATELIER — EXPORT ENGINE · PDF
 *
 * A real PDF document, assembled on the device: one board page per
 * paper page (A4 landscape), each a high-resolution raster of the page
 * exactly as composed — charts, cards, mastheads, everything. An
 * optional cover sheet gives the document its title. All work happens
 * in the browser; no server ever sees a page.
 */

import { downloadBlob } from "./raster";

export interface PdfPageImage {
  /** PNG data URL at whatever resolution was rasterised */
  dataUrl: string;
  /** natural size of the captured page in px */
  width: number;
  height: number;
}

export interface PdfExportOptions {
  title: string;
  subtitle?: string | null;
  pages: PdfPageImage[];
  /** print a title cover sheet ahead of the pages */
  cover: boolean;
  fileName: string;
}

/** Paper geometry — A4 landscape with a quiet margin. */
const A4_W = 297;
const A4_H = 210;
const MARGIN = 6;

export async function exportBoardPdf(opts: PdfExportOptions): Promise<void> {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });

  const contentW = A4_W - MARGIN * 2;
  const contentH = A4_H - MARGIN * 2;
  const innerW = contentW - 10;
  const innerH = contentH - 16;

  const addCover = () => {
    const cx = A4_W / 2;
    pdf.setFillColor(32, 36, 31);
    pdf.setTextColor(32, 36, 31);
    pdf.setFont("times", "normal");

    pdf.setFontSize(9);
    pdf.setTextColor(138, 109, 47); // champagne
    pdf.text("A T E L I E R   ·   D A S H B O A R D", cx, 66, { align: "center" });

    pdf.setFontSize(26);
    pdf.setTextColor(32, 36, 31);
    const titleLines = pdf.splitTextToSize(opts.title, innerW);
    pdf.text(titleLines, cx, 86, { align: "center" });

    if (opts.subtitle) {
      pdf.setFontSize(12);
      pdf.setTextColor(108, 106, 95);
      const subLines = pdf.splitTextToSize(opts.subtitle, innerW);
      pdf.text(subLines, cx, 86 + titleLines.length * 9 + 6, { align: "center" });
    }

    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    pdf.setTextColor(108, 106, 95);
    const exported = new Date();
    const stamped = exported.toLocaleDateString("en", { year: "numeric", month: "long", day: "numeric" });
    pdf.text(
      `${stamped}   ·   ${opts.pages.length} page${opts.pages.length === 1 ? "" : "s"}   ·   made on this device`,
      cx,
      A4_H / 2 + 58,
      { align: "center" },
    );

    // The champagne rule — a single hairline above the fold.
    pdf.setDrawColor(164, 134, 60);
    pdf.setLineWidth(0.4);
    pdf.line(cx - 24, A4_H / 2 + 64, cx + 24, A4_H / 2 + 64);
  };

  if (opts.cover && opts.pages.length > 0) {
    addCover();
  }

  opts.pages.forEach((page, i) => {
    if (i > 0 || (opts.cover && opts.pages.length > 0)) pdf.addPage("a4", "landscape");
    // Contain the page image inside the printable area.
    const scale = Math.min(innerW / page.width, innerH / page.height);
    const w = page.width * scale;
    const h = page.height * scale;
    const x = (A4_W - w) / 2;
    const y = (A4_H - h) / 2;
    pdf.addImage(page.dataUrl, "PNG", x, y, w, h);

    // The folio — quiet, bottom right.
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7.5);
    pdf.setTextColor(140, 140, 130);
    pdf.text(`${i + 1} / ${opts.pages.length}`, A4_W - MARGIN - 4, A4_H - MARGIN + 2.5, { align: "right" });
  });

  pdf.save(`${opts.fileName}.pdf`);
}

export { downloadBlob };
