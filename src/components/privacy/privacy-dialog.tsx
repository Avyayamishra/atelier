"use client";

import { useState } from "react";
import { Database, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { ConsentDialog } from "@/components/privacy/consent-dialog";
import { getNetworkJournal } from "@/lib/privacy/network-journal";
import { usePrivacyStore } from "@/stores/use-privacy-store";

/**
 * ATELIER — THE PRIVACY CENTRE (phase 12)
 *
 * The room where every privacy claim the product makes is laid out and,
 * where possible, proven from this session's own records: the mode and
 * its switch (consent required to turn on, one click to turn off),
 * what each advisory route would transmit, the network journal's count
 * of requests that actually left the device, and where everything
 * lives (IndexedDB, this device, no accounts, no servers).
 */

export function PrivacyDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const aiEnabled = usePrivacyStore((s) => s.aiEnabled);
  const consentedAt = usePrivacyStore((s) => s.consentedAt);
  const aiCalls = usePrivacyStore((s) => s.aiCallsThisSession);
  const revokeConsent = usePrivacyStore((s) => s.revokeConsent);
  const [consentOpen, setConsentOpen] = useState(false);

  // The journal is live evidence — read at render while the centre is
  // open (a cheap synchronous snapshot of this session's own records).
  const journal = open ? getNetworkJournal() : null;
  const journalCount = journal?.outboundCount ?? 0;
  const journalAi = journal ? journal.entries.filter((e) => e.ai).length : 0;

  const handleSwitch = (checked: boolean): void => {
    if (checked) {
      // consent first — the switch never turns itself on
      setConsentOpen(true);
    } else {
      revokeConsent();
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-display text-xl">
              <ShieldCheck className="size-4 text-gold" aria-hidden />
              Privacy &amp; data
            </DialogTitle>
            <DialogDescription>
              Where your data lives, what may ever leave this device, and the
              evidence for both — from this session itself.
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[60vh] space-y-5 overflow-y-auto pr-1">
            {/* ---- the mode ---- */}
            <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-card/60 p-3.5">
              <div className="min-w-0">
                <Label htmlFor="ai-advisor-switch" className="text-[13px] font-medium">
                  AI advisor connectivity
                </Label>
                <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
                  {aiEnabled
                    ? consentedAt
                      ? `On, with your consent since ${new Date(consentedAt).toLocaleString()}. Off takes one click.`
                      : "On."
                    : "Off — local-only mode. Every feature answers through the deterministic engines on this device."}
                </p>
              </div>
              <Switch
                id="ai-advisor-switch"
                checked={aiEnabled}
                onCheckedChange={handleSwitch}
                aria-label="AI advisor connectivity"
              />
            </div>

            {/* ---- what the advisor would see ---- */}
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                What the advisor receives — when on
              </p>
              <ul className="mt-2 space-y-1.5">
                {[
                  "Column names, types, distinct counts, up to three sample values",
                  "Your question, the schema, and facts already computed on-device",
                  "Nothing else — never full rows, files, dashboards or exports",
                ].map((line) => (
                  <li
                    key={line}
                    className="flex items-start gap-2 text-[12px] leading-relaxed text-foreground/80"
                  >
                    <span aria-hidden className="mt-1.5 size-1 shrink-0 rounded-full bg-gold" />
                    {line}
                  </li>
                ))}
              </ul>
            </div>

            <Separator />

            {/* ---- session evidence ---- */}
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                This session&rsquo;s evidence
              </p>
              <dl className="mt-2 space-y-1.5 text-[12px]">
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted-foreground">Outbound requests (network journal)</dt>
                  <dd className="tabular font-medium">
                    {journalCount}
                    {journalAi > 0 ? ` — ${journalAi} advisory, with consent` : ""}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted-foreground">Advisory calls counted</dt>
                  <dd className="tabular font-medium">{aiCalls}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted-foreground">Telemetry</dt>
                  <dd className="font-medium">None — no such code exists</dd>
                </div>
              </dl>
            </div>

            <Separator />

            {/* ---- where everything lives ---- */}
            <div className="flex items-start gap-3 rounded-lg border border-border bg-card/60 p-3.5">
              <Database className="mt-0.5 size-4 shrink-0 text-gold" aria-hidden />
              <p className="text-[12px] leading-relaxed text-foreground/80">
                Projects, datasets and the recovery journal live in this
                browser&rsquo;s IndexedDB and localStorage — on this device,
                readable by you, deletable at any time. There are no
                accounts, no servers holding your work, and no upload path
                other than the advisory switch above.
              </p>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ConsentDialog open={consentOpen} onOpenChange={setConsentOpen} />
    </>
  );
}
