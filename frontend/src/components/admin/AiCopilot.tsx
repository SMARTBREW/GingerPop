"use client";

import { ReactNode, useEffect, useState } from "react";

export function AiCopilotCard({
  title,
  hint,
  loading,
  error,
  lead = false,
  children,
}: {
  title: string;
  hint?: string;
  loading?: boolean;
  error?: string | null;
  /** Makes this the main action on the screen, not a side suggestion. */
  lead?: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      className={`space-y-3 rounded-2xl border-2 p-4 dark:border-[var(--border)] dark:bg-[var(--surface)] ${
        lead
          ? "border-[#7c3aed] bg-[#f5f3ff] shadow-sm sm:p-5"
          : "border-[#c4b5fd] bg-[#faf5ff]"
      }`}
    >
      <div>
        <p
          className={`font-extrabold text-[var(--kid-purple)] dark:text-[var(--primary)] ${
            lead ? "text-base sm:text-lg" : "text-sm"
          }`}
        >
          {title}
        </p>
        {hint && (
          <p className="mt-1 text-xs font-semibold leading-relaxed text-[var(--kid-muted)] dark:text-[var(--text-secondary)] sm:text-sm">
            {hint}
          </p>
        )}
      </div>
      {loading && (
        <p className="text-sm font-bold text-[var(--kid-purple)] dark:text-[var(--primary)]">✨ Thinking…</p>
      )}
      {error && <p className="text-xs font-bold text-red-600">{error}</p>}
      {children}
    </div>
  );
}

export function AiUseButton({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="rounded-full border border-[var(--kid-purple)]/50 bg-white px-3 py-1.5 text-left text-xs font-bold text-[var(--kid-purple)] hover:bg-[#f3e8ff] disabled:opacity-50 dark:border-[var(--primary)]/50 dark:bg-[var(--surface-raised)] dark:text-[var(--primary)]"
    >
      ✨ {label}
    </button>
  );
}

export function useDebouncedValue(value: string, ms = 700) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}
