"use client";

import { Clock3, RotateCcw, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useDesignStore } from "@/stores/use-design-store";
import { countNodes } from "@/engines/editor/types";

/**
 * ATELIER — THE RECOVERY BANNER (phase 12)
 *
 * The quiet apology after a hard exit: when a session opens and the crash
 * journal holds work newer than the saved board, this strip appears
 * beneath the masthead — what was found, when it was found, and the two
 * honest roads: take the recovered board, or keep the saved one. Either
 * way the journal itself is settled the moment the choice is made.
 */

function timeAgo(at: number): string {
  const seconds = Math.max(1, Math.round((Date.now() - at) / 1000));
  if (seconds < 60) return "moments ago";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  return `${Math.round(hours / 24)} day${Math.round(hours / 24) === 1 ? "" : "s"} ago`;
}

export function RecoveryBanner() {
  const recovery = useDesignStore((s) => s.recovery);
  const restoreRecovery = useDesignStore((s) => s.restoreRecovery);
  const dismissRecovery = useDesignStore((s) => s.dismissRecovery);

  if (!recovery) return null;

  const elements = countNodes(recovery.doc);

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-gold/[0.08] px-4 py-2 text-[12px]"
    >
      <span className="flex min-w-0 items-center gap-2 text-foreground/85">
        <Clock3 className="size-3.5 shrink-0 text-gold" aria-hidden />
        <span className="truncate">
          Unsaved changes from <strong>{timeAgo(recovery.savedAt)}</strong> were
          recovered — {elements} element{elements === 1 ? "" : "s"} on{" "}
          {recovery.doc.pages.length} page{recovery.doc.pages.length === 1 ? "" : "s"}.
        </span>
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-2">
        <Button
          size="sm"
          variant="default"
          className="h-7 px-3 text-[11.5px]"
          onClick={restoreRecovery}
        >
          <RotateCcw className="mr-1.5 size-3" aria-hidden />
          Restore the board
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 px-2.5 text-[11.5px]"
          onClick={dismissRecovery}
        >
          <X className="mr-1 size-3" aria-hidden />
          Keep the saved version
        </Button>
      </span>
    </div>
  );
}
