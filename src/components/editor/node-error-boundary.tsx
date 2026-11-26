"use client";

import { Component, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";

/**
 * ATELIER — THE NODE ERROR BOUNDARY (phase 12)
 *
 * Reliability at the element scale: a chart that throws (a library hiccup,
 * a hostile data shape) must never take the board, the session or the
 * user's work with it. The boundary catches the fault and renders a quiet
 * admission in the element's own frame — the data behind the element is
 * untouched in IndexedDB — with a single honest recourse: try again.
 */

interface BoundaryProps {
  /** what to call the element in the fallback ("Chart", "KPI card"…) */
  label: string;
  children: ReactNode;
}

interface BoundaryState {
  failed: boolean;
}

export class NodeErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false };

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  componentDidCatch(error: unknown): void {
    // Observed, not transmitted: the fault never leaves this device.
    console.warn("[atelier] An element could not be rendered:", error);
  }

  private retry = (): void => {
    this.setState({ failed: false });
  };

  render(): ReactNode {
    if (this.state.failed) {
      return (
        <div
          role="alert"
          className="flex h-full w-full flex-col items-center justify-center gap-2 border border-dashed px-3 py-4 text-center"
          style={{ borderColor: "color-mix(in srgb, currentColor 25%, transparent)" }}
        >
          <p className="text-[11px] font-medium opacity-80">
            This {this.label.toLowerCase()} could not be drawn
          </p>
          <p className="max-w-[240px] text-[10.5px] leading-relaxed opacity-60">
            The element stumbled — your data and the rest of the board are untouched.
          </p>
          <button
            type="button"
            onClick={this.retry}
            className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[10.5px] transition-colors hover:bg-accent"
            style={{ borderColor: "color-mix(in srgb, currentColor 22%, transparent)" }}
          >
            <RefreshCw className="size-3" aria-hidden />
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
