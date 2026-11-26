import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";

export const metadata: Metadata = {
  title: "Atelier — Data, crafted locally",
  description:
    "A privacy-first atelier for dashboards. Import a spreadsheet, receive recommended visuals, and compose executive-grade dashboards — entirely on your device.",
  keywords: [
    "Atelier",
    "dashboards",
    "data studio",
    "business intelligence",
    "CSV",
    "Excel",
    "local-first",
  ],
  authors: [{ name: "Atelier" }],
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F6F4EE" },
    { media: "(prefers-color-scheme: dark)", color: "#101310" },
  ],
};

/**
 * Typography travels in the stylesheet (see globals.css): a display serif
 * in the Didone tradition for headlines, the platform's native sans for
 * everything else. No network fetches — the studio works anywhere.
 */
export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased bg-background text-foreground">
        {children}
        <Toaster position="bottom-right" />
      </body>
    </html>
  );
}
