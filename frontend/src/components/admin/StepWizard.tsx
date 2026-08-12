"use client";

import { ReactNode } from "react";
import { Button } from "@/components/ui/Button";

export interface WizardStepDef {
  title: string;
  help?: string;
  optional?: boolean;
  content: ReactNode;
}

interface StepWizardProps {
  steps: WizardStepDef[];
  activeIndex: number;
  onIndexChange: (index: number) => void;
  /** Label shown instead of the internal Continue button on the last step (usually handled by an outer footer). */
  lastStepHint?: string;
}

export function StepWizard({ steps, activeIndex, onIndexChange, lastStepHint }: StepWizardProps) {
  const total = steps.length;
  const index = Math.min(Math.max(activeIndex, 0), Math.max(total - 1, 0));
  const step = steps[index];
  const isLast = index === total - 1;

  if (!step) return null;

  return (
    <div className="mx-auto max-w-2xl space-y-3">
      <div className="flex items-center justify-center gap-1.5" aria-hidden>
        {steps.map((_, i) => (
          <span
            key={i}
            className={`h-2 rounded-full transition-all ${
              i === index
                ? "w-6 bg-[#ea580c]"
                : i < index
                  ? "w-2 bg-[#fdba74]"
                  : "w-2 bg-[#fed7aa] dark:bg-[var(--border)]"
            }`}
          />
        ))}
      </div>
      <p className="text-center text-xs font-bold uppercase tracking-wide text-[var(--kid-muted)]">
        Step {index + 1} of {total}
      </p>

      <div className="kid-card p-5 sm:p-6">
        <h3 className="text-lg font-bold text-[var(--kid-text)] dark:text-[var(--text)] sm:text-xl">
          {step.title}
          {step.optional && (
            <span className="ml-2 text-xs font-semibold text-[var(--kid-muted)]">(optional)</span>
          )}
        </h3>
        {step.help && (
          <p className="mt-1 text-sm font-semibold leading-relaxed text-[var(--kid-muted)] dark:text-[var(--text-secondary)]">
            {step.help}
          </p>
        )}
        <div className="mt-4">{step.content}</div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-4">
          <div>
            {index > 0 ? (
              <Button type="button" variant="secondary" size="sm" onClick={() => onIndexChange(index - 1)}>
                ← Back
              </Button>
            ) : (
              <span />
            )}
          </div>
          <div className="flex gap-2">
            {step.optional && !isLast && (
              <Button type="button" variant="secondary" size="sm" onClick={() => onIndexChange(index + 1)}>
                Skip this step →
              </Button>
            )}
            {!isLast && (
              <Button type="button" variant="primary" size="sm" onClick={() => onIndexChange(index + 1)}>
                Continue →
              </Button>
            )}
            {isLast && lastStepHint && (
              <span className="text-xs font-semibold text-[var(--kid-muted)]">{lastStepHint}</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
