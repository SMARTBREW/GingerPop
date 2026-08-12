"use client";

import { useState } from "react";
import { FieldHint } from "@/components/admin/FieldHint";
import { ColorPresetPicker } from "@/components/admin/ColorPresetPicker";
import { IconPicker } from "@/components/admin/IconPicker";
import { OptionalDetails } from "@/components/admin/FormSection";
import { StepWizard } from "@/components/admin/StepWizard";
import { SubjectWizardChrome, WizardStepFooter } from "@/components/admin/SubjectWizardChrome";

interface SubjectMeta {
  emoji: string;
  color: string;
  accent: string;
  slug: string;
}

interface SubjectSetupStepProps {
  title: string;
  description: string;
  meta: SubjectMeta;
  chapterCount?: number;
  onTitleChange: (v: string) => void;
  onDescriptionChange: (v: string) => void;
  onMetaChange: (meta: SubjectMeta) => void;
  onNext: () => void | Promise<void>;
  saving?: boolean;
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const inputClass =
  "w-full rounded-xl border-2 border-[#fed7aa] bg-white px-4 py-3 text-base font-semibold text-[var(--kid-text)] outline-none focus:border-[#ea580c] dark:border-[var(--border)] dark:bg-[var(--surface)]";

const TITLE_EXAMPLE = "History";
const DESCRIPTION_EXAMPLE = "Ancient, Medieval, Modern, World";

export function SubjectSetupStep({
  title,
  description,
  meta,
  chapterCount = 0,
  onTitleChange,
  onDescriptionChange,
  onMetaChange,
  onNext,
  saving,
}: SubjectSetupStepProps) {
  const [step, setStep] = useState(0);
  const plainDescription = description.replace(/<[^>]*>/g, "");

  const handleTitleChange = (nextTitle: string) => {
    onTitleChange(nextTitle);
    onMetaChange({ ...meta, slug: slugify(nextTitle) || meta.slug });
  };

  return (
    <SubjectWizardChrome
      title="Name your subject"
      subtitle="Just a few quick questions — we handle colors and layout for you."
      footer={
        <WizardStepFooter
          saving={saving}
          onNext={onNext}
          nextLabel="Next →"
          nextDisabled={!title.trim()}
        />
      }
    >
      <StepWizard
        activeIndex={step}
        onIndexChange={setStep}
        lastStepHint="Use the Next button below to continue"
        steps={[
          {
            title: "What is this subject called?",
            help: "Example: Maths, History, English",
            content: (
              <FieldHint
                example={TITLE_EXAMPLE}
                onUseExample={!title.trim() ? () => handleTitleChange(TITLE_EXAMPLE) : undefined}
              >
                <input
                  type="text"
                  value={title}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  placeholder={TITLE_EXAMPLE}
                  className={inputClass}
                  autoFocus
                />
              </FieldHint>
            ),
          },
          {
            title: "What will students learn?",
            help: "One short line — shown under the subject name",
            content: (
              <FieldHint
                example={DESCRIPTION_EXAMPLE}
                onUseExample={
                  !plainDescription.trim() ? () => onDescriptionChange(DESCRIPTION_EXAMPLE) : undefined
                }
              >
                <textarea
                  value={plainDescription}
                  onChange={(e) => onDescriptionChange(e.target.value)}
                  placeholder={DESCRIPTION_EXAMPLE}
                  rows={3}
                  className={`${inputClass} resize-y`}
                />
              </FieldHint>
            ),
          },
          {
            title: "Pick an icon",
            help: "Tap the emoji students will see on the home screen",
            content: (
              <IconPicker
                value={meta.emoji || "📚"}
                onChange={(emoji) => onMetaChange({ ...meta, emoji })}
              />
            ),
          },
        ]}
      />

      <div className="mx-auto mt-4 max-w-2xl space-y-4">
        <OptionalDetails summary="Change card color (optional)">
          <ColorPresetPicker
            color={meta.color || "#fff7ed"}
            accent={meta.accent || "#ea580c"}
            onChange={(color, accent) => onMetaChange({ ...meta, color, accent })}
          />
        </OptionalDetails>

        {chapterCount > 0 && (
          <p className="text-center text-sm font-semibold text-[var(--kid-muted)]">
            You already have {chapterCount} {chapterCount === 1 ? "chapter" : "chapters"} in this subject.
          </p>
        )}
      </div>
    </SubjectWizardChrome>
  );
}
