"use client";

/**
 * ATELIER — THE BACKUP REGISTER
 *
 * The safety net, filed: every frozen moment of this project (taken by
 * hand, or automatically before a regeneration replaces the board) listed
 * with the time and the reason. Restore rewrites the project exactly as
 * it stood — no merging, no salvaging. Download carries a frozen moment
 * off the device as a project file. The register keeps five per project;
 * the oldest quietly retires.
 */

import { useCallback, useEffect, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  Download,
  History,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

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
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  createBackup,
  deleteBackupRecord,
  downloadBackupFile,
  listBackups,
  restoreBackup,
  type BackupRecord,
} from "@/lib/projects";
import { useEditorStore } from "@/stores/use-editor-store";
import { useProjectsStore } from "@/stores/use-projects-store";
import { formatDate } from "@/lib/format";

const REASON_NOTE: Record<BackupRecord["reason"], string> = {
  manual: "Saved by hand",
  "pre-regeneration": "Frozen before a regeneration replaced the board",
  auto: "Automatic checkpoint",
};

export function BackupsDialog({ trigger }: { trigger: React.ReactNode }) {
  const projectId = useEditorStore((s) => s.projectId);
  const projectName = useEditorStore((s) => s.project?.name);

  const [open, setOpen] = useState(false);
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);
  const [restoring, setRestoring] = useState<BackupRecord | null>(null);

  const refresh = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      setBackups(await listBackups(projectId));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);

  const onBackUpNow = async () => {
    if (!projectId) return;
    setWorking(true);
    try {
      const record = await createBackup(projectId, "manual");
      if (record) {
        toast.success("The moment is frozen", {
          description: `${projectName ?? "The project"} as it stands, filed in the local register.`,
        });
        await refresh();
      } else {
        toast.error("The backup could not be taken");
      }
    } finally {
      setWorking(false);
    }
  };

  const onRestore = async () => {
    if (!projectId || !restoring) return;
    setWorking(true);
    try {
      const meta = await restoreBackup(restoring.id);
      if (meta) {
        await useProjectsStore.getState().refresh();
        await useEditorStore.getState().loadProject(projectId);
        toast.success("Restored", {
          description: `“${meta.name}” was rewritten to ${formatDate(restoring.createdAt)} — design and data both.`,
        });
        setOpen(false);
      } else {
        toast.error("The backup could not be restored");
      }
    } finally {
      setWorking(false);
      setRestoring(null);
    }
  };

  const onDelete = async (record: BackupRecord) => {
    await deleteBackupRecord(record.id);
    await refresh();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="rounded-xl p-0 sm:max-w-lg">
        <DialogHeader className="border-b border-border px-5 pb-3 pt-4">
          <DialogTitle className="flex items-center gap-2 font-display text-[17px] font-semibold">
            <History className="size-4 text-gold-strong" aria-hidden />
            Backups & history
          </DialogTitle>
          <DialogDescription className="text-[11.5px] leading-relaxed">
            Frozen moments of this project, kept on this device — five at a
            time, the oldest retiring quietly. A backup is also taken
            automatically before a regeneration replaces the board.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between gap-3 px-5 pt-3">
          <p className="text-[11px] text-muted-foreground">
            {loading ? "Reading the register…" : `${backups.length} frozen ${backups.length === 1 ? "moment" : "moments"}`}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 text-[11.5px]"
            disabled={working || loading || !projectId}
            onClick={() => void onBackUpNow()}
          >
            {working ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
            Back up now
          </Button>
        </div>

        <div className="max-h-[46vh] overflow-y-auto px-5 pb-5 pt-2">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-[11px] text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> Opening the register…
            </div>
          ) : backups.length === 0 ? (
            <div className="flex flex-col items-center gap-2.5 py-10 text-center">
              <Archive className="size-7 text-muted-foreground/50" aria-hidden />
              <p className="max-w-[300px] text-[11.5px] leading-relaxed text-muted-foreground">
                Nothing is frozen yet. Back up by hand, or let the register
                catch the board before the next regeneration.
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {backups.map((record) => (
                <li
                  key={record.id}
                  className="flex items-center gap-3 rounded-md border border-border bg-card px-3.5 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-display text-[13px] font-semibold">
                      {record.bundle.project.name}
                    </p>
                    <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                      {formatDate(record.createdAt)} ·{" "}
                      {new Date(record.createdAt).toLocaleTimeString("en", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </p>
                    <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted-foreground/85">
                      {REASON_NOTE[record.reason]} ·{" "}
                      {(record.bundle.datasets ?? []).length} dataset
                      {(record.bundle.datasets ?? []).length === 1 ? "" : "s"} ·{" "}
                      {(record.bundle.datasets ?? []).reduce((n, d) => n + d.rowCount, 0).toLocaleString()} rows
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Download this backup as a project file"
                      title="Download as project file"
                      onClick={() => downloadBackupFile(record)}
                    >
                      <Download className="size-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Delete this backup"
                      title="Retire this backup"
                      onClick={() => void onDelete(record)}
                    >
                      <Trash2 className="size-3.5 text-muted-foreground" />
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1.5 text-[11.5px]"
                      disabled={working}
                      onClick={() => setRestoring(record)}
                    >
                      <ArchiveRestore className="size-3.5" />
                      Restore
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* The restoration ledger note */}
        <p className="border-t border-border px-5 py-3 text-center text-[10.5px] leading-relaxed text-muted-foreground">
          Restoring rewrites the project exactly as it stood — design and data
          both, no merging. The current board is not kept: back it up first if
          it matters.
        </p>
      </DialogContent>

      {/* Restore confirmation */}
      <AlertDialog open={restoring !== null} onOpenChange={(v) => !v && setRestoring(null)}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-xl">
              Restore this moment?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {restoring
                ? `“${restoring.bundle.project.name}” will be rewritten to ${formatDate(restoring.createdAt)} — the design and every dataset exactly as they stood then. What the project holds now is replaced.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep the present</AlertDialogCancel>
            <AlertDialogAction disabled={working} onClick={() => void onRestore()}>
              {working ? <Loader2 className="size-3.5 animate-spin" /> : <ArchiveRestore className="size-3.5" />}
              Restore
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
