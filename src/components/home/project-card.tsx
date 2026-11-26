"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Copy,
  FileSpreadsheet,
  MoreHorizontal,
  Pencil,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { Monogram } from "@/components/brand/monogram";
import { fadeRise } from "@/components/motion";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatCompact, formatRelativeTime, pluralize } from "@/lib/format";
import type { ProjectMeta } from "@/lib/projects/types";
import { useAppStore } from "@/stores/use-app-store";
import { useProjectsStore } from "@/stores/use-projects-store";

/**
 * A project as an objet d'art in the gallery: a preview stage above,
 * a captioned name below. Opens the workspace; rename, duplicate and
 * delete live in a quiet menu.
 */
export function ProjectCard({ project }: { project: ProjectMeta }) {
  const openProject = useAppStore((s) => s.openProject);
  const renameProject = useProjectsStore((s) => s.renameProject);
  const deleteProject = useProjectsStore((s) => s.deleteProject);
  const duplicateProject = useProjectsStore((s) => s.duplicateProject);

  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(project.name);
  const [deleting, setDeleting] = useState(false);

  const summaries = project.datasetSummaries ?? [];
  // A single dataset named after its project needs no introduction.
  const showPills =
    summaries.length > 1 || (summaries.length === 1 && summaries[0].name !== project.name);
  const visible = summaries.slice(0, 2);

  const open = () => openProject(project.id);

  const commitRename = async () => {
    const next = nameDraft.trim();
    setRenaming(false);
    if (!next || next === project.name) return;
    await renameProject(project.id, next);
    toast.success("Project renamed", { description: `Now known as “${next}”.` });
  };

  const commitDelete = async () => {
    setDeleting(false);
    toast.promise(deleteProject(project.id), {
      loading: "Removing project…",
      success: `“${project.name}” was deleted.`,
      error: "The project could not be deleted.",
    });
  };

  const commitDuplicate = () => {
    toast.promise(duplicateProject(project.id), {
      loading: "Duplicating project…",
      success: `“${project.name}” was duplicated.`,
      error: "The project could not be duplicated.",
    });
  };

  return (
    <motion.article variants={fadeRise} className="group relative">
      <div
        role="button"
        tabIndex={0}
        aria-label={`Open project “${project.name}”`}
        onClick={open}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            open();
          }
        }}
        className="relative cursor-pointer overflow-hidden rounded-lg border border-border bg-card text-left shadow-card transition-all duration-300 ease-luxe focus-visible:opacity-100 hover:-translate-y-1 hover:border-gold/50 hover:shadow-card-hover"
      >
        {/* Preview stage */}
        <div className="dot-grid relative aspect-[16/10] border-b border-border bg-secondary/50">
          <div className="absolute inset-x-0 top-0 hairline-gold opacity-0 transition-opacity duration-500 group-hover:opacity-100" />
          <Monogram
            size={104}
            className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-foreground opacity-[0.07]"
          />
          {/* A whisper of the dashboards to come */}
          <svg
            viewBox="0 0 160 36"
            className="pointer-events-none absolute left-1/2 top-[62%] w-40 -translate-x-1/2 -translate-y-1/2"
            aria-hidden="true"
          >
            <polyline
              points="2,30 22,24 42,26 62,18 82,21 102,12 122,15 142,7 158,9"
              fill="none"
              stroke="var(--gold)"
              strokeWidth="1.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.32"
            />
            <circle cx="158" cy="9" r="1.6" fill="var(--gold)" opacity="0.5" />
          </svg>

          {/* Hover invitation */}
          <div className="pointer-events-none absolute inset-0 hidden items-center justify-center opacity-0 transition-opacity duration-300 group-hover:opacity-100 sm:flex">
            <span className="inline-flex items-center gap-2 rounded-full border border-gold/40 bg-card px-4 py-1.5 text-xs font-medium text-gold-strong shadow-card">
              Open workspace
              <ArrowRight className="size-3.5" />
            </span>
          </div>

          {/* Dataset capsules */}
          {showPills ? (
            <div className="absolute bottom-3 left-3 flex max-w-[82%] flex-wrap items-center gap-1.5">
              {visible.map((ds) => (
                <span
                  key={ds.id}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-card/85 px-2.5 py-1 text-[11px] text-muted-foreground backdrop-blur-[2px]"
                >
                  <FileSpreadsheet className="size-3 shrink-0 text-gold-strong" />
                  <span className="max-w-36 truncate text-foreground/80">{ds.name}</span>
                  <span className="tabular shrink-0">{formatCompact(ds.rowCount)} rows</span>
                </span>
              ))}
              {summaries.length > 2 ? (
                <span className="inline-flex items-center rounded-full border border-border bg-card/85 px-2.5 py-1 text-[11px] text-muted-foreground">
                  +{summaries.length - 2}
                </span>
              ) : null}
            </div>
          ) : null}

          {/* Quiet menu */}
          <div
            className="absolute right-2 top-2"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label={`Actions for ${project.name}`}
                  className="size-8 rounded-md border-border bg-card/90 opacity-0 shadow-card transition-opacity duration-200 focus-visible:opacity-100 data-[state=open]:opacity-100 group-hover:opacity-100"
                >
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem onClick={open}>
                  <ArrowRight className="size-4" /> Open
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    setNameDraft(project.name);
                    setRenaming(true);
                  }}
                >
                  <Pencil className="size-4" /> Rename
                </DropdownMenuItem>
                <DropdownMenuItem onClick={commitDuplicate}>
                  <Copy className="size-4" /> Duplicate
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => setDeleting(true)}
                  className="text-destructive focus:text-destructive"
                >
                  <Trash2 className="size-4" /> Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Caption */}
        <div className="p-4">
          <h3 className="truncate font-display text-[17px] font-semibold leading-snug text-foreground">
            {project.name}
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            <span className="tabular">{pluralize(summaries.length, "dataset")}</span>
            <span aria-hidden> · </span>
            {formatRelativeTime(project.updatedAt)}
          </p>
        </div>
      </div>

      {/* Rename */}
      <Dialog open={renaming} onOpenChange={setRenaming}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-xl">Rename project</DialogTitle>
            <DialogDescription>
              A quiet title for “{project.name}”.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void commitRename();
            }}
          >
            <Input
              autoFocus
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setRenaming(false);
              }}
              className="h-10"
              aria-label="Project name"
            />
            <DialogFooter className="mt-5">
              <Button type="button" variant="ghost" onClick={() => setRenaming(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!nameDraft.trim()}>
                Rename
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete */}
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-xl">
              Delete “{project.name}”?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This removes the project and its {pluralize(summaries.length, "dataset")} from
              this device, permanently. There is no undo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={commitDelete}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </motion.article>
  );
}
