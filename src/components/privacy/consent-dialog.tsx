"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ShieldCheck } from "lucide-react";
import { usePrivacyStore } from "@/stores/use-privacy-store";

/**
 * ATELIER — THE CONSENT DIALOG (privacy layer)
 *
 * The only door through which the AI advisor can be switched on, and it
 * opens with the full disclosure: what is transmitted, to which of the
 * app's own routes, and — named plainly — what never is. Declining
 * costs nothing: every feature answers through its deterministic
 * offline brain, and local-only remains the mode of the session.
 */

const TRANSMITTED: { surface: string; what: string }[] = [
  {
    surface: "The interpreter",
    what: "Column names, types, distinct counts and up to three sample values per column.",
  },
  {
    surface: "The board namer",
    what: "Column names and the titles of the elements already composed.",
  },
  {
    surface: "The analyst",
    what: "Your question, the schema (names, types, roles) and facts already computed on-device.",
  },
];

const NEVER: string[] = [
  "Your files — CSV and Excel never leave this device",
  "Full rows of any dataset",
  "Your dashboards, exports or project files",
  "Any telemetry — there is no such code in this app",
];

export function ConsentDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const grantConsent = usePrivacyStore((s) => s.grantConsent);
  const noteDeclined = usePrivacyStore((s) => s.noteDeclined);

  const accept = (): void => {
    grantConsent();
    onOpenChange(false);
  };

  const decline = (): void => {
    noteDeclined();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display text-xl">
            <ShieldCheck className="size-4 text-gold" aria-hidden />
            Enable the AI advisor?
          </DialogTitle>
          <DialogDescription>
            Optional, disclosed, and reversible at any moment. Everything works
            without it — the deterministic engines on this device answer
            every question already.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
              What would be transmitted
            </p>
            <dl className="mt-2 space-y-2">
              {TRANSMITTED.map((item) => (
                <div key={item.surface} className="grid grid-cols-[92px_1fr] gap-x-3">
                  <dt className="text-[12px] font-medium text-foreground/85">{item.surface}</dt>
                  <dd className="text-[12px] leading-relaxed text-muted-foreground">{item.what}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
              Requests go to this app&rsquo;s own advisory routes only — never
              to a third party — and are counted on the badge and in the
              privacy centre each time.
            </p>
          </div>

          <div className="rounded-lg border border-border bg-card/60 p-3">
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
              Never transmitted
            </p>
            <ul className="mt-1.5 space-y-1">
              {NEVER.map((line) => (
                <li key={line} className="flex items-start gap-2 text-[12px] leading-relaxed text-foreground/80">
                  <span aria-hidden className="mt-1 size-1 shrink-0 rounded-full bg-gold" />
                  {line}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="ghost" onClick={decline}>
            Keep local-only
          </Button>
          <Button variant="default" onClick={accept} autoFocus>
            Enable the advisor
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
