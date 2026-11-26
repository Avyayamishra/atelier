"use client";

import { motion } from "framer-motion";
import { Compass, Upload } from "lucide-react";

import { Monogram } from "@/components/brand/monogram";
import { fadeRise, staggerContainer } from "@/components/motion";
import { Button } from "@/components/ui/button";
import { useAppStore } from "@/stores/use-app-store";

const STEPS = [
  {
    n: "01",
    title: "Import",
    body: "A CSV or Excel file from your device — nothing is uploaded anywhere.",
  },
  {
    n: "02",
    title: "Study",
    body: "Columns are typed and profiled; key figures surface on their own.",
  },
  {
    n: "03",
    title: "Compose",
    body: "Recommended visuals, arranged your way on a prepared canvas.",
  },
];

/**
 * The gallery before the first acquisition — an invitation, not a wall
 * of empty scaffolding.
 */
export function EmptyGallery() {
  const openImport = useAppStore((s) => s.openImport);

  return (
    <motion.div
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
      className="mx-auto max-w-2xl py-14 text-center"
    >
      <motion.div variants={fadeRise} className="flex justify-center">
        <Monogram size={72} />
      </motion.div>
      <motion.h3
        variants={fadeRise}
        className="mt-6 font-display text-3xl font-semibold tracking-tight"
      >
        Begin your first dashboard
      </motion.h3>
      <motion.p
        variants={fadeRise}
        className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted-foreground"
      >
        Bring a CSV or Excel file. Atelier will study it, profile every column
        and propose your first visuals — privately, on this device.
      </motion.p>
      <motion.div variants={fadeRise} className="mt-8 flex flex-wrap justify-center gap-3">
        <Button size="lg" className="gap-2.5" onClick={() => openImport("create")}>
          <Upload className="size-4" /> Import data
        </Button>
        <Button
          size="lg"
          variant="outline"
          className="gap-2.5"
          onClick={() => openImport("create", true)}
        >
          <Compass className="size-4" /> Explore a sample
        </Button>
      </motion.div>

      <motion.dl
        variants={fadeRise}
        className="mt-16 grid border-t border-border pt-8 text-left sm:grid-cols-3 sm:gap-8"
      >
        {STEPS.map((step) => (
          <div key={step.n} className="px-2 py-4 sm:py-0">
            <dt className="font-display text-sm italic text-gold-strong">{step.n}</dt>
            <dd>
              <p className="mt-1.5 font-display text-base font-semibold">{step.title}</p>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{step.body}</p>
            </dd>
          </div>
        ))}
      </motion.dl>
    </motion.div>
  );
}
