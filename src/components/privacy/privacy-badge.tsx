"use client";

import { WifiOff } from "lucide-react";
import { BrainCircuit, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { usePrivacyStore } from "@/stores/use-privacy-store";
import { cn } from "@/lib/utils";

/**
 * ATELIER — THE PRIVACY BADGE (phase 12)
 *
 * The standing indicator of the session's mode, worn on the masthead:
 * the gold shield of local-only by default, the quiet mark of the
 * advisor when it has been consented to, its pulse while an advisory
 * call is actually in flight, and the honest offline note. One click
 * opens the privacy centre, where every claim on the badge is provable
 * from the session's own journal.
 */

export function PrivacyBadge({ onClick }: { onClick: () => void }) {
  const aiEnabled = usePrivacyStore((s) => s.aiEnabled);
  const aiInFlight = usePrivacyStore((s) => s.aiInFlight);
  const offline = usePrivacyStore((s) => s.offline);

  const label = offline
    ? "Offline — everything works, the advisor rests"
    : aiEnabled
      ? aiInFlight
        ? "Advising…"
        : "AI advisory on — disclosed, counted"
      : "Local-only — nothing leaves this device";

  const Icon = offline ? WifiOff : aiEnabled ? BrainCircuit : ShieldCheck;

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={onClick}
      aria-label={`Privacy mode: ${label}. Open the privacy centre.`}
      title={label}
      className={cn(
        "h-7 gap-1.5 rounded-md px-2 text-[10.5px] font-medium uppercase tracking-[0.12em] text-foreground/60 hover:text-foreground/85",
        aiEnabled && !offline && "text-primary/80 hover:text-primary",
        aiInFlight && "animate-pulse",
      )}
    >
      <Icon className={cn("size-3.5", !aiEnabled && !offline && "text-gold")} aria-hidden />
      <span className="hidden sm:inline">
        {offline ? "Offline" : aiEnabled ? "AI advisory" : "Local-only"}
      </span>
    </Button>
  );
}
