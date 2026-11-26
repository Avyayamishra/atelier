"use client";

import { useEffect, useState } from "react";

/**
 * Whether the Shift key is held right now — the reliable way for a
 * chart click to know it meant "filter this period" rather than "drill
 * into it". Keydown/keyup listeners on the window; nothing else.
 */
export function useShiftHeld(): boolean {
  const [shift, setShift] = useState(false);
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "Shift") setShift(true);
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === "Shift") setShift(false);
    };
    const blur = () => setShift(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);
  return shift;
}
