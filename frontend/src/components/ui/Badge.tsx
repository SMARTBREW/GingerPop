import { cn } from "@/lib/cn";

type BadgeVariant = "default" | "success" | "warning" | "primary" | "neutral";

const styles: Record<BadgeVariant, string> = {
  default: "bg-[var(--surface-raised)] text-[var(--text-secondary)]",
  primary:
    "bg-[var(--primary-muted)] text-[var(--primary)] ring-1 ring-inset ring-[var(--primary)]/20",
  success:
    "bg-[var(--success-muted)] text-[var(--success)] ring-1 ring-inset ring-[var(--success)]/20",
  warning:
    "bg-[var(--warning-muted)] text-[var(--warning)] ring-1 ring-inset ring-[var(--warning)]/20",
  neutral:
    "bg-[var(--surface-raised)] text-[var(--text-muted)] ring-1 ring-inset ring-[var(--border)]",
};

export function Badge({
  children,
  variant = "default",
  className,
}: {
  children: React.ReactNode;
  variant?: BadgeVariant;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md px-2.5 py-1 text-sm font-medium",
        styles[variant],
        className,
      )}
    >
      {children}
    </span>
  );
}
