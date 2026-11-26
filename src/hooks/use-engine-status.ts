"use client";

import { useEffect, useState } from "react";
import {
  getEngineState,
  subscribeEngineState,
  type EngineState,
} from "@/engines/data";

/**
 * Live data-engine status for the workspace status bar.
 * The engine may upgrade itself from the local JS engine to DuckDB-Wasm
 * once the WebAssembly module finishes loading in the background.
 */
export function useEngineStatus(): EngineState {
  const [state, setState] = useState<EngineState>(getEngineState);

  useEffect(() => {
    // Sync once mounted (async, to keep render pure), then follow live updates.
    const sync = setTimeout(() => setState(getEngineState()), 0);
    const unsubscribe = subscribeEngineState((s) => setState(s));
    return () => {
      clearTimeout(sync);
      unsubscribe();
    };
  }, []);

  return state;
}
