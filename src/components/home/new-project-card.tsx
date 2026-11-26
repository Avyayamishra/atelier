"use client";

import { motion } from "framer-motion";
import { Plus } from "lucide-react";

import { Monogram } from "@/components/brand/monogram";
import { fadeRise } from "@/components/motion";
import { useAppStore } from "@/stores/use-app-store";

/**
 * The gallery's standing invitation — a dashed acquisition card,
 * always the next place to begin.
 */
export function NewProjectCard() {
  const openImport = useAppStore((s) => s.openImport);

  return (
    <motion.div variants={fadeRise}>
      <button
        type="button"
        onClick={() => openImport("create")}
        aria-label="Begin a new project — import a CSV or Excel file"
        className="group flex h-full w-full cursor-pointer flex-col items-center justify-center gap-4 rounded-lg border border-dashed border-border bg-card/40 p-8 text-center transition-all duration-300 ease-luxe hover:border-gold/60 hover:bg-gold-soft/30"
      >
        <span className="flex size-10 items-center justify-center rounded-full border border-border bg-card transition-colors duration-300 group-hover:border-gold/50">
          <Plus className="size-4 text-gold-strong" />
        </span>
        <span>
          <span className="block font-display text-[15px] font-semibold leading-snug">
            Begin a new project
          </span>
          <span className="mt-1.5 block text-[11px] leading-relaxed text-muted-foreground">
            Import a CSV or Excel file from this device —
            <br className="hidden sm:block" /> profiled and private by default.
          </span>
        </span>
        <Monogram size={18} className="opacity-40" />
      </button>
    </motion.div>
  );
}
