"use client";

import { useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";
import {
  Activity,
  Check,
  Copy,
  Download,
  Eye,
  History,
  Info,
  Keyboard,
  Maximize2,
  Minus,
  MoreHorizontal,
  Paintbrush,
  Pencil,
  Play,
  Plus,
  Presentation,
  Redo2,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  Undo2,
} from "lucide-react";
import { toast } from "sonner";

import { ThemeToggle } from "@/components/shell/theme-toggle";
import { BackupsDialog } from "@/components/workspace/backups-dialog";
import { DiagnosticsDialog } from "@/components/workspace/diagnostics-dialog";
import { ExportStudio } from "@/components/workspace/export-studio";
import { PrivacyBadge } from "@/components/privacy/privacy-badge";
import { PrivacyDialog } from "@/components/privacy/privacy-dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { countNodes } from "@/engines/editor/types";
import { paperForCanvas } from "@/engines/theme/resolve";
import { RedesignDialog } from "@/components/theme/redesign-dialog";
import { useAppStore } from "@/stores/use-app-store";
import { useDesignStore } from "@/stores/use-design-store";
import { useEditorStore } from "@/stores/use-editor-store";
import { useProjectsStore } from "@/stores/use-projects-store";
import { paperFor } from "@/components/workspace/paper";
import { formatDate } from "@/lib/format";

/**
 * ATELIER — THE PHASE 4 TOOLBAR
 *
 * The studio's instrument panel: the board's name and save state, the
 * undo/redo ledger, the zoom glass, the preview room, the paper and the
 * light, the export portfolio — and the household register underneath.
 */

const PAPER_LABELS: Record<string, string> = {
  ivory: "Ivory paper",
  white: "White paper",
  ink: "Ink board",
};

export function WorkspaceTopbar() {
  const goHome = useAppStore((s) => s.goHome);
  const openImport = useAppStore((s) => s.openImport);
  const project = useEditorStore((s) => s.project);
  const renameProject = useEditorStore((s) => s.renameProject);
  const generate = useEditorStore((s) => s.generateDashboard);
  const generationActive = useEditorStore((s) => s.generation.active);
  const duplicateProject = useProjectsStore((s) => s.duplicateProject);
  const deleteProject = useProjectsStore((s) => s.deleteProject);

  const doc = useDesignStore((s) => s.doc);
  const canvas = useDesignStore((s) => s.canvas);
  const zoom = useDesignStore((s) => s.zoom);
  const past = useDesignStore((s) => s.past);
  const future = useDesignStore((s) => s.future);
  const saveState = useDesignStore((s) => s.saveState);
  const preview = useDesignStore((s) => s.preview);
  const undo = useDesignStore((s) => s.undo);
  const redo = useDesignStore((s) => s.redo);
  const zoomBy = useDesignStore((s) => s.zoomBy);
  const requestFit = useDesignStore((s) => s.requestFit);
  const setPreview = useDesignStore((s) => s.setPreview);
  const setCanvas = useDesignStore((s) => s.setCanvas);
  const setShortcutsOpen = useDesignStore((s) => s.setShortcutsOpen);
  const persistNow = useDesignStore((s) => s.persistNow);
  const savedAt = useDesignStore((s) => s.savedAt);
  const startPresentation = useAppStore((s) => s.startPresentation);
  const { resolvedTheme, setTheme } = useTheme();

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(project?.name ?? "");
  const [deleting, setDeleting] = useState(false);
  const [regenOpen, setRegenOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [indicator, setIndicator] = useState<"idle" | "saving" | "saved">("idle");
  const firstRun = useRef(true);

  // Flash the save indicator for project-level edits (the design session
  // carries its own save state).
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const flash = setTimeout(() => setIndicator("saving"), 0);
    const settle = setTimeout(() => setIndicator("saved"), 900);
    return () => {
      clearTimeout(flash);
      clearTimeout(settle);
    };
  }, [project?.name]);

  const commit = async () => {
    const next = draft.trim();
    setEditing(false);
    if (!next || !project || next === project.name) return;
    await renameProject(next);
    toast.success("Project renamed", { description: `Now known as “${next}”.` });
  };

  const onDelete = () => {
    if (!project) return;
    toast.promise(deleteProject(project.id), {
      loading: "Removing project…",
      success: `“${project.name}” was deleted.`,
      error: "The project could not be deleted.",
    });
    goHome();
  };

  /* ---- save & present ---- */
  const saveNow = async () => {
    if (saveState === "saving") return;
    await toast.promise(persistNow(), {
      loading: "Saving the board…",
      success: "Saved to this device",
      error: "The board could not be saved.",
    });
  };

  const session = doc !== null;
  const theme = resolvedTheme === "dark" ? "dark" : "light";

  return (
    <header className="flex h-14 shrink-0 items-center gap-1.5 border-b border-border bg-background pl-2 pr-3 sm:pl-3 sm:pr-4">
      <Button variant="ghost" size="icon" aria-label="Return to the gallery" onClick={goHome}>
        <span aria-hidden className="font-mono text-base leading-none text-muted-foreground">
          ←
        </span>
      </Button>

      <span className="mx-0.5 hidden h-5 w-px bg-border sm:block" aria-hidden />

      {editing ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void commit();
          }}
          className="min-w-0 flex-1 sm:flex-none"
        >
          <Input
            autoFocus
            value={draft}
            maxLength={80}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => void commit()}
            onKeyDown={(e) => {
              if (e.key === "Escape") setEditing(false);
            }}
            aria-label="Project name"
            className="h-9 w-full max-w-xs rounded-md border-border bg-card font-display text-[15px] font-semibold sm:w-72"
          />
        </form>
      ) : (
        <button
          type="button"
          title="Rename this project"
          onClick={() => {
            setDraft(project?.name ?? "");
            setEditing(true);
          }}
          className="group flex min-w-0 items-center gap-2.5 rounded-md px-2.5 py-1.5 transition-colors duration-200 ease-luxe hover:bg-accent"
        >
          <h2 className="truncate font-display text-[17px] font-semibold leading-none tracking-tight">
            {project?.name ?? "…"}
          </h2>
          <Pencil className="size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
        </button>
      )}

      {/* Save state — the design session's own ledger */}
      {session ? (
        <span
          aria-live="polite"
          className="ml-0.5 hidden items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-muted-foreground md:inline-flex"
        >
          {saveState === "saved" ? (
            <Check className="size-3 text-gold-strong" />
          ) : (
            <span className="size-1.5 animate-pulse rounded-full bg-gold" aria-hidden />
          )}
          {saveState === "saving" ? "Saving…" : saveState === "dirty" ? "Unsaved" : "Saved"}
        </span>
      ) : indicator !== "idle" ? (
        <span
          aria-live="polite"
          className="ml-1 hidden items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-muted-foreground sm:inline-flex"
        >
          <Check className="size-3 text-gold-strong" />
          {indicator === "saving" ? "Saving…" : "Saved"}
        </span>
      ) : null}

      <div className="ml-auto flex items-center gap-1">
        {/* The ledger — undo & redo */}
        {session ? (
          <div className="mr-1 hidden items-center gap-0.5 border-r border-border pr-1.5 sm:flex">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Undo" disabled={past.length === 0} onClick={undo}>
                  <Undo2 className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>Undo · ⌘Z</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Redo" disabled={future.length === 0} onClick={redo}>
                  <Redo2 className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>Redo · ⇧⌘Z</TooltipContent>
            </Tooltip>
          </div>
        ) : null}

        {/* The zoom glass */}
        {session ? (
          <div className="mr-1 hidden items-center gap-0.5 border-r border-border pr-1.5 md:flex">
            <Button variant="ghost" size="icon" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.2)}>
              <Minus className="size-4" />
            </Button>
            <span className="w-10 text-center text-[11px] tabular text-muted-foreground">
              {Math.round(zoom * 100)}%
            </span>
            <Button variant="ghost" size="icon" aria-label="Zoom in" onClick={() => zoomBy(1.2)}>
              <Plus className="size-4" />
            </Button>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Fit page" onClick={requestFit}>
                  <Maximize2 className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>Fit · ⌘0</TooltipContent>
            </Tooltip>
          </div>
        ) : null}

        {/* One-click redesign — the phase-10 promise */}
        {session ? (
          <RedesignDialog
            trigger={
              <Button variant="outline" size="sm" className="h-8 gap-1.5">
                <Paintbrush className="size-3.5" />
                <span className="hidden sm:inline">Redesign</span>
              </Button>
            }
          />
        ) : null}

        {/* Preview */}
        {session ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label={preview ? "Exit preview" : "Preview the board"}
                onClick={() => setPreview(!preview)}
              >
                <Play className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>Preview · ⌘P</TooltipContent>
          </Tooltip>
        ) : null}

        {/* Paper & light */}
        {session ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Paper and theme">
                <span
                  aria-hidden
                  className="size-4 rounded-[4px] border"
                  style={{
                    backgroundColor: paperForCanvas(canvas, theme).bg,
                    backgroundImage: paperForCanvas(canvas, theme).theme?.bgGradient ?? undefined,
                    borderColor: paperForCanvas(canvas, theme).cardBorder,
                  }}
                />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                The paper
              </DropdownMenuLabel>
              {paperForCanvas(canvas, theme).theme ? (
                <>
                  <DropdownMenuItem
                    onClick={() =>
                      useDesignStore.getState().setTheme({ preset: "atelier", overrides: {} })
                    }
                  >
                    <Paintbrush className="size-3.5" />
                    Back to papers
                    <Check className="ml-auto size-3.5 text-gold-strong" />
                  </DropdownMenuItem>
                  <p className="px-2 pb-1.5 pt-1 text-[9.5px] leading-relaxed text-muted-foreground">
                    A design system ({paperForCanvas(canvas, theme).theme?.label}) is dressing the
                    board — the Theme studio owns the paper while it stands.
                  </p>
                  <DropdownMenuSeparator />
                </>
              ) : null}
              {(["ivory", "white", "ink"] as const).map((paper) => (
                <DropdownMenuItem
                  key={paper}
                  disabled={Boolean(paperForCanvas(canvas, theme).theme)}
                  onClick={() => (useDesignStore.getState().doc ? setCanvas({ background: paper }) : useEditorStore.getState().updateCanvas({ background: paper }))}
                >
                  <span
                    aria-hidden
                    className="size-3.5 rounded-[3px] border"
                    style={{
                      backgroundColor: paperFor(paper, theme).bg,
                      borderColor: paperFor(paper, theme).cardBorder,
                    }}
                  />
                  {PAPER_LABELS[paper]}
                  {canvas.background === paper && !paperForCanvas(canvas, theme).theme ? (
                    <Check className="ml-auto size-3.5 text-gold-strong" />
                  ) : null}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                The room
              </DropdownMenuLabel>
              <DropdownMenuItem onClick={() => setTheme("light")}>
                <Eye className="size-3.5" /> Daylight
                {theme === "light" ? <Check className="ml-auto size-3.5 text-gold-strong" /> : null}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setTheme("dark")}>
                <span aria-hidden className="size-3.5 rounded-full bg-foreground" /> Lamplight
                {theme === "dark" ? <Check className="ml-auto size-3.5 text-gold-strong" /> : null}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <ThemeToggle />
        )}

        {/* The shortcuts card */}
        {session ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Keyboard shortcuts" onClick={() => setShortcutsOpen(true)}>
                <Keyboard className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>Shortcuts · ?</TooltipContent>
          </Tooltip>
        ) : null}

        {/* The export portfolio — phase 11's counter */}
        {session ? (
          <ExportStudio
            trigger={
              <Button variant="outline" size="sm" className="h-8 gap-1.5">
                <Download className="size-3.5" />
                <span className="hidden sm:inline">Export</span>
              </Button>
            }
          />
        ) : null}

        {/* The podium */}
        {session ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Present the board"
                onClick={() => startPresentation()}
              >
                <Presentation className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>Present · one page per slide</TooltipContent>
          </Tooltip>
        ) : null}

        {/* Save now — the manual ledger beside the automatic one */}
        {session ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Save now"
                disabled={saveState === "saving"}
                onClick={() => void saveNow()}
              >
                {saveState === "saving" ? (
                  <span className="size-1.5 animate-pulse rounded-full bg-gold" aria-hidden />
                ) : saveState === "dirty" ? (
                  <Save className="size-4 text-gold-strong" />
                ) : (
                  <Save className="size-4" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              Save now · ⌘S{savedAt ? ` · last saved ${new Date(savedAt).toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit" })}` : ""}
            </TooltipContent>
          </Tooltip>
        ) : null}

        {/* The backup register */}
        {session ? (
          <BackupsDialog
            trigger={
              <Button
                variant="ghost"
                size="icon"
                aria-label="Backups and history"
                title="Backups · the safety net"
              >
                <History className="size-4" />
              </Button>
            }
          />
        ) : null}

        {/* Phase 12 — the session's privacy mode, worn on the masthead */}
        <PrivacyBadge onClick={() => setPrivacyOpen(true)} />

        {/* Household register */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Project actions">
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem
              onClick={() => {
                setDraft(project?.name ?? "");
                setEditing(true);
              }}
            >
              <Pencil className="size-4" /> Rename
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                if (!project) return;
                toast.promise(duplicateProject(project.id), {
                  loading: "Duplicating project…",
                  success: `“${project.name}” was duplicated.`,
                  error: "The project could not be duplicated.",
                });
              }}
            >
              <Copy className="size-4" /> Duplicate
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => openImport("append")}>
              <Plus className="size-4" /> Add data…
            </DropdownMenuItem>
            {session ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => setAboutOpen(true)}>
                  <Info className="size-4" /> Why these charts
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={generationActive}
                  onClick={() => setRegenOpen(true)}
                >
                  <RefreshCw className="size-4" /> Regenerate board
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => setPrivacyOpen(true)}>
                  <ShieldCheck className="size-4" /> Privacy &amp; data
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setDiagnosticsOpen(true)}>
                  <Activity className="size-4" /> Run diagnostics
                </DropdownMenuItem>
              </>
            ) : (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => setPrivacyOpen(true)}>
                  <ShieldCheck className="size-4" /> Privacy &amp; data
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setDiagnosticsOpen(true)}>
                  <Activity className="size-4" /> Run diagnostics
                </DropdownMenuItem>
              </>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setDeleting(true)} className="text-destructive focus:text-destructive">
              <Trash2 className="size-4" /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Regeneration confirm */}
      <AlertDialog open={regenOpen} onOpenChange={setRegenOpen}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-xl">Regenerate the board?</AlertDialogTitle>
            <AlertDialogDescription>
              The current arrangement will be replaced by a fresh composition from
              the active dataset. All figures are recomputed deterministically —
              the same data composes the same dashboard.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep this board</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setRegenOpen(false);
                void generate();
              }}
            >
              <RefreshCw className="size-3.5" />
              Regenerate
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* The full account — why every element exists */}
      <Dialog open={aboutOpen} onOpenChange={setAboutOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display text-xl">Why these charts</DialogTitle>
            <DialogDescription>
              Every element was selected by the deterministic composer — and each
              one explains itself.
            </DialogDescription>
          </DialogHeader>
          {doc ? (
            <div className="max-h-[52vh] overflow-y-auto pr-1">
              <ul className="space-y-3">
                {doc.pages.flatMap((page) =>
                  page.nodes.map((node) => (
                    <li key={node.id} className="rounded-md border border-border bg-card px-3.5 py-3">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="truncate font-display text-[14px] font-semibold">
                          {node.name ?? node.title ?? node.id}
                        </p>
                        <span className="shrink-0 text-[9px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
                          {node.kind}
                        </span>
                      </div>
                      {node.question ? (
                        <p className="mt-1 text-[11.5px] italic leading-relaxed text-muted-foreground">
                          Answers “{node.question}”
                        </p>
                      ) : null}
                      {node.rationale ? (
                        <p className="mt-1.5 border-t border-border pt-1.5 text-[11.5px] leading-relaxed text-foreground/80">
                          {node.rationale}
                        </p>
                      ) : null}
                    </li>
                  )),
                )}
              </ul>
              {doc.notes.length > 0 ? (
                <div className="mt-4 border-t border-border pt-3.5">
                  <p className="eyebrow">Composition decisions</p>
                  <ul className="mt-2 space-y-1.5">
                    {doc.notes.map((note, i) => (
                      <li key={i} className="flex items-start gap-1.5 text-[11.5px] leading-relaxed text-muted-foreground">
                        <span aria-hidden className="mt-[6px] size-1 shrink-0 rounded-full bg-gold" />
                        {note}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <p className="mt-4 text-center text-[10px] tabular text-muted-foreground/70">
                {countNodes(doc)} elements · composed {formatDate(doc.generatedAt)} ·
                {" "}
                {doc.aiAssisted ? "AI-assisted name" : "deterministic name"}
              </p>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Deletion confirm */}
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-xl">
              Delete “{project?.name}”?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This removes the project and its datasets from this device,
              permanently. There is no undo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={onDelete} className="bg-destructive text-white hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Phase 12 — the privacy centre and the diagnostics room */}
      <PrivacyDialog open={privacyOpen} onOpenChange={setPrivacyOpen} />
      <DiagnosticsDialog open={diagnosticsOpen} onOpenChange={setDiagnosticsOpen} />
    </header>
  );
}
