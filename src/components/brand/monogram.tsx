import { cn } from "@/lib/utils";

/**
 * The Atelier monogram — a champagne-gold diamond bearing a serif "A".
 * Fashion-house restraint: one shape, one letter, nothing else.
 */
export function Monogram({
  size = 28,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      role="img"
      aria-label="Atelier monogram"
      className={cn("text-foreground", className)}
    >
      <path
        d="M16 2.5L29.5 16L16 29.5L2.5 16Z"
        stroke="var(--gold)"
        strokeWidth="1.1"
        strokeLinejoin="miter"
      />
      <text
        x="16"
        y="21"
        textAnchor="middle"
        fontSize="12.5"
        fontWeight={600}
        fill="currentColor"
        style={{ fontFamily: "var(--font-display-stack)" }}
      >
        A
      </text>
    </svg>
  );
}

/**
 * The full lockup: monogram, wordmark and an optional station caption.
 */
export function BrandLockup({
  caption = "Data Studio",
  className,
  size = "md",
}: {
  caption?: string | null;
  className?: string;
  size?: "sm" | "md" | "lg";
}) {
  const monogramSize = size === "lg" ? 36 : size === "sm" ? 22 : 28;
  const wordmarkClass =
    size === "lg"
      ? "text-2xl"
      : size === "sm"
        ? "text-sm"
        : "text-lg";
  return (
    <span className={cn("inline-flex items-center gap-3", className)}>
      <Monogram size={monogramSize} />
      <span className="inline-flex flex-col gap-0.5">
        <span
          className={cn(
            "font-display font-semibold uppercase tracking-[0.22em] leading-none",
            wordmarkClass
          )}
        >
          Atelier
        </span>
        {caption ? (
          <span className="eyebrow !text-[9px] !tracking-[0.34em] leading-none opacity-80">
            {caption}
          </span>
        ) : null}
      </span>
    </span>
  );
}
