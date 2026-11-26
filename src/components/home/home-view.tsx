"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Compass, Cpu, FileSpreadsheet, FolderOpen, Loader2, Plus, Search, ShieldCheck, Upload } from "lucide-react";
import { toast } from "sonner";

import { BrandLockup, Monogram } from "@/components/brand/monogram";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import { fadeRise, staggerContainer } from "@/components/motion";
import { EmptyGallery } from "@/components/home/empty-gallery";
import { NewProjectCard } from "@/components/home/new-project-card";
import { ProjectCard } from "@/components/home/project-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { pluralize } from "@/lib/format";
import { importProjectFile, parseProjectFile, PortFileError } from "@/lib/projects";
import { useAppStore } from "@/stores/use-app-store";
import { useProjectsStore } from "@/stores/use-projects-store";

/**
 * The Atelier home — an editorial front page for your private analytics
 * gallery: a composed statement above, the collection of projects below.
 */
export function HomeView() {
  const { projects, loaded, ensureLoaded, refresh } = useProjectsStore();
  const openImport = useAppStore((s) => s.openImport);
  const openProject = useAppStore((s) => s.openProject);
  const [query, setQuery] = useState("");
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void ensureLoaded();
  }, [ensureLoaded]);

  /* Opening a project file the user hands over — the browser cannot browse
     the disk uninvited, so the file is chosen, then read, entirely locally. */
  const onProjectFile = async (file: File | null | undefined) => {
    if (!file) return;
    setImporting(true);
    try {
      const bundle = await parseProjectFile(file);
      if (bundle.format !== "atelier-project") {
        throw new PortFileError(
          "That file is a design configuration — open it inside a project’s export studio.",
        );
      }
      const meta = await importProjectFile(bundle);
      await refresh();
      toast.success("Project imported", {
        description: `“${meta.name}” joined your gallery — opening it now.`,
      });
      openProject(meta.id);
    } catch (error) {
      toast.error("The file could not be opened", {
        description:
          error instanceof PortFileError
            ? error.message
            : "It could not be read as an Atelier project.",
      });
    } finally {
      setImporting(false);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((p) => p.name.toLowerCase().includes(q));
  }, [projects, query]);

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      {/* Top bar */}
      <header className="sticky top-0 z-40 border-b border-border bg-background">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-4 px-6 lg:px-10">
          <BrandLockup caption="Data Studio" />

          <div className="relative ml-auto hidden md:block">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search projects…"
              aria-label="Search projects by name"
              className="h-9 w-56 rounded-md border-border bg-card pl-9 text-sm placeholder:text-muted-foreground lg:w-64"
            />
          </div>

          <div className="ml-auto flex items-center gap-2 md:ml-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="sr-only"
              aria-label="Open an Atelier project file"
              onChange={(e) => {
                void onProjectFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <Button
              variant="outline"
              size="icon"
              aria-label="Open a project file"
              title="Open a project file (.atelier.json)"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className="size-9"
            >
              {importing ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <FolderOpen className="size-4" />
              )}
            </Button>
            <ThemeToggle />
            <Button onClick={() => openImport("create")} className="gap-2">
              <Plus className="size-4" />
              <span className="hidden sm:inline">New project</span>
            </Button>
          </div>
        </div>
      </header>

      {/* Statement */}
      <section className="relative overflow-hidden border-b border-border">
        <Monogram
          size={360}
          className="pointer-events-none absolute -right-20 -top-16 text-foreground opacity-[0.03]"
        />
        <div className="mx-auto w-full max-w-6xl px-6 py-16 md:py-24 lg:px-10">
          <motion.div variants={staggerContainer} initial="hidden" animate="visible">
            <motion.p variants={fadeRise} className="eyebrow">
              Private · on-device analytics
            </motion.p>
            <motion.h1
              variants={fadeRise}
              className="mt-4 max-w-3xl font-display text-4xl font-semibold leading-[1.08] tracking-tight md:text-6xl"
            >
              Your data,
              <br />
              <em className="italic text-gold-strong">beautifully told.</em>
            </motion.h1>
            <motion.p
              variants={fadeRise}
              className="mt-6 max-w-xl text-[15px] leading-relaxed text-muted-foreground"
            >
              Atelier studies your spreadsheet the moment it arrives — profiling
              every column, computing the figures that matter, and proposing the
              visuals an executive would ask for. Nothing ever leaves your device.
            </motion.p>
            <motion.div variants={fadeRise} className="mt-9 flex flex-wrap items-center gap-3">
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
            <motion.div
              variants={fadeRise}
              className="mt-9 flex flex-wrap gap-x-7 gap-y-2.5 text-xs text-muted-foreground"
            >
              <span className="inline-flex items-center gap-2">
                <ShieldCheck className="size-3.5 text-gold-strong" />
                Files never leave this device
              </span>
              <span className="inline-flex items-center gap-2">
                <Cpu className="size-3.5 text-gold-strong" />
                Local analysis engine
              </span>
              <span className="inline-flex items-center gap-2">
                <FileSpreadsheet className="size-3.5 text-gold-strong" />
                CSV & Excel, ready on arrival
              </span>
            </motion.div>
          </motion.div>
        </div>
      </section>

      {/* The gallery */}
      <main className="flex-1">
        <section className="mx-auto w-full max-w-6xl px-6 py-14 lg:px-10">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="eyebrow">The gallery</p>
              <h2 className="mt-2 font-display text-[28px] font-semibold leading-none tracking-tight">
                Your projects
              </h2>
            </div>
            {loaded ? (
              <p className="text-xs text-muted-foreground">
                <span className="tabular">{pluralize(projects.length, "project")}</span>
                <span aria-hidden> · </span>
                <span>sorted by recent</span>
              </p>
            ) : null}
          </div>
          <div className="hairline-gold mt-5" />

          <div className="mt-8">
            {!loaded ? (
              <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="shimmer overflow-hidden rounded-lg border border-border">
                    <Skeleton className="aspect-[16/10] rounded-none bg-muted/40" />
                    <div className="space-y-2.5 p-4">
                      <Skeleton className="h-4 w-3/5 bg-muted/60" />
                      <Skeleton className="h-3 w-2/5 bg-muted/40" />
                    </div>
                  </div>
                ))}
              </div>
            ) : projects.length === 0 ? (
              <EmptyGallery />
            ) : (
              <motion.div
                variants={staggerContainer}
                initial="hidden"
                animate="visible"
                className={cn(
                  "grid gap-6",
                  filtered.length + 1 <= 2
                    ? "sm:grid-cols-2"
                    : "sm:grid-cols-2 xl:grid-cols-3"
                )}
              >
                {filtered.map((project) => (
                  <ProjectCard key={project.id} project={project} />
                ))}
                <NewProjectCard />
              </motion.div>
            )}

            {loaded && projects.length > 0 && filtered.length === 0 ? (
              <p className="py-16 text-center text-sm text-muted-foreground">
                No projects match “{query}”.
              </p>
            ) : null}
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="mt-auto border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-6 py-6 text-[11px] text-muted-foreground sm:flex-row lg:px-10">
          <span className="inline-flex items-center gap-2.5">
            <Monogram size={15} />
            <span className="tracking-[0.14em] uppercase">Atelier — data, crafted locally.</span>
          </span>
          <span className="inline-flex items-center gap-2">
            <ShieldCheck className="size-3.5 text-gold-strong" />
            Privacy-first · Phase 1 · Foundation
          </span>
        </div>
      </footer>
    </div>
  );
}
