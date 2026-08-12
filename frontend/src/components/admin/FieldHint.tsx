import { ReactNode } from "react";
import { countWords } from "@/lib/content-limits";

interface FieldHintProps {
  label?: string;
  hint?: string;
  example?: string;
  children: ReactNode;
  className?: string;
  value?: string;
  wordLimit?: number;
  /** Only pass this when the field is empty — shows a "Use this example" quick-fill button. */
  onUseExample?: () => void;
}

export function FieldHint({
  label,
  hint,
  example,
  children,
  className = "",
  value,
  wordLimit,
  onUseExample,
}: FieldHintProps) {
  const showCount = value !== undefined && wordLimit !== undefined;
  const words = showCount ? countWords(value) : null;
  const over = showCount && words! > wordLimit!;

  return (
    <label className={`block ${className}`}>
      {label ? (
        <span className="block text-xs font-bold text-[var(--kid-text)] sm:text-sm dark:text-[var(--text)]">
          {label}
        </span>
      ) : null}
      {hint && (
        <span className="mt-0.5 block text-[0.65rem] font-semibold leading-relaxed text-[var(--kid-muted)] sm:text-xs dark:text-[var(--text-secondary)]">
          {hint}
        </span>
      )}
      {example && (
        <span className="mt-0.5 flex flex-wrap items-center gap-2 text-[0.65rem] font-semibold italic text-[var(--kid-purple)] sm:text-xs dark:text-[var(--primary)]">
          <span>Example: {example}</span>
          {onUseExample && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                onUseExample();
              }}
              className="not-italic rounded-full border border-[var(--kid-purple)]/50 px-2 py-0.5 text-[0.6rem] font-bold text-[var(--kid-purple)] hover:bg-[#faf5ff] dark:border-[var(--primary)]/50 dark:text-[var(--primary)] dark:hover:bg-[var(--surface)]"
            >
              ✨ Use this
            </button>
          )}
        </span>
      )}
      {over && words !== null && (
        <span className="mt-1 block text-xs font-bold text-red-600">
          Too long — shorten to {wordLimit} words or fewer (now {words})
        </span>
      )}
      <div className={label || hint || example || over ? "mt-1 sm:mt-1.5" : ""}>{children}</div>
    </label>
  );
}
