"use client";

/**
 * ATELIER — THE EXPORT STUDIO
 *
 * Phase 11's portfolio counter: every way a board can leave the browser.
 * Images (PNG at up to print resolution, SVG vectors of the charts),
 * documents (a real PDF, print-friendly layouts), data (CSV and Excel of
 * the numbers behind the pictures, filters honoured), the interactive
 * self-contained HTML dashboard, and the project itself — a downloadable
 * file that re-opens anywhere, plus a design-only configuration to lift
 * onto other data.
 *
 * Nothing here uploads: every byte is produced on the device and handed
 * to the downloads folder.
 */

import { useMemo, useState } from "react";
import { useTheme } from "next-themes";
import {
  Download,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Printer,
  Presentation,
  Table2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  captureNodeDataUrl,
  computeBoardPayload,
  downloadBlob,
  downloadCsv,
  downloadWorkbook,
  chartToMatrix,
  exportBoardPdf,
  exportChartSvg,
  exportInteractiveHtml,
  dataUrlToBlob,
  safeExportName,
  underlyingSheet,
  type PdfPageImage,
} from "@/engines/export";
import { requestStagePage, stageElement } from "@/components/workspace/export-stage";
import {
  applyConfigToProject,
  exportConfigFile,
  exportProjectFile,
  importProjectFile,
  parseProjectFile,
  PortFileError,
  type ProjectBundle,
} from "@/lib/projects";
import { useAppStore } from "@/stores/use-app-store";
import { useDesignStore } from "@/stores/use-design-store";
import { useEditorStore } from "@/stores/use-editor-store";
import { useProjectsStore } from "@/stores/use-projects-store";
import { effectiveFilters } from "@/engines/viz/filters";

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/* ------------------------------------------------------------------ *
 * The studio
 * ------------------------------------------------------------------ */

export function ExportStudio({ trigger }: { trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false);

  const doc = useDesignStore((s) => s.doc);
  const canvas = useDesignStore((s) => s.canvas);
  const activePage = useDesignStore((s) => s.activePage);
  const filterState = useDesignStore((s) => s.filterState);
  const drillState = useDesignStore((s) => s.drillState);

  const projectId = useEditorStore((s) => s.projectId);
  const datasets = useEditorStore((s) => s.datasets);
  const { resolvedTheme } = useTheme();
  const startPresentation = useAppStore((s) => s.startPresentation);
  const refreshProjects = useProjectsStore((s) => s.refresh);

  const [pngScale, setPngScale] = useState("2");
  const [pdfScope, setPdfScope] = useState("all");
  const [pdfCover, setPdfCover] = useState(true);
  const [pdfScale, setPdfScale] = useState("2");
  const [dataScope, setDataScope] = useState("board");
  const [datasetId, setDatasetId] = useState<string>("");
  const [busy, setBusy] = useState<string | null>(null);

  const room = resolvedTheme === "dark" ? "dark" : "light";

  const board = useMemo(
    () =>
      doc
        ? computeBoardPayload(doc, canvas, datasets, filterState, drillState, room)
        : null,
    [doc, canvas, datasets, filterState, drillState, room],
  );

  const fileBase = doc ? safeExportName(doc.title) : "atelier-board";
  const pageCount = doc?.pages.length ?? 0;
  const activeDataset =
    datasets.find((d) => d.id === (datasetId || datasets[0]?.id)) ?? null;

  /* ---- the quiet portrait room ---- */

  async function capturePages(pages: number[], scale: number): Promise<PdfPageImage[]> {
    const out: PdfPageImage[] = [];
    for (const i of pages) {
      await requestStagePage(i);
      // A beat for the charts to mount and settle at natural size.
      await wait(720);
      const el = stageElement();
      if (!el) throw new Error("The export stage could not be found.");
      const dataUrl = await captureNodeDataUrl(el, {
        width: canvas.width,
        height: canvas.height,
        scale,
        backgroundColor: board?.paper.bg,
      });
      out.push({ dataUrl, width: canvas.width, height: canvas.height });
    }
    return out;
  }

  const runExport = async (label: string, task: () => Promise<void>, done: string) => {
    setBusy(label);
    try {
      await task();
      toast.success(done, { description: "Check your downloads folder." });
    } catch (error) {
      console.warn("[atelier] export failed:", error);
      toast.error("The export did not complete", {
        description: error instanceof Error ? error.message : "Nothing left the device.",
      });
    } finally {
      setBusy(null);
    }
  };

  /* ---- Images ---- */

  const exportPng = (scope: "page" | "all") =>
    runExport(
      scope === "page" ? "Rasterising the page…" : "Rasterising every page…",
      async () => {
        const scale = Number(pngScale);
        const pages = scope === "page" ? [activePage] : doc!.pages.map((_, i) => i);
        for (const i of pages) {
          await requestStagePage(i);
          await wait(720);
          const el = stageElement();
          if (!el) throw new Error("The export stage could not be found.");
          const dataUrl = await captureNodeDataUrl(el, {
            width: canvas.width,
            height: canvas.height,
            scale,
            backgroundColor: board?.paper.bg,
          });
          const blob = await dataUrlToBlob(dataUrl);
          const pageName = doc!.pages[i]?.name;
          const suffix = pages.length > 1 && pageName ? `-${safeExportName(pageName)}` : "";
          downloadBlob(blob, `${fileBase}${suffix}.png`);
          await wait(300);
        }
      },
      scope === "page" ? `PNG exported at ${pngScale}× resolution` : `${pageCount} PNG files exported`,
    );

  const exportSvg = (scope: "page" | "all") =>
    runExport(
      scope === "page" ? "Drawing the vectors…" : "Drawing every vector…",
      async () => {
        const pageList = scope === "page" ? [board!.pages[activePage]] : board!.pages;
        let count = 0;
        for (const page of pageList) {
          for (const p of page.nodes) {
            if (!p.chart || p.node.kind !== "chart") continue;
            const name = p.node.title ?? `chart-${p.node.id.slice(0, 6)}`;
            await exportChartSvg(p.chart, p.chartConfig, {
              // The chart's host inside its card: the card minus its header.
              width: Math.max(120, p.node.width - 8),
              height: Math.max(80, p.node.height - 42),
              paper: board!.paper,
              fileName: `${fileBase}-${safeExportName(name)}`,
            });
            count++;
            await wait(120);
          }
        }
        if (count === 0) {
          throw new Error("No chart elements on the selected pages — SVG carries charts.");
        }
      },
      "Vector charts exported as SVG",
    );

  /* ---- Documents ---- */

  const exportPdf = () =>
    runExport(
      "Binding the PDF…",
      async () => {
        const scale = Number(pdfScale);
        const pages =
          pdfScope === "page"
            ? [activePage]
            : doc!.pages.map((_, i) => i);
        const images = await capturePages(pages, scale);
        await exportBoardPdf({
          title: doc!.title,
          subtitle: doc!.subtitle,
          pages: images,
          cover: pdfCover,
          fileName: fileBase,
        });
      },
      `PDF bound — ${pdfScope === "page" ? "one page" : `${pageCount} pages`}`,
    );

  const printBoard = () => {
    setOpen(false);
    startPresentation({ autoPrint: true });
  };

  const presentBoard = () => {
    setOpen(false);
    startPresentation();
  };

  /* ---- Data ---- */

  const boardSheets = () => {
    if (!board) return [];
    const sheets = [] as ReturnType<typeof chartToMatrix>[];
    // KPI ledger first, when the board has figures to file.
    const kpis = board.pages.flatMap((p) =>
      p.nodes
        .filter((n) => n.node.kind === "metric" && n.metric)
        .map((n) => ({
          name: (n.node.spec as { label?: string }).label ?? n.node.title ?? "KPI",
          value: n.metric!.value,
          note: n.metric!.formula ?? "",
        })),
    );
    if (kpis.length > 0) {
      sheets.push({
        name: "Headline figures",
        columns: ["Figure", "Value", "Basis"],
        rows: kpis.map((k) => [k.name, k.value, k.note]),
      });
    }
    for (const page of board.pages) {
      for (const p of page.nodes) {
        if (p.node.kind !== "chart" || !p.chart) continue;
        sheets.push(chartToMatrix(p.chart, p.node.title ?? `Chart on ${page.name}`));
      }
      for (const p of page.nodes) {
        if (p.node.kind !== "table" || !p.table) continue;
        sheets.push({
          name: p.node.title ?? `Table on ${page.name}`,
          columns: p.table.columns.map((c) => c.name),
          rows: p.table.rows.map((row) => row.map((cell) => (cell === null ? null : cell))),
        });
      }
    }
    return sheets;
  };

  const exportDataCsv = () =>
    runExport(
      "Writing the CSV…",
      async () => {
        if (dataScope === "rows") {
          if (!activeDataset) throw new Error("Choose a dataset first.");
          const filters = effectiveFilters(doc!, filterState, activePage);
          const { sheet, total } = underlyingSheet(
            activeDataset,
            filters,
            activeDataset.name,
          );
          downloadCsv(sheet, `${fileBase}-rows-${safeExportName(activeDataset.name)}`);
          if (total > sheet.rows.length) {
            toast.message("The extract was capped", {
              description: `${sheet.rows.length.toLocaleString()} of ${total.toLocaleString()} rows written — refine the filters to narrow the extract.`,
            });
          }
          return;
        }
        const sheets = boardSheets();
        if (sheets.length === 0) throw new Error("No data elements to export.");
        if (sheets.length === 1) {
          downloadCsv(sheets[0], fileBase);
          return;
        }
        // Several tables: the workbook is the honest container (CSV is one-table).
        await downloadWorkbook(sheets, fileBase);
      },
      "Data exported",
    );

  const exportDataExcel = () =>
    runExport(
      "Binding the workbook…",
      async () => {
        if (dataScope === "rows") {
          if (!activeDataset) throw new Error("Choose a dataset first.");
          const filters = effectiveFilters(doc!, filterState, activePage);
          const { sheet, total } = underlyingSheet(
            activeDataset,
            filters,
            activeDataset.name,
          );
          await downloadWorkbook([sheet], `${fileBase}-rows-${safeExportName(activeDataset.name)}`);
          if (total > sheet.rows.length) {
            toast.message("The extract was capped", {
              description: `${sheet.rows.length.toLocaleString()} of ${total.toLocaleString()} rows written — refine the filters to narrow the extract.`,
            });
          }
          return;
        }
        const sheets = boardSheets();
        if (sheets.length === 0) throw new Error("No data elements to export.");
        await downloadWorkbook(sheets, fileBase);
      },
      "Excel workbook exported",
    );

  /* ---- Interactive HTML ---- */

  const exportHtml = () =>
    runExport(
      "Composing the interactive file…",
      async () => {
        if (!board) throw new Error("The board is not ready.");
        exportInteractiveHtml({ payload: board, fileName: fileBase });
      },
      "Interactive dashboard exported",
    );

  /* ---- Project ---- */

  const exportProject = () =>
    runExport(
      "Bundling the project…",
      async () => {
        if (!projectId) throw new Error("No project is open.");
        const ok = await exportProjectFile(projectId);
        if (!ok) throw new Error("The project could not be read.");
      },
      "Project file exported",
    );

  const exportConfig = () =>
    runExport(
      "Bundling the configuration…",
      async () => {
        if (!projectId) throw new Error("No project is open.");
        const ok = await exportConfigFile(projectId);
        if (!ok) throw new Error("The project could not be read.");
      },
      "Configuration exported",
    );

  const onProjectFile = async (file: File | null | undefined) => {
    if (!file) return;
    setBusy("Reading the file you chose…");
    try {
      const bundle: ProjectBundle = await parseProjectFile(file);
      if (bundle.format === "atelier-config") {
        if (!projectId) throw new PortFileError("Open a project before applying a configuration.");
        await applyConfigToProject(bundle, projectId);
        await refreshProjects();
        // Re-read the project so the studio shows the applied design.
        await useEditorStore.getState().loadProject(projectId);
        toast.success("Configuration applied", {
          description: `The board now wears “${bundle.project.name}” — datasets untouched.`,
        });
      } else {
        const meta = await importProjectFile(bundle);
        await refreshProjects();
        toast.success("Project imported", {
          description: `“${meta.name}” joined your gallery — opening it now.`,
        });
        setOpen(false);
        useAppStore.getState().openProject(meta.id);
      }
    } catch (error) {
      const message =
        error instanceof PortFileError
          ? error.message
          : "The file could not be imported.";
      toast.error("Import stopped", { description: message });
    } finally {
      setBusy(null);
    }
  };

  if (!doc || !board) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>{trigger}</TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>
          Compose a board to export
        </TooltipContent>
      </Tooltip>
    );
  }

  const chartCount = board.pages.reduce(
    (n, p) => n + p.nodes.filter((x) => x.node.kind === "chart").length,
    0,
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger && (
        <DialogTrigger asChild>{trigger}</DialogTrigger>
      )}
      <DialogContent className="max-h-[85vh] overflow-hidden rounded-xl p-0 sm:max-w-2xl">
        <DialogHeader className="border-b border-border px-5 pb-3 pt-4">
          <DialogTitle className="flex items-center gap-2 font-display text-[17px] font-semibold">
            <Download className="size-4 text-gold-strong" aria-hidden />
            Take it with you
          </DialogTitle>
          <DialogDescription className="text-[11.5px] leading-relaxed">
            Every export is composed on this device and lands in your downloads —
            the board as it reads right now, filters and drill windows included.
            {pageCount > 1 ? ` ${pageCount} pages.` : ""}
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="images" className="flex min-h-0 flex-col overflow-hidden">
          <div className="border-b border-border px-4 pt-2">
            <TabsList className="h-9 w-full justify-start overflow-x-auto">
              <TabsTrigger value="images" className="gap-1.5 text-[11px]">
                <ImageIcon className="size-3" /> Images
              </TabsTrigger>
              <TabsTrigger value="documents" className="gap-1.5 text-[11px]">
                <FileText className="size-3" /> Documents
              </TabsTrigger>
              <TabsTrigger value="data" className="gap-1.5 text-[11px]">
                <FileSpreadsheet className="size-3" /> Data
              </TabsTrigger>
              <TabsTrigger value="interactive" className="gap-1.5 text-[11px]">
                <FileCode2 className="size-3" /> Interactive
              </TabsTrigger>
              <TabsTrigger value="project" className="gap-1.5 text-[11px]">
                <FileJson className="size-3" /> Project
              </TabsTrigger>
            </TabsList>
          </div>

          <div className="max-h-[60vh] overflow-y-auto px-5 py-4">
            {/* ---------------- Images ---------------- */}
            <TabsContent value="images" className="mt-0 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <Label className="text-[12px] font-medium">PNG raster</Label>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                    The page exactly as composed — charts, cards, mastheads.
                    2× doubles the resolution; 3× is print quality.
                  </p>
                </div>
                <Select value={pngScale} onValueChange={setPngScale}>
                  <SelectTrigger className="h-8 w-[104px] shrink-0 text-[11px]" aria-label="PNG resolution">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">1× · natural</SelectItem>
                    <SelectItem value="2">2× · double</SelectItem>
                    <SelectItem value="3">3× · print</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-wrap gap-2">
                <ExportButton
                  busy={busy === "Rasterising the page…"}
                  disabled={busy !== null}
                  onClick={() => void exportPng("page")}
                  icon={<ImageIcon className="size-3.5" />}
                >
                  This page · PNG
                </ExportButton>
                {pageCount > 1 ? (
                  <ExportButton
                    busy={busy === "Rasterising every page…"}
                    disabled={busy !== null}
                    onClick={() => void exportPng("all")}
                    icon={<ImageIcon className="size-3.5" />}
                  >
                    All {pageCount} pages · PNG
                  </ExportButton>
                ) : null}
              </div>

              <div className="h-px bg-border" />

              <div>
                <Label className="text-[12px] font-medium">SVG vector</Label>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                  True vector files for the elements that support them — the charts
                  ({chartCount} on this board). They scale forever without a rasterised edge.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <ExportButton
                  busy={busy === "Drawing the vectors…"}
                  disabled={busy !== null || chartCount === 0}
                  onClick={() => void exportSvg("page")}
                  icon={<FileCode2 className="size-3.5" />}
                >
                  Charts on this page · SVG
                </ExportButton>
                {pageCount > 1 ? (
                  <ExportButton
                    busy={busy === "Drawing every vector…"}
                    disabled={busy !== null || chartCount === 0}
                    onClick={() => void exportSvg("all")}
                    icon={<FileCode2 className="size-3.5" />}
                  >
                    Charts everywhere · SVG
                  </ExportButton>
                ) : null}
              </div>
            </TabsContent>

            {/* ---------------- Documents ---------------- */}
            <TabsContent value="documents" className="mt-0 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <Label className="text-[12px] font-medium">PDF document</Label>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                    A bound A4 landscape document — one board page per sheet, an
                    optional cover, folio numbers in the corner.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Select value={pdfScope} onValueChange={setPdfScope}>
                  <SelectTrigger className="h-8 w-[132px] text-[11px]" aria-label="PDF scope">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All pages</SelectItem>
                    <SelectItem value="page">Current page</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={pdfScale} onValueChange={setPdfScale}>
                  <SelectTrigger className="h-8 w-[116px] text-[11px]" aria-label="PDF raster quality">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="2">2× raster</SelectItem>
                    <SelectItem value="3">3× · print</SelectItem>
                  </SelectContent>
                </Select>
                <div className="flex items-center gap-2">
                  <Switch id="pdf-cover" checked={pdfCover} onCheckedChange={setPdfCover} />
                  <Label htmlFor="pdf-cover" className="text-[11px] text-muted-foreground">
                    Cover sheet
                  </Label>
                </div>
              </div>
              <ExportButton
                busy={busy === "Binding the PDF…"}
                disabled={busy !== null}
                onClick={() => void exportPdf()}
                icon={<FileText className="size-3.5" />}
              >
                Bind the PDF
              </ExportButton>

              <div className="h-px bg-border" />

              <div>
                <Label className="text-[12px] font-medium">Present & print</Label>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                  Presentation mode takes the board full-screen, one page per slide —
                  and its print dialogue files every page, one per sheet, in a
                  print-friendly layout with the chrome left behind.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <ExportButton
                  busy={false}
                  disabled={busy !== null}
                  onClick={presentBoard}
                  icon={<Presentation className="size-3.5" />}
                >
                  Present the board
                </ExportButton>
                <ExportButton
                  busy={false}
                  disabled={busy !== null}
                  onClick={printBoard}
                  icon={<Printer className="size-3.5" />}
                >
                  Print all pages
                </ExportButton>
              </div>
            </TabsContent>

            {/* ---------------- Data ---------------- */}
            <TabsContent value="data" className="mt-0 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <Label className="text-[12px] font-medium">The numbers behind the pictures</Label>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                    Every active filter honoured. The board&apos;s charts and tables
                    become sheets — or a dataset&apos;s rows leave exactly as the
                    current view reads them.
                  </p>
                </div>
                <Select value={dataScope} onValueChange={setDataScope}>
                  <SelectTrigger className="h-8 w-[168px] shrink-0 text-[11px]" aria-label="Data scope">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="board">The board&apos;s figures</SelectItem>
                    <SelectItem value="rows">Underlying rows</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {dataScope === "rows" ? (
                <div className="flex items-center justify-between gap-3">
                  <Label className="text-[11px] text-muted-foreground">Dataset</Label>
                  <Select
                    value={datasetId || datasets[0]?.id || ""}
                    onValueChange={setDatasetId}
                  >
                    <SelectTrigger className="h-8 w-[220px] text-[11px]" aria-label="Dataset to export">
                      <SelectValue placeholder="Choose a dataset" />
                    </SelectTrigger>
                    <SelectContent>
                      {datasets.map((d) => (
                        <SelectItem key={d.id} value={d.id}>
                          {d.name} · {d.rowCount.toLocaleString()} rows
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}

              <div className="flex flex-wrap gap-2">
                <ExportButton
                  busy={busy === "Writing the CSV…"}
                  disabled={busy !== null || (dataScope === "rows" && datasets.length === 0)}
                  onClick={() => void exportDataCsv()}
                  icon={<Table2 className="size-3.5" />}
                >
                  CSV
                </ExportButton>
                <ExportButton
                  busy={busy === "Binding the workbook…"}
                  disabled={busy !== null || (dataScope === "rows" && datasets.length === 0)}
                  onClick={() => void exportDataExcel()}
                  icon={<FileSpreadsheet className="size-3.5" />}
                >
                  Excel workbook
                </ExportButton>
              </div>
              <p className="text-[10.5px] leading-relaxed text-muted-foreground/80">
                A single table leaves as CSV; several tables travel honestly in one
                Excel workbook (a sheet per chart, table, and the headline figures).
                Row extracts are capped at 100,000 rows.
              </p>
            </TabsContent>

            {/* ---------------- Interactive ---------------- */}
            <TabsContent value="interactive" className="mt-0 space-y-4">
              <div>
                <Label className="text-[12px] font-medium">Interactive HTML dashboard</Label>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                  The whole board in ONE self-contained .html file — pages turnable,
                  charts alive (hover, tooltips, legend toggles), the design system
                  baked in. Open it anywhere: a colleague&apos;s laptop, a USB stick,
                  an air-gapped machine. Nothing installs, nothing uploads.
                </p>
              </div>
              <ExportButton
                busy={busy === "Composing the interactive file…"}
                disabled={busy !== null}
                onClick={() => void exportHtml()}
                icon={<FileCode2 className="size-3.5" />}
              >
                Export the interactive dashboard
              </ExportButton>
              <p className="text-[10.5px] leading-relaxed text-muted-foreground/80">
                Charts draw through ECharts, fetched once from a public CDN when the
                file is opened online; fully offline, the figures and tables remain
                and the charts show a quiet notice. The numbers are frozen exactly
                as this view reads them.
              </p>
            </TabsContent>

            {/* ---------------- Project ---------------- */}
            <TabsContent value="project" className="mt-0 space-y-4">
              <div>
                <Label className="text-[12px] font-medium">The project, off the device</Label>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                  A project file carries everything — the design, the data model, and
                  every dataset with its rows — as one JSON file that re-opens in
                  Atelier on any machine. A configuration file carries the design
                  alone, to lift onto fresh data.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <ExportButton
                  busy={busy === "Bundling the project…"}
                  disabled={busy !== null || !projectId}
                  onClick={() => void exportProject()}
                  icon={<FileJson className="size-3.5" />}
                >
                  Project file · with data
                </ExportButton>
                <ExportButton
                  busy={busy === "Bundling the configuration…"}
                  disabled={busy !== null || !projectId}
                  onClick={() => void exportConfig()}
                  icon={<FileJson className="size-3.5" />}
                >
                  Configuration · design only
                </ExportButton>
              </div>

              <div className="h-px bg-border" />

              <div>
                <Label className="text-[12px] font-medium">Bring one back</Label>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                  Choose a file you already hold: a project file joins your gallery
                  as a new project; a configuration dresses this project&apos;s data.
                  The browser cannot browse your disk uninvited — the file is only
                  read after you hand it over.
                </p>
              </div>
              <label className="inline-flex">
                <input
                  type="file"
                  accept=".json,application/json"
                  className="sr-only"
                  onChange={(e) => {
                    void onProjectFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                <span
                  className="inline-flex h-8 cursor-pointer select-none items-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-background px-3 text-[11.5px] font-medium text-foreground transition-colors hover:bg-accent"
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      (e.currentTarget.previousElementSibling as HTMLInputElement | null)?.click();
                    }
                  }}
                >
                  {busy === "Reading the file you chose…" ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Upload className="size-3.5" />
                  )}
                  Open a project / configuration file…
                </span>
              </label>
            </TabsContent>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

function ExportButton({
  busy,
  disabled,
  onClick,
  icon,
  children,
}: {
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-8 gap-1.5 text-[11.5px]"
      disabled={disabled}
      onClick={onClick}
    >
      {busy ? <Loader2 className="size-3.5 animate-spin" /> : icon}
      {busy ? "Working…" : children}
    </Button>
  );
}
