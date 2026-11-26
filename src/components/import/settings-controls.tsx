"use client";

import { Sparkles } from "lucide-react";

import type { ImportDiagnostics } from "@/engines/data/types";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

/** Delimiter choices, presented the way a typographer names them. */
const DELIMITERS: { value: string; label: string }[] = [
  { value: ",", label: "Comma  ," },
  { value: ";", label: "Semicolon  ;" },
  { value: "\t", label: "Tab  ⇥" },
  { value: "|", label: "Pipe  |" },
];

const ENCODINGS = [
  { value: "utf-8", label: "UTF-8" },
  { value: "utf-16le", label: "UTF-16 LE" },
  { value: "utf-16be", label: "UTF-16 BE" },
  { value: "windows-1252", label: "Windows-1252" },
];

/** Fraction rendered as "high" / "fair" / "low" — confidence, softly said. */
function confidenceWord(c: number): string {
  if (c >= 0.85) return "high";
  if (c >= 0.6) return "fair";
  return "low";
}

function FieldShell({
  eyebrow,
  detected,
  children,
}: {
  eyebrow: string;
  detected?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <p className="eyebrow !text-[8.5px] !tracking-[0.2em]">{eyebrow}</p>
      <div className="mt-1.5">{children}</div>
      {detected ? (
        <p className="mt-1 truncate text-[9.5px] text-muted-foreground/80">{detected}</p>
      ) : null}
    </div>
  );
}

/**
 * The reading of the file — encoding, delimiter, header row, worksheet —
 * each detected automatically and quietly overridable. Overrides re-read
 * the file through the same deterministic pipeline.
 */
export function SettingsControls({
  diagnostics,
  overrides,
  onOverride,
  className,
}: {
  diagnostics: ImportDiagnostics;
  overrides: {
    encoding?: string;
    delimiter?: string;
    hasHeader?: boolean;
    sheetName?: string;
  };
  onOverride: (patch: {
    encoding?: string;
    delimiter?: string;
    hasHeader?: boolean;
    sheetName?: string;
  }) => void;
  className?: string;
}) {
  const isCsv = diagnostics.delimiter !== null;
  const hasSheets = diagnostics.sheetNames.length > 1;
  const effectiveHeader = overrides.hasHeader ?? diagnostics.hasHeader;

  return (
    <div
      aria-label="How this file is being read"
      className={cn(
        "grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg border border-border bg-card/70 p-3.5 sm:grid-cols-4",
        className
      )}
    >
      {/* Encoding */}
      <FieldShell
        eyebrow={isCsv ? "Encoding" : "Format"}
        detected={
          isCsv
            ? `${diagnostics.encodingNote}${overrides.encoding ? " · overridden" : ""}`
            : "Excel workbook — read structurally"
        }
      >
        {isCsv ? (
          <Select
            value={overrides.encoding ?? diagnostics.encoding}
            onValueChange={(v) => onOverride({ encoding: v })}
          >
            <SelectTrigger
              aria-label="Text encoding"
              className="h-8 w-full text-[12px]"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ENCODINGS.map((e) => (
                <SelectItem key={e.value} value={e.value} className="text-[12px]">
                  {e.label}
                  {e.value === diagnostics.encoding && !overrides.encoding ? " · detected" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <p className="text-[12px] font-medium text-foreground/80">XLSX</p>
        )}
      </FieldShell>

      {/* Delimiter (CSV only) */}
      {isCsv ? (
        <FieldShell
          eyebrow="Delimiter"
          detected={
            overrides.delimiter
              ? "chosen by you"
              : `detected · ${confidenceWord(diagnostics.delimiterConfidence)} confidence`
          }
        >
          <Select
            value={overrides.delimiter ?? diagnostics.delimiter ?? ","}
            onValueChange={(v) => onOverride({ delimiter: v })}
          >
            <SelectTrigger
              aria-label="Field delimiter"
              className="h-8 w-full text-[12px]"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DELIMITERS.map((d) => (
                <SelectItem key={d.value} value={d.value} className="text-[12px]">
                  {d.label}
                  {d.value === diagnostics.delimiter && !overrides.delimiter
                    ? " · detected"
                    : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FieldShell>
      ) : (
        <FieldShell eyebrow="Delimiter" detected="implicit in the workbook">
          <p className="text-[12px] font-medium text-foreground/80">—</p>
        </FieldShell>
      )}

      {/* Header row */}
      <FieldShell
        eyebrow="Header row"
        detected={
          overrides.hasHeader !== undefined
            ? "chosen by you"
            : `detected · ${confidenceWord(diagnostics.headerConfidence)} confidence`
        }
      >
        <div className="flex h-8 items-center">
          <Switch
            aria-label="First row is a header"
            checked={effectiveHeader}
            onCheckedChange={(v) => onOverride({ hasHeader: v })}
          />
          <span className="ml-2 text-[12px] text-muted-foreground">
            {effectiveHeader ? "First row names the columns" : "Column 1, Column 2…"}
          </span>
        </div>
      </FieldShell>

      {/* Worksheet (XLSX with alternatives) */}
      {hasSheets ? (
        <FieldShell eyebrow="Worksheet" detected={`${diagnostics.sheetNames.length} sheets found`}>
          <Select
            value={overrides.sheetName ?? diagnostics.sheetName ?? ""}
            onValueChange={(v) => onOverride({ sheetName: v })}
          >
            <SelectTrigger aria-label="Worksheet" className="h-8 w-full text-[12px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {diagnostics.sheetNames.map((s) => (
                <SelectItem key={s} value={s} className="text-[12px]">
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FieldShell>
      ) : (
        <FieldShell eyebrow="Assurance" detected="no settings were harmed">
          <p className="flex h-8 items-center gap-1.5 text-[11.5px] text-muted-foreground">
            <Sparkles className="size-3 text-gold/70" aria-hidden />
            Read locally, in full
          </p>
        </FieldShell>
      )}
    </div>
  );
}
