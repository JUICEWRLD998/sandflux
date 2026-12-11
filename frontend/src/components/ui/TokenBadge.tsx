import { cn } from "../../lib/cn";

type TokenBadgeProps = {
  ticker: string;
  size?: "sm" | "md" | "lg";
  className?: string;
};

const TOKEN_STYLES: Record<string, { bg: string; fg: string; ring: string }> = {
  sFLUX: {
    bg: "bg-[#1D4ED8]/12 dark:bg-[#3B82F6]/18",
    fg: "text-[#1D4ED8] dark:text-[#60A5FA]",
    ring: "ring-[#1D4ED8]/20 dark:ring-[#3B82F6]/30",
  },
  HBR: {
    bg: "bg-[#047857]/12 dark:bg-[#34D399]/16",
    fg: "text-[#047857] dark:text-[#34D399]",
    ring: "ring-[#047857]/20 dark:ring-[#34D399]/28",
  },
  ADA: {
    bg: "bg-[#0F172A]/8 dark:bg-white/10",
    fg: "text-[#0F172A] dark:text-[#F3F5F8]",
    ring: "ring-[#0F172A]/12 dark:ring-white/15",
  },
};

const SIZE_MAP = {
  sm: "h-6 w-6 text-[10px]",
  md: "h-8 w-8 text-[11px]",
  lg: "h-10 w-10 text-xs",
};

export function TokenBadge({ ticker, size = "md", className }: TokenBadgeProps) {
  const style = TOKEN_STYLES[ticker] ?? TOKEN_STYLES.ADA;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold tracking-tight ring-1 ring-inset",
        style.bg,
        style.fg,
        style.ring,
        SIZE_MAP[size],
        className,
      )}
      aria-hidden="true"
    >
      {ticker === "sFLUX" ? (
        <svg viewBox="0 0 20 20" className="h-[58%] w-[58%]" fill="currentColor">
          <path d="M4.5 4h11L11.2 10l4.3 6h-11l4.3-6L4.5 4z" />
        </svg>
      ) : ticker === "HBR" ? (
        <svg viewBox="0 0 20 20" className="h-[58%] w-[58%]" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
          <path d="M5 4.5v11M15 4.5v11M5 10h10" />
        </svg>
      ) : (
        <svg viewBox="0 0 20 20" className="h-[58%] w-[58%]" fill="currentColor">
          <circle cx="10" cy="10" r="2.2" />
          <circle cx="10" cy="4.4" r="1.2" />
          <circle cx="10" cy="15.6" r="1.2" />
          <circle cx="5.2" cy="7.2" r="1.2" />
          <circle cx="14.8" cy="12.8" r="1.2" />
          <circle cx="14.8" cy="7.2" r="1.2" />
          <circle cx="5.2" cy="12.8" r="1.2" />
        </svg>
      )}
    </span>
  );
}
