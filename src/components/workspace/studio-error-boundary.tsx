"use client";

import { Component, type ReactNode } from "react";
import { RefreshCw, RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Monogram } from "@/components/brand/monogram";

/**
 * ATELIER — THE STUDIO ERROR BOUNDARY (phase 12)
 *
 * Reliability at the room scale: whatever fault escapes a panel or an
 * element lands here instead of a white screen. The recovery journal,
 * the project records and everything already saved stay safe on this
 * device; the two roads offered are equally honest — restart the room
 * in place, or reload the studio whole. The fault itself is observed on
 * the console only. It is never sent anywhere.
 */

interface BoundaryProps {
  children: ReactNode;
}

interface BoundaryState {
  failed: boolean;
  /** bumped by the retry button to remount the children afresh */
  attempt: number;
}

export class StudioErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false, attempt: 0 };

  static getDerivedStateFromError(): Partial<BoundaryState> {
    return { failed: true };
  }

  componentDidCatch(error: unknown): void {
    console.warn("[atelier] The studio hit a fault and was contained:", error);
  }

  private retry = (): void => {
    this.setState((s) => ({ failed: false, attempt: s.attempt + 1 }));
  };

  private reload = (): void => {
    window.location.reload();
  };

  render(): ReactNode {
    if (this.state.failed) {
      return (
        <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-background px-6 text-center">
          <Monogram size={52} className="opacity-80" />
          <div className="max-w-md space-y-2">
            <h1 className="font-display text-xl font-semibold">The studio hit a fault</h1>
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              The room closed itself safely. Your projects, datasets and
              recovery journal are untouched on this device — nothing was
              lost, and nothing was sent anywhere.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Button variant="default" onClick={this.retry}>
              <RotateCcw className="mr-2 size-4" aria-hidden />
              Restart the room
            </Button>
            <Button variant="outline" onClick={this.reload}>
              <RefreshCw className="mr-2 size-4" aria-hidden />
              Reload the studio
            </Button>
          </div>
        </div>
      );
    }
    return (
      <div key={this.state.attempt}>
        {this.props.children}
      </div>
    );
  }
}
