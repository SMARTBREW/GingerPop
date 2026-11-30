"use client";

import { useEffect, useRef, useState } from "react";
import { FieldHint } from "@/components/admin/FieldHint";
import { ColorPresetPicker } from "@/components/admin/ColorPresetPicker";
import { IconPicker } from "@/components/admin/IconPicker";
import { OptionalDetails } from "@/components/admin/FormSection";
import { SubjectWizardChrome, WizardStepFooter } from "@/components/admin/SubjectWizardChrome";
import { AiCopilotCard, AiUseButton, useDebouncedValue } from "@/components/admin/AiCopilot";
import { Button } from "@/components/ui/Button";
import { AiGenerateError, suggestSubjectPack, type SubjectPack } from "@/lib/ai-generate";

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
  /** Pre-filled from dashboard AI create — show chapter preview without re-fetching. */
  initialPack?: SubjectPack | null;
  onTitleChange: (v: string) => void;
  onDescriptionChange: (v: string) => void;
  onMetaChange: (meta: SubjectMeta) => void;
  onNext: () => void | Promise<void>;
  onOutlineReady?: (pack: SubjectPack) => void;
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
  "w-full rounded-xl border-2 border-[#c4b5fd] bg-white px-4 py-3 text-base font-semibold text-[var(--kid-text)] outline-none focus:border-[#7c3aed] dark:border-[var(--border)] dark:bg-[var(--surface)]";

const STARTER_SUBJECTS = ["Maths", "History", "Science", "English", "Geography"];

export function SubjectSetupStep({
  title,
  description,
  meta,
  chapterCount = 0,
  initialPack,
  onTitleChange,
  onDescriptionChange,
  onMetaChange,
  onNext,
  onOutlineReady,
  saving,
}: SubjectSetupStepProps) {
  const [pack, setPack] = useState<SubjectPack | null>(initialPack ?? null);
  const [packLoading, setPackLoading] = useState(false);
  const [packError, setPackError] = useState<string | null>(null);
  const onOutlineReadyRef = useRef(onOutlineReady);
  onOutlineReadyRef.current = onOutlineReady;
  const appliedForTitleRef = useRef("");
  const seededFromDashboardRef = useRef(!!initialPack);
  const plainDescription = description.replace(/<[^>]*>/g, "");
  const debouncedTitle = useDebouncedValue(title.trim(), 700);

  useEffect(() => {
    if (!initialPack) return;
    setPack(initialPack);
    onOutlineReadyRef.current?.(initialPack);
    seededFromDashboardRef.current = true;
  }, [initialPack]);

  const handleTitleChange = (nextTitle: string) => {
    onTitleChange(nextTitle);
    onMetaChange({ ...meta, slug: slugify(nextTitle) || meta.slug });
  };

  const applyPack = (next: SubjectPack) => {
    if (next.description && !plainDescription.trim()) {
      onDescriptionChange(next.description);
    }
    onMetaChange({
      ...meta,
      slug: slugify(title) || meta.slug,
      emoji: !meta.emoji || meta.emoji === "📚" ? next.emoji || meta.emoji : meta.emoji,
      color: !meta.color || meta.color === "#fff7ed" ? next.color || meta.color : meta.color,
      accent: !meta.accent || meta.accent === "#ea580c" ? next.accent || meta.accent : meta.accent,
    });
  };

  useEffect(() => {
    if (debouncedTitle.length < 2) {
      setPackError(null);
      setPackLoading(false);
      if (!initialPack) setPack(null);
      return;
    }
    if (seededFromDashboardRef.current) {
      seededFromDashboardRef.current = false;
      appliedForTitleRef.current = debouncedTitle;
      return;
    }
    let cancelled = false;
    setPackLoading(true);
    setPackError(null);
    suggestSubjectPack(debouncedTitle)
      .then((next) => {
        if (cancelled) return;
        setPack(next);
        onOutlineReadyRef.current?.(next);
        if (appliedForTitleRef.current !== debouncedTitle) {
          appliedForTitleRef.current = debouncedTitle;
          applyPack(next);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setPack(null);
        setPackError(err instanceof AiGenerateError ? err.message : "Couldn't suggest the rest. Try again.");
      })
      .finally(() => {
        if (!cancelled) setPackLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // applyPack reads current title/meta; we only auto-apply once per suggested title.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedTitle]);

  return (
    <SubjectWizardChrome
      pill="AI builder"
      title="Let AI set up this subject"
      subtitle="Type the subject name. AI fills the description, icon, color, and chapter list — then you can tweak anything."
      footer={
        <WizardStepFooter
          saving={saving}
          onNext={onNext}
          nextLabel={pack ? "Use this setup →" : "Next →"}
          nextDisabled={!title.trim()}
        />
      }
    >
      <div className="mx-auto max-w-2xl space-y-4">
        <AiCopilotCard
          lead
          title="✨ Start with AI"
          hint="Pick a subject below, or type your own. AI writes the rest of this step."
          loading={packLoading}
          error={packError}
        >
          <input
            type="text"
            value={title}
            onChange={(e) => handleTitleChange(e.target.value)}
            placeholder="Maths, History, English…"
            className={inputClass}
            autoFocus
          />
          <div className="flex flex-wrap gap-2">
            {STARTER_SUBJECTS.map((name) => (
              <AiUseButton
                key={name}
                label={name}
                onClick={() => handleTitleChange(name)}
              />
            ))}
          </div>
          {pack && (
            <div className="space-y-2 rounded-xl border border-[#ddd6fe] bg-white/80 p-3">
              <p className="text-sm font-bold text-[var(--kid-text)]">
                {pack.emoji} {title || debouncedTitle}
              </p>
              {pack.description && (
                <p className="text-sm font-semibold text-[var(--kid-muted)]">{pack.description}</p>
              )}
              {pack.chapters.length > 0 && (
                <p className="text-xs font-semibold text-[var(--kid-muted)]">
                  Ready chapters: {pack.chapters.map((ch) => `${ch.emoji} ${ch.title}`).join(" · ")}
                </p>
              )}
              <Button type="button" variant="primary" size="sm" onClick={() => void onNext()}>
                Use this setup →
              </Button>
            </div>
          )}
        </AiCopilotCard>

        <OptionalDetails summary="Edit the details yourself">
          <FieldHint label="Subject name" value={title}>
            <input
              type="text"
              value={title}
              onChange={(e) => handleTitleChange(e.target.value)}
              className={inputClass}
            />
          </FieldHint>
          <FieldHint label="What will students learn?" value={plainDescription}>
            <textarea
              value={plainDescription}
              onChange={(e) => onDescriptionChange(e.target.value)}
              rows={3}
              className={`${inputClass} resize-y`}
            />
          </FieldHint>
          <IconPicker
            value={meta.emoji || pack?.emoji || "📚"}
            onChange={(emoji) => onMetaChange({ ...meta, emoji })}
          />
          <ColorPresetPicker
            color={meta.color || pack?.color || "#fff7ed"}
            accent={meta.accent || pack?.accent || "#ea580c"}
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
