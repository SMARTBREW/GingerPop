"use client";

import { ReactNode } from "react";

interface FormSectionProps {
  step?: number;
  title: string;
  help?: string;
  optional?: boolean;
  children: ReactNode;
  className?: string;
}

export function FormSection({
  step,
  title,
  help,
  optional,
  children,
  className = "",
}: FormSectionProps) {
  return (
    <section className={`kid-card p-4 sm:p-5 ${className}`}>
      <div className="mb-3 flex items-start gap-3">
        {step != null && (
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#ffedd5] text-sm font-extrabold text-[#c2410c] dark:bg-[var(--primary-muted)] dark:text-[var(--primary)]"
            aria-hidden
          >
            {step}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-bold text-[var(--kid-text)] dark:text-[var(--text)] sm:text-lg">
            {title}
            {optional && (
              <span className="ml-2 text-xs font-semibold text-[var(--kid-muted)]">(optional)</span>
            )}
          </h3>
          {help && (
            <p className="mt-1 text-sm font-semibold leading-relaxed text-[var(--kid-muted)] dark:text-[var(--text-secondary)]">
              {help}
            </p>
          )}
        </div>
      </div>
      {children}
    </section>
  );
}

export function OptionalDetails({
  summary,
  children,
}: {
  summary: string;
  children: ReactNode;
}) {
  return (
    <details className="kid-card group p-4 sm:p-5">
      <summary className="cursor-pointer list-none text-sm font-bold text-[var(--kid-purple)] marker:content-none dark:text-[var(--primary)] [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-2">
          <span className="text-[var(--kid-muted)] transition group-open:rotate-90">▸</span>
          {summary}
        </span>
      </summary>
      <div className="mt-4 space-y-4 border-t border-[var(--border)] pt-4">{children}</div>
    </details>
  );
}
