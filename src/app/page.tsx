"use client";

import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ThemeProvider } from "next-themes";

import { HomeView } from "@/components/home/home-view";
import { ImportDialog } from "@/components/import/import-dialog";
import { StudioErrorBoundary } from "@/components/workspace/studio-error-boundary";
import { WorkspaceView } from "@/components/workspace/workspace-view";
import { luxeEase } from "@/components/motion";
import { useAppStore } from "@/stores/use-app-store";
import { usePrivacyStore } from "@/stores/use-privacy-store";

const viewMotion = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -6 },
  transition: { duration: 0.32, ease: luxeEase },
};

function AtelierApp() {
  const view = useAppStore((s) => s.view);
  const setOffline = usePrivacyStore((s) => s.setOffline);

  // Phase 12 — the honest offline note: nothing breaks (everything is
  // local), only the optional advisor rests until the line returns.
  useEffect(() => {
    const update = (): void => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, [setOffline]);

  return (
    <div className="overflow-hidden">
      <AnimatePresence mode="wait">
        {view === "home" ? (
          <motion.div key="home" {...viewMotion}>
            <HomeView />
          </motion.div>
        ) : (
          <motion.div key="workspace" {...viewMotion}>
            <WorkspaceView />
          </motion.div>
        )}
      </AnimatePresence>

      {/* The import experience, available from anywhere */}
      <ImportDialog />
    </div>
  );
}

export default function Page() {
  return (
    <StudioErrorBoundary>
      <ThemeProvider
        attribute="class"
        defaultTheme="light"
        enableSystem
        disableTransitionOnChange
      >
        <AtelierApp />
      </ThemeProvider>
    </StudioErrorBoundary>
  );
}
