"use client";

import { ReactNode } from "react";
import { Button } from "@/components/ui/Button";

interface Breadcrumb {
  label: string;
  onClick?: () => void;
}

interface SubjectWizardChromeProps {
  pill?: string;
  title: string;
  subtitle: string;
  breadcrumbs?: Breadcrumb[];
  children: ReactNode;
  footer?: ReactNode;
}

export function SubjectWizardChrome({
  pill = "📖 Choose your adventure — editor",
  title,
  subtitle,
  breadcrumbs,
  children,
  footer,
}: SubjectWizardChromeProps) {
  return (
    <div className="subject-wizard-panel relative overflow-hidden rounded-3xl border-2 shadow-sm">
      <div className="pointer-events-none absolute -left-10 top-8 h-24 w-24 rounded-full bg-[#fef9c3]/80 dark:bg-[var(--primary-muted)] dark:opacity-20" aria-hidden />
      <div className="pointer-events-none absolute -right-6 top-4 h-20 w-20 rounded-full bg-[#ede9fe]/70 dark:bg-[var(--accent-muted)] dark:opacity-20" aria-hidden />

      <div className="relative z-10 px-4 py-6 sm:px-6 sm:py-8">
        <p className="kid-pill mb-3 border-2 border-[#fcd34d] dark:border-[var(--border)] bg-[#fef9c3] dark:bg-[var(--surface-raised)] text-[#92400e] dark:text-[var(--warning)]">{pill}</p>
        <h1 className="game-font text-3xl font-bold text-[var(--kid-text)] dark:text-[var(--text)] sm:text-4xl">{title}</h1>
        <p className="mt-2 max-w-xl text-base font-semibold text-[var(--kid-muted)] dark:text-[var(--text-secondary)]">{subtitle}</p>

        {breadcrumbs && breadcrumbs.length > 0 && (
          <nav className="mb-6 mt-4 flex flex-wrap items-center gap-2 text-sm font-bold text-[var(--kid-muted)] dark:text-[var(--text-secondary)]">
            {breadcrumbs.map((crumb, i) => (
              <span key={`${crumb.label}-${i}`} className="inline-flex items-center gap-2">
                {i > 0 && <span aria-hidden>›</span>}
                {crumb.onClick ? (
                  <button
                    type="button"
                    onClick={crumb.onClick}
                    className="rounded-lg px-1.5 py-0.5 text-[var(--kid-purple)] dark:text-[var(--primary)] hover:bg-[#faf5ff] dark:hover:bg-[var(--surface)]"
                  >
                    {crumb.label}
                  </button>
                ) : (
                  <span className="text-[var(--kid-text)] dark:text-[var(--text)]">{crumb.label}</span>
                )}
              </span>
            ))}
          </nav>
        )}

        {children}

        {footer && (
          <div className="subject-wizard-footer relative z-10">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

interface WizardStepFooterProps {
  onBack?: () => void;
  backLabel?: string;
  saving?: boolean;
  onNext?: () => void | Promise<void>;
  nextLabel?: string;
  nextDisabled?: boolean;
  extra?: ReactNode;
}

export function WizardStepFooter({
  onBack,
  backLabel = "← Back",
  saving,
  onNext,
  nextLabel = "Save & continue →",
  nextDisabled,
  extra,
}: WizardStepFooterProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap gap-2">
        {onBack && (
          <Button
            type="button"
            onClick={onBack}
            disabled={saving}
            variant="secondary"
            size="sm"
          >
            {backLabel}
          </Button>
        )}
        {extra}
      </div>
      <div className="flex flex-wrap gap-2">
        {onNext && (
          <Button
            type="button"
            onClick={() => void onNext()}
            disabled={nextDisabled || saving}
            variant="primary"
            size="sm"
          >
            {saving ? "Saving…" : nextLabel}
          </Button>
        )}
      </div>
    </div>
  );
}
