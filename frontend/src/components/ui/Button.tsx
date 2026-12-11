import { type ButtonHTMLAttributes, forwardRef } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import { cn } from "../../lib/cn";

const buttonVariants = cva(
  [
    "pressable inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium select-none",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]",
    "disabled:opacity-45 disabled:pointer-events-none cursor-pointer",
  ].join(" "),
  {
    variants: {
      variant: {
        primary:
          "bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] shadow-[0_1px_2px_rgba(17,19,24,0.12)]",
        secondary:
          "bg-[var(--sand-surface)] text-[var(--ink-primary)] border border-[var(--hairline-strong)] hover:bg-[var(--sand-inset)] shadow-[0_1px_2px_rgba(17,19,24,0.03)]",
        subtle:
          "bg-[var(--sand-inset)] text-[var(--ink-primary)] hover:bg-[var(--sand-inset-hover)] border border-transparent",
        ghost:
          "bg-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--sand-inset)]",
        yield:
          "bg-[var(--yield)] text-white hover:opacity-92 shadow-[0_1px_2px_rgba(4,120,87,0.18)]",
        danger:
          "bg-[var(--danger-soft)] text-[var(--danger)] border border-[var(--danger-border)] hover:opacity-90",
      },
      size: {
        xs: "h-7 px-2.5 text-xs rounded-lg",
        sm: "h-8 px-3 text-[13px] rounded-lg",
        md: "h-9 px-3.5 text-[13px] rounded-[9px]",
        lg: "h-11 px-5 text-sm rounded-[10px]",
        icon: "h-9 w-9 rounded-[9px]",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, loading, disabled, children, ...props }, ref) => (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    >
      {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      {children}
    </button>
  ),
);

Button.displayName = "Button";
