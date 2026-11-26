"use client";

import { cn } from "@/lib/utils";
import type { ColumnProfile } from "@/engines/data/types";

/**
 * A whisper of a column's distribution — a champagne mini-histogram for
 * numbers, the head of the category ladder for text. Pure CSS bars: no
 * chart engine wakes up for twenty-eight pixels.
 */
export function DistributionSpark({
  profile,
  className,
}: {
  profile: ColumnProfile;
  className?: string;
}) {
  const bars = prepareBars(profile);

  if (bars.length < 2) return null;

  const max = Math.max(...bars);
  if (max <= 0) return null;

  return (
    <div
      role="img"
      aria-label="Distribution preview of this column"
      className={cn("flex h-7 items-end gap-[2px]", className)}
    >
      {bars.map((count, i) => {
        const h = Math.max(1, Math.round((count / max) * 28));
        return (
          <span
            key={i}
            aria-hidden
            className="w-full min-w-[3px] rounded-[1px] bg-gold/55 transition-colors duration-300"
            style={{ height: `${h}px` }}
          />
        );
      })}
    </div>
  );
}

/** Numeric histogram first; categorical top-values ladder as fallback. */
function prepareBars(profile: ColumnProfile): number[] {
  if (profile.histogram && profile.histogram.counts.length > 1) {
    return profile.histogram.counts;
  }
  if (profile.topValues && profile.topValues.length > 1) {
    return profile.topValues.slice(0, 12).map((v) => v.count);
  }
  return [];
}
