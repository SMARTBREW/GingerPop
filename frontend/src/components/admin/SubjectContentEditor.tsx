"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CourseQuizQuestion,
  EMPTY_LESSON,
  EMPTY_LESSON_PAGE,
  EMPTY_QUIZ_QUESTION,
  Lesson,
  LessonPage,
} from "@/types/course";
import { MediaUploader } from "@/components/media/MediaUploader";
import { FieldHint } from "@/components/admin/FieldHint";
import { OptionalDetails } from "@/components/admin/FormSection";
import { StepWizard } from "@/components/admin/StepWizard";
import { SubjectWizardChrome, WizardStepFooter } from "@/components/admin/SubjectWizardChrome";
import { Button } from "@/components/ui/Button";
import { getLessonQuestions, isQuizOnlyCourse, lessonHasAssessment } from "@/lib/course-rules";
import { CONTENT_WORD_LIMITS, isOverWordLimit, stripHtml, wordCountLabel } from "@/lib/content-limits";
import "@/styles/mascot-quiz.css";

const L = CONTENT_WORD_LIMITS;

const fieldInputClass =
  "w-full rounded-xl border-2 border-[#fed7aa] bg-white px-4 py-3 text-base font-semibold text-[var(--kid-text)] outline-none focus:border-[#ea580c] dark:border-[var(--border)] dark:bg-[var(--surface)]";

function lessonVisualMediaType(page: {
  imageUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
}) {
  if (page.videoUrl) return "video";
  if (page.imageUrl) return "image";
  if (page.audioUrl) return "audio";
  return "text";
}

function quizVisualMediaType(q: {
  imageUrl?: string;
  mediaUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
}) {
  if (q.videoUrl) return "video";
  if (q.imageUrl || q.mediaUrl) return "image";
  if (q.audioUrl) return "audio";
  return "text";
}

type LessonRow = Lesson & { id: string };
type QuestionRow = CourseQuizQuestion & { id: string };
type View = "topics" | "lessons" | "play" | "quiz";

const OPTION_LABELS = ["A", "B", "C", "D"] as const;

interface SubjectMeta {
  emoji: string;
  color: string;
  accent: string;
  slug: string;
}

type QuestionsUpdater = QuestionRow[] | ((prev: QuestionRow[]) => QuestionRow[]);

interface SubjectContentEditorProps {
  subjectTitle: string;
  subjectDescription: string;
  meta: SubjectMeta;
  onMetaChange: (meta: SubjectMeta) => void;
  lessons: LessonRow[];
  quizQuestions: QuestionRow[];
  onLessonsChange: (lessons: LessonRow[]) => void;
  onQuestionsChange: (questions: QuestionsUpdater) => void;
  onSave?: () => Promise<boolean> | boolean;
  saving?: boolean;
  onBackToSubject?: () => void;
}

async function runAfterSave(onSave: (() => Promise<boolean> | boolean) | undefined, action: () => void) {
  if (onSave) {
    const ok = await onSave();
    if (!ok) return;
  }
  action();
}

/**
 * Collision-proof id/slug generator for new client-side rows. Date.now() alone can
 * return the same millisecond for two rapid clicks (e.g. double-clicking "Duplicate"),
 * which previously could make two lessons share an id and silently overwrite each
 * other on save. A per-session counter plus a random suffix guarantees uniqueness.
 */
let localIdCounter = 0;
function uid(prefix: string) {
  localIdCounter += 1;
  return `${prefix}-${Date.now()}-${localIdCounter}-${Math.random().toString(36).slice(2, 8)}`;
}

type ParsedBulkQuestion = {
  question: string;
  options: [string, string, string, string];
  correctIndex: number;
};

/**
 * Lets a teacher paste questions they already wrote elsewhere (WhatsApp, Word, a
 * notebook photo transcribed by hand) instead of retyping them one at a time into the
 * wizard. Forgiving on format: accepts "A)", "A.", "A -", a trailing "*" or "✓" on the
 * correct option, or a separate "Answer: B" / "Correct: B" line. Blank line = new question.
 */
function parseBulkQuestions(text: string): ParsedBulkQuestion[] {
  const blocks = text
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);

  const results: ParsedBulkQuestion[] = [];

  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    let question = "";
    const options: string[] = [];
    let correctLetter: string | null = null;

    for (const line of lines) {
      const answerMatch = line.match(/^(answer|correct)\s*[:\-]?\s*([a-dA-D])\b/i);
      if (answerMatch) {
        correctLetter = answerMatch[2].toUpperCase();
        continue;
      }
      const optionMatch = line.match(/^([a-dA-D])\s*[).:\-]\s*(.+)$/);
      if (optionMatch) {
        let optionText = optionMatch[2].trim();
        if (/[*✓]\s*$/.test(optionText)) {
          correctLetter = optionMatch[1].toUpperCase();
          optionText = optionText.replace(/[*✓]\s*$/, "").trim();
        }
        options.push(optionText);
        continue;
      }
      if (!question) {
        question = line.replace(/^q\s*[:.\-]?\s*/i, "").trim();
      }
    }

    if (!question || options.length < 2) continue;

    while (options.length < 4) options.push("");
    const finalOptions = options.slice(0, 4) as [string, string, string, string];
    const correctIndex = correctLetter ? Math.max(0, "ABCD".indexOf(correctLetter)) : 0;

    results.push({ question, options: finalOptions, correctIndex });
  }

  return results;
}

const BULK_IMPORT_EXAMPLE = `What is the capital of France?
A) Paris *
B) Rome
C) Berlin
D) Madrid

What is 5 + 7?
A) 10
B) 11
C) 12
Answer: C`;

function BulkQuestionImport({ onAdd }: { onAdd: (parsed: ParsedBulkQuestion[]) => void }) {
  const [text, setText] = useState("");
  const parsed = useMemo(() => parseBulkQuestions(text), [text]);

  return (
    <OptionalDetails summary="📋 Already have questions written down? Paste them all at once">
      <p className="text-xs font-semibold leading-relaxed text-[var(--kid-muted)] sm:text-sm">
        Paste them in this format — one question per block, answers as A) B) C) D). Mark the
        correct answer with a <span className="font-bold">*</span>, or add a line like{" "}
        <span className="font-bold">Answer: B</span>. Leave a blank line between questions.
      </p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={BULK_IMPORT_EXAMPLE}
        rows={8}
        className={`${fieldInputClass} font-mono text-xs leading-relaxed sm:text-sm`}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-bold text-[var(--kid-muted)]">
          {text.trim()
            ? `Found ${parsed.length} question${parsed.length === 1 ? "" : "s"}`
            : "Paste your questions above to see how many we found"}
        </p>
        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={parsed.length === 0}
          onClick={() => {
            onAdd(parsed);
            setText("");
          }}
        >
          ➕ Add {parsed.length || ""} question{parsed.length === 1 ? "" : "s"}
        </Button>
      </div>
    </OptionalDetails>
  );
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** For display only — never use while editing (trim eats spaces between words). */
function plainPreview(html: string) {
  return stripHtml(html).replace(/\s+/g, " ").trim();
}

function pagePreviewText(lesson: LessonRow) {
  const page = lesson.pages?.[0];
  return page?.content ?? lesson.content ?? "";
}

function topicKey(lesson: LessonRow) {
  const title = lesson.topicTitle ?? "";
  return title.trim() ? title : "Numbers";
}

function Editable({
  value,
  onChange,
  className = "",
  placeholder,
  multiline,
  rows = 3,
  style,
}: {
  value: string;
  onChange: (v: string) => void;
  className?: string;
  placeholder?: string;
  multiline?: boolean;
  rows?: number;
  style?: React.CSSProperties;
}) {
  const shared = "theme-input theme-input--sm focus:ring-2 focus:ring-[var(--primary-muted)]";
  if (multiline) {
    return (
      <textarea
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          const el = e.target;
          el.style.height = "auto";
          el.style.height = `${Math.max(el.scrollHeight, 160)}px`;
        }}
        onInput={(e) => {
          const el = e.currentTarget;
          el.style.height = "auto";
          el.style.height = `${Math.max(el.scrollHeight, 160)}px`;
        }}
        placeholder={placeholder}
        rows={rows}
        className={`${shared} resize-y ${className}`}
        style={{ minHeight: 160, ...style }}
      />
    );
  }
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className={`${shared} ${className}`}
      style={style}
    />
  );
}

function QuizCardEditor({
  q,
  idx,
  total,
  onChange,
  onRemove,
  onDuplicate,
}: {
  q: QuestionRow;
  idx: number;
  total: number;
  onChange: (updated: QuestionRow) => void;
  onRemove: () => void;
  onDuplicate?: () => void;
}) {
  const emojis = q.optionEmojis ?? ["🐊", "🐊", "🐊", "😐"];
  const [step, setStep] = useState(0);
  const questionText = stripHtml(q.question);
  const QUESTION_EXAMPLE = "Which is one of the earliest civilizations?";
  const HINT_EXAMPLE = "Think about rivers in South Asia";

  return (
    <div className="admin-quiz-editor space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="kid-pill border border-[#fde68a] bg-[#fef9c3] text-[#92400e]">
          Question {idx + 1} of {total}
        </span>
        <div className="flex items-center gap-3">
          {onDuplicate && (
            <button
              type="button"
              onClick={onDuplicate}
              className="text-sm font-extrabold text-[var(--kid-purple)] dark:text-[var(--primary)]"
              title="Make a copy of this question, then edit the text"
            >
              📋 Duplicate
            </button>
          )}
          <button type="button" onClick={onRemove} className="text-sm font-extrabold text-red-600">
            🗑️ Delete question
          </button>
        </div>
      </div>

      <StepWizard
        activeIndex={step}
        onIndexChange={setStep}
        lastStepHint="Scroll down to add media (optional)"
        steps={[
          {
            title: "Write your question",
            help: "Ask it the way you would in class",
            content: (
              <FieldHint
                example={QUESTION_EXAMPLE}
                value={questionText}
                wordLimit={L.question}
                onUseExample={!questionText.trim() ? () => onChange({ ...q, question: QUESTION_EXAMPLE }) : undefined}
              >
                <Editable
                  value={questionText}
                  onChange={(question) => onChange({ ...q, question })}
                  placeholder={QUESTION_EXAMPLE}
                  className={`${fieldInputClass} game-font text-lg font-bold sm:text-xl`}
                />
              </FieldHint>
            ),
          },
          {
            title: "Add four answers",
            help: "Tap the button on the correct answer",
            content: (
              <div className="space-y-3">
                {OPTION_LABELS.map((label, oIdx) => {
                  const isEmpty = !stripHtml(q.options[oIdx] ?? "").trim();
                  return (
                    <div
                      key={label}
                      className={`flex flex-wrap items-center gap-2 rounded-2xl border-2 px-3 py-3 sm:gap-3 sm:px-4 ${
                        q.correctIndex === oIdx
                          ? "border-[#86efac] bg-[#f0fdf4]"
                          : isEmpty
                            ? "border-dashed border-gray-200 bg-gray-50/80"
                            : "border-gray-200 bg-white"
                      }`}
                    >
                      <span className="w-6 text-center text-xs font-extrabold text-[var(--kid-muted)]">{label}</span>
                      <input
                        value={emojis[oIdx] ?? ""}
                        onChange={(e) => {
                          const next = [...(q.optionEmojis ?? ["🐊", "🐊", "🐊", "😐"])] as [string, string, string, string];
                          next[oIdx] = e.target.value;
                          onChange({ ...q, optionEmojis: next });
                        }}
                        className="w-11 rounded-lg border border-gray-200 bg-white px-1 py-1 text-center text-xl"
                        aria-label={`Icon for answer ${label}`}
                      />
                      <input
                        value={stripHtml(q.options[oIdx] ?? "")}
                        onChange={(e) => {
                          const options = [...q.options] as [string, string, string, string];
                          options[oIdx] = e.target.value;
                          onChange({ ...q, options });
                        }}
                        placeholder={oIdx === 3 ? "Optional 4th answer" : `Answer ${label}`}
                        className={`min-w-0 flex-1 bg-transparent text-base font-bold text-[var(--kid-text)] outline-none ${
                          isOverWordLimit(q.options[oIdx] ?? "", L.option) ? "text-red-600" : ""
                        }`}
                      />
                      <Button
                        type="button"
                        variant={q.correctIndex === oIdx ? "primary" : "secondary"}
                        size="sm"
                        onClick={() => onChange({ ...q, correctIndex: oIdx })}
                      >
                        {q.correctIndex === oIdx ? "✓ Correct" : "Mark correct"}
                      </Button>
                    </div>
                  );
                })}
              </div>
            ),
          },
          {
            title: "Add a clue",
            help: "Shown when students tap Hint — skip if you don't need one",
            optional: true,
            content: (
              <FieldHint
                example={HINT_EXAMPLE}
                value={q.hint ?? ""}
                wordLimit={L.hint}
                onUseExample={!(q.hint ?? "").trim() ? () => onChange({ ...q, hint: HINT_EXAMPLE }) : undefined}
              >
                <Editable
                  value={q.hint ?? ""}
                  onChange={(hint) => onChange({ ...q, hint })}
                  placeholder={HINT_EXAMPLE}
                  className={`${fieldInputClass} text-sm`}
                />
              </FieldHint>
            ),
          },
        ]}
      />

      <div className="mx-auto max-w-2xl">
      <OptionalDetails summary="Add a picture, video, or voice (optional)">
        <div className="grid gap-3 sm:grid-cols-2">
          <MediaUploader
            key={`${q.id}-image`}
            type="image"
            value={q.imageUrl || q.mediaUrl || ""}
            onChange={(url) =>
              onChange({
                ...q,
                imageUrl: url,
                mediaUrl: url,
                videoUrl: url ? "" : q.videoUrl,
                type: quizVisualMediaType({ ...q, imageUrl: url, mediaUrl: url, videoUrl: url ? "" : q.videoUrl }),
              })
            }
            label="Upload a picture"
          />
          <MediaUploader
            key={`${q.id}-video`}
            type="video"
            value={q.videoUrl ?? ""}
            onChange={(videoUrl) =>
              onChange({
                ...q,
                videoUrl,
                imageUrl: videoUrl ? "" : q.imageUrl,
                mediaUrl: videoUrl ? "" : q.mediaUrl,
                type: quizVisualMediaType({ ...q, videoUrl, imageUrl: videoUrl ? "" : q.imageUrl, mediaUrl: videoUrl ? "" : q.mediaUrl }),
              })
            }
            label="Record or upload a video"
          />
        </div>
        <MediaUploader
          key={`${q.id}-audio`}
          type="audio"
          value={q.audioUrl ?? ""}
          onChange={(url) => onChange({ ...q, audioUrl: url, type: quizVisualMediaType({ ...q, audioUrl: url }) })}
          onTranscript={(audioText) => onChange({ ...q, audioText })}
          label="Record the question out loud (optional)"
        />
        <FieldHint label="Small line under the question" example="Choose one answer" value={q.subtitle ?? ""} wordLimit={L.subtitle}>
          <Editable
            value={q.subtitle ?? ""}
            onChange={(subtitle) => onChange({ ...q, subtitle })}
            placeholder="Choose one answer"
            className={`${fieldInputClass} text-sm`}
          />
        </FieldHint>
        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border-2 border-[#e9d5ff] bg-white px-4 py-3">
          <span>
            <span className="block text-sm font-bold text-[var(--kid-text)]">Time limit for this question</span>
            <span className="block text-xs font-semibold text-[var(--kid-muted)]">Off = students take as long as they need</span>
          </span>
          <input
            type="checkbox"
            checked={(q.timeLimit ?? 0) > 0}
            onChange={(e) => onChange({ ...q, timeLimit: e.target.checked ? 30 : 0 })}
            className="h-5 w-5 rounded border-gray-300 text-[var(--kid-purple)]"
          />
        </label>
        {(q.timeLimit ?? 0) > 0 && (
          <label className="block">
            <span className="text-xs font-bold text-[var(--kid-muted)]">Seconds allowed</span>
            <input
              type="number"
              min={5}
              max={600}
              value={q.timeLimit}
              onChange={(e) =>
                onChange({ ...q, timeLimit: Math.max(5, Math.min(600, Number(e.target.value) || 30)) })
              }
              className="mt-1 w-32 rounded-xl border-2 border-[#e9d5ff] bg-white px-3 py-2 font-bold outline-none focus:border-[#a78bfa]"
            />
          </label>
        )}
        <FieldHint label="Message when they get it right" example="Correct!" value={q.explanation ?? ""} wordLimit={L.explanation}>
          <Editable
            value={q.explanation ?? ""}
            onChange={(explanation) => onChange({ ...q, explanation })}
            placeholder="Correct!"
            className={`${fieldInputClass} text-sm`}
          />
        </FieldHint>
        <FieldHint label="Message when they get it wrong" example="Try again!" value={q.wrongExplanation ?? ""} wordLimit={L.wrongExplanation}>
          <Editable
            value={q.wrongExplanation ?? ""}
            onChange={(wrongExplanation) => onChange({ ...q, wrongExplanation })}
            placeholder="Try again!"
            className={`${fieldInputClass} text-sm`}
          />
        </FieldHint>
      </OptionalDetails>
      </div>
    </div>
  );
}

function PlayLayoutEditor({
  lesson,
  pageIndex,
  onLessonChange,
  onPageIndex,
  onOpenQuiz,
}: {
  lesson: LessonRow;
  pageIndex: number;
  onLessonChange: (lesson: LessonRow) => void;
  onPageIndex: (idx: number) => void;
  onOpenQuiz: () => void;
}) {
  const pages = lesson.pages?.length
    ? lesson.pages
    : [{ ...EMPTY_LESSON_PAGE, title: "Lesson page 1" }];
  const page = pages[Math.min(pageIndex, pages.length - 1)] ?? pages[0];
  const [step, setStep] = useState(0);
  const prevPageIndexRef = useRef(pageIndex);

  useEffect(() => {
    if (prevPageIndexRef.current !== pageIndex) {
      // Lesson intro (steps 0-1) is shared across pages — jump straight to this page's content.
      setStep(2);
      prevPageIndexRef.current = pageIndex;
    }
  }, [pageIndex]);

  const updatePage = (patch: Partial<LessonPage>, lessonPatch: Partial<LessonRow> = {}) => {
    const next = pages.map((p, i) => (i === pageIndex ? { ...p, ...patch } : p));
    onLessonChange({
      ...lesson,
      ...lessonPatch,
      // Media lives on each page — don't keep lesson-level audio/video
      videoUrl: "",
      audioUrl: "",
      pages: next,
      content: next.map((p) => `${p.title}\n${p.content ?? ""}`).join("\n\n"),
      imageUrl: next[0]?.imageUrl || "",
      mediaUrl: next[0]?.imageUrl || "",
    });
  };

  const MASCOT_EXAMPLE = "Hey! Let's learn what happened during civilization.";
  const HEADING_EXAMPLE = "What is civilization?";
  const CONTENT_EXAMPLE =
    "Civilization means people living together in organized communities, with rules, jobs, and shared culture.";
  const pageContentText = stripHtml(page.content ?? "");

  return (
    <div className="admin-play-editor space-y-4">
      <StepWizard
        activeIndex={step}
        onIndexChange={setStep}
        lastStepHint="Scroll down for more options"
        steps={[
          {
            title: "What is this lesson called?",
            help: "Example: Civilization of India",
            content: (
              <FieldHint value={lesson.title} wordLimit={L.lessonTitle}>
                <Editable
                  value={lesson.title}
                  onChange={(title) =>
                    onLessonChange({
                      ...lesson,
                      title,
                      slug: lesson.slug || slugify(title),
                      badgeText: lesson.badgeText || title.toUpperCase().slice(0, 20),
                    })
                  }
                  placeholder="Civilization of India"
                  className={`${fieldInputClass} game-font text-lg font-bold`}
                />
              </FieldHint>
            ),
          },
          {
            title: "Say hello to your students",
            help: "A friendly one or two sentences",
            content: (
              <FieldHint
                example={MASCOT_EXAMPLE}
                value={lesson.mascotSpeech ?? ""}
                wordLimit={L.mascotSpeech}
                onUseExample={
                  !(lesson.mascotSpeech ?? "").trim()
                    ? () => onLessonChange({ ...lesson, mascotSpeech: MASCOT_EXAMPLE })
                    : undefined
                }
              >
                <Editable
                  value={lesson.mascotSpeech ?? ""}
                  onChange={(mascotSpeech) => onLessonChange({ ...lesson, mascotSpeech })}
                  placeholder={MASCOT_EXAMPLE}
                  multiline
                  rows={3}
                  className={`${fieldInputClass} min-h-[96px] text-sm leading-relaxed`}
                />
              </FieldHint>
            ),
          },
          {
            title: "Main heading for this page",
            help: "The big title students read first",
            content: (
              <FieldHint
                example={HEADING_EXAMPLE}
                value={page.title}
                wordLimit={L.pageTitle}
                onUseExample={!page.title.trim() ? () => updatePage({ title: HEADING_EXAMPLE }) : undefined}
              >
                <Editable
                  value={page.title}
                  onChange={(title) => updatePage({ title })}
                  placeholder={HEADING_EXAMPLE}
                  className={`${fieldInputClass} game-font font-bold`}
                />
              </FieldHint>
            ),
          },
          {
            title: "Explain it simply",
            help: "Teach the idea in plain words — 2 or 3 sentences is enough",
            content: (
              <FieldHint
                example={CONTENT_EXAMPLE}
                value={pageContentText}
                wordLimit={L.pageContent}
                onUseExample={!pageContentText.trim() ? () => updatePage({ content: CONTENT_EXAMPLE }) : undefined}
              >
                <Editable
                  value={pageContentText}
                  onChange={(content) => updatePage({ content })}
                  placeholder={CONTENT_EXAMPLE}
                  multiline
                  rows={5}
                  className={`${fieldInputClass} min-h-[120px] leading-relaxed`}
                />
              </FieldHint>
            ),
          },
          {
            title: "Add a photo or video",
            help: "Pick one — photo OR video. Skip if you only want text.",
            optional: true,
            content: (
              <div className="grid gap-3 sm:grid-cols-2">
                <MediaUploader
                  type="image"
                  value={page.imageUrl ?? ""}
                  onChange={(imageUrl) => {
                    const patch = imageUrl ? { imageUrl, videoUrl: "" } : { imageUrl };
                    updatePage(patch, { type: lessonVisualMediaType({ ...page, ...patch }) });
                  }}
                  label="Upload a photo"
                />
                <MediaUploader
                  type="video"
                  value={page.videoUrl ?? ""}
                  onChange={(videoUrl) => {
                    const patch = videoUrl ? { videoUrl, imageUrl: "" } : { videoUrl };
                    updatePage(patch, { type: lessonVisualMediaType({ ...page, ...patch }) });
                  }}
                  label="Record or upload a video"
                />
              </div>
            ),
          },
          {
            title: "Add your voice",
            help: "Students can listen instead of only reading — skip if not needed",
            optional: true,
            content: (
              <>
                <MediaUploader
                  type="audio"
                  value={page.audioUrl ?? ""}
                  onChange={(audioUrl) => updatePage({ audioUrl })}
                  label="Record or upload audio"
                  onTranscript={(text) => updatePage({ audioText: `${page.audioText ?? ""} ${text}`.trim() })}
                />
                <FieldHint label="Or type what you would say out loud" value={page.audioText ?? ""} wordLimit={L.audioText}>
                  <Editable
                    value={page.audioText ?? ""}
                    onChange={(audioText) => updatePage({ audioText })}
                    placeholder="Read your explanation here if you are not recording audio"
                    multiline
                    rows={3}
                    className={`${fieldInputClass} mt-2 text-sm`}
                  />
                </FieldHint>
              </>
            ),
          },
        ]}
      />

      <div className="mx-auto max-w-2xl">
      <OptionalDetails summary="More options (short label, extra pages)">
        <FieldHint label="Short label shown on the lesson" example="CIVILIZATION" value={lesson.badgeText ?? ""} wordLimit={L.badgeText}>
          <Editable
            value={lesson.badgeText ?? ""}
            onChange={(badgeText) => onLessonChange({ ...lesson, badgeText })}
            placeholder="CIVILIZATION"
            className={fieldInputClass}
          />
        </FieldHint>
        {pages.length > 1 && (
          <p className="text-sm font-semibold text-[var(--kid-muted)]">
            Page {pageIndex + 1} of {pages.length}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={pageIndex <= 0} onClick={() => onPageIndex(pageIndex - 1)} variant="secondary" size="sm">
            ← Previous page
          </Button>
          {pageIndex < pages.length - 1 ? (
            <Button type="button" onClick={() => onPageIndex(pageIndex + 1)} variant="primary" size="sm">
              Next page →
            </Button>
          ) : (
            <Button
              type="button"
              onClick={() => {
                onLessonChange({
                  ...lesson,
                  pages: [...pages, { ...EMPTY_LESSON_PAGE, title: `Page ${pages.length + 1}` }],
                });
                onPageIndex(pages.length);
              }}
              variant="secondary"
              size="sm"
            >
              + Add another page
            </Button>
          )}
          {pages.length > 1 && (
            <button
              type="button"
              onClick={() => {
                const next = pages.filter((_, i) => i !== pageIndex);
                onLessonChange({ ...lesson, pages: next });
                onPageIndex(Math.min(pageIndex, next.length - 1));
              }}
              className="min-h-[44px] rounded-full border-2 border-red-200 bg-red-50 px-4 py-2 text-sm font-extrabold text-red-700"
            >
              Remove this page
            </button>
          )}
        </div>
      </OptionalDetails>
      </div>
    </div>
  );
}

export function StandaloneQuizEditor({
  lessons,
  quizQuestions,
  onLessonsChange,
  onQuestionsChange,
  onSave,
  saving,
  onBack,
  onNext,
}: {
  lessons: LessonRow[];
  quizQuestions: QuestionRow[];
  onLessonsChange: (lessons: LessonRow[]) => void;
  onQuestionsChange: (questions: QuestionsUpdater) => void;
  onSave: () => Promise<boolean> | boolean;
  saving?: boolean;
  onBack: () => void;
  onNext: () => void | Promise<void>;
}) {
  const standaloneQuestions = quizQuestions.filter((q) => !q.lessonId);
  const [questionIndex, setQuestionIndex] = useState(0);

  const addQuestion = () => {
    const next: QuestionRow = {
      ...EMPTY_QUIZ_QUESTION,
      id: uid("new-q"),
      order: standaloneQuestions.length,
      options: ["", "", "", ""],
      optionEmojis: ["🐊", "🐊", "🐊", "😐"],
      timeLimit: 0,
    };
    onQuestionsChange([...quizQuestions, next]);
    setQuestionIndex(standaloneQuestions.length);
  };

  return (
    <SubjectWizardChrome
      title="🎯 Standalone quiz"
      subtitle="An alternative to chapters and lessons. Learners open the quiz directly."
      breadcrumbs={[{ label: "Subject", onClick: onBack }, { label: "Standalone quiz" }]}
      footer={
        <WizardStepFooter
          onBack={onBack}
          backLabel="← Chapters & lessons"
          saving={saving}
          onNext={onNext}
          nextLabel="Next →"
          nextDisabled={lessons.length > 0 || standaloneQuestions.length === 0}
        />
      }
    >
      {lessons.length > 0 ? (
        <div className="kid-card border-amber-200 bg-amber-50">
          <h2 className="game-font text-base font-bold text-amber-900 sm:text-lg md:text-xl">Choose one course format</h2>
          <p className="mt-2 text-xs font-semibold text-amber-800 sm:text-sm">
            This subject already has chapters and lessons. A standalone quiz has no lessons, so it
            cannot be combined with that format.
          </p>
          <button
            type="button"
            onClick={() => {
              const ok = window.confirm(
                "Remove every chapter, lesson, and lesson-linked quiz question and switch to a standalone quiz?",
              );
              if (!ok) return;
              onLessonsChange([]);
              onQuestionsChange(quizQuestions.filter((q) => !q.lessonId));
            }}
            className="mt-3 min-h-[44px] rounded-full border-2 border-red-200 bg-white px-3 py-2 text-xs font-extrabold text-red-700 hover:bg-red-50 sm:mt-4 sm:px-4 sm:text-sm"
          >
            Remove lessons and use standalone quiz
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-semibold text-[var(--kid-muted)]">
              {standaloneQuestions.length} standalone question
              {standaloneQuestions.length === 1 ? "" : "s"}
            </p>
            <Button type="button" onClick={addQuestion} variant="primary" size="sm">
              ➕ Add quiz question
            </Button>
          </div>

          <BulkQuestionImport
            onAdd={(parsed) => {
              const startIndex = standaloneQuestions.length;
              const newRows: QuestionRow[] = parsed.map((p, i) => ({
                ...EMPTY_QUIZ_QUESTION,
                id: uid("new-q"),
                question: p.question,
                options: p.options,
                correctIndex: p.correctIndex,
                optionEmojis: ["🐊", "🐊", "🐊", "😐"],
                order: startIndex + i,
              }));
              onQuestionsChange((prev) => [...prev, ...newRows]);
              setQuestionIndex(startIndex);
            }}
          />

          {standaloneQuestions.length === 0 ? (
            <div className="kid-card py-6 text-center sm:py-8">
              <p className="text-4xl sm:text-5xl">🎯</p>
              <h2 className="game-font mt-3 text-lg font-bold sm:text-xl md:text-2xl">No standalone questions yet</h2>
              <p className="mt-2 text-xs font-semibold text-[var(--kid-muted)] sm:text-sm">
                Add a question to create a quiz learners can play without opening a lesson.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {standaloneQuestions.map((question, index) => (
                  <button
                    key={question.id}
                    type="button"
                    onClick={() => setQuestionIndex(index)}
                    className={`kid-pill border-2 ${
                      questionIndex === index
                        ? "border-[#ea580c] bg-[#ffedd5] text-[#c2410c]"
                        : "border-gray-200 bg-white text-[var(--kid-muted)]"
                    }`}
                  >
                    Q{index + 1}
                  </button>
                ))}
              </div>
              <QuizCardEditor
                key={standaloneQuestions[Math.min(questionIndex, standaloneQuestions.length - 1)]?.id}
                q={standaloneQuestions[Math.min(questionIndex, standaloneQuestions.length - 1)]}
                idx={Math.min(questionIndex, standaloneQuestions.length - 1)}
                total={standaloneQuestions.length}
                onChange={(updated) =>
                  onQuestionsChange((prev) =>
                    prev.map((question) => (question.id === updated.id ? updated : question)),
                  )
                }
                onRemove={() => {
                  const current =
                    standaloneQuestions[Math.min(questionIndex, standaloneQuestions.length - 1)];
                  onQuestionsChange((prev) => prev.filter((question) => question.id !== current.id));
                  setQuestionIndex((index) => Math.max(0, index - 1));
                }}
                onDuplicate={() => {
                  const current =
                    standaloneQuestions[Math.min(questionIndex, standaloneQuestions.length - 1)];
                  const clone: QuestionRow = { ...current, id: uid("new-q") };
                  onQuestionsChange((prev) => {
                    const pos = prev.findIndex((question) => question.id === current.id);
                    const next = [...prev];
                    next.splice(pos + 1, 0, clone);
                    return next;
                  });
                  setQuestionIndex((index) => index + 1);
                }}
              />
            </>
          )}
        </div>
      )}
    </SubjectWizardChrome>
  );
}

export function SubjectContentEditor({
  subjectTitle,
  subjectDescription,
  meta,
  onMetaChange,
  lessons,
  quizQuestions,
  onLessonsChange,
  onQuestionsChange,
  onSave,
  saving,
  onBackToSubject,
}: SubjectContentEditorProps) {
  const [view, setView] = useState<View>("topics");
  const [activeTopic, setActiveTopic] = useState<string | null>(null);
  const [activeLessonId, setActiveLessonId] = useState<string | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [quizIndex, setQuizIndex] = useState(0);

  const topics = useMemo(() => {
    const map = new Map<
      string,
      { title: string; emoji: string; description: string; lessons: LessonRow[] }
    >();
    for (const lesson of lessons) {
      const title = topicKey(lesson);
      if (!map.has(title)) {
        map.set(title, {
          title,
          emoji: lesson.topicEmoji || "🐊",
          description: lesson.topicDescription || "",
          lessons: [],
        });
      }
      map.get(title)!.lessons.push(lesson);
    }
    return Array.from(map.values());
  }, [lessons]);

  // First visit: show an editable Chapter 1 card instead of only "Add chapter".
  useEffect(() => {
    if (topics.length > 0 || lessons.length > 0) return;
    if (isQuizOnlyCourse(lessons, quizQuestions)) return;

    const name = "Chapter 1";
    onLessonsChange([
      {
        ...EMPTY_LESSON,
        id: uid("new"),
        topicTitle: name,
        topicEmoji: "📖",
        topicDescription: "",
        title: "New lesson",
        slug: uid("lesson"),
        order: 0,
      },
    ]);
  }, [topics.length, lessons, quizQuestions, onLessonsChange]);

  // A brand-new lesson's temp id gets replaced by the server's real id on first save.
  // Track its slug (stable across that round trip) so we don't lose the "active" lesson.
  const lastActiveLessonSlugRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activeLessonId) return;
    const stillPresent = lessons.find((l) => l.id === activeLessonId);
    if (stillPresent) {
      lastActiveLessonSlugRef.current = stillPresent.slug || null;
      return;
    }
    const bySlug = lastActiveLessonSlugRef.current
      ? lessons.find((l) => l.slug && l.slug === lastActiveLessonSlugRef.current)
      : undefined;
    if (bySlug) setActiveLessonId(bySlug.id);
  }, [lessons, activeLessonId]);

  const activeLesson = lessons.find((l) => l.id === activeLessonId) ?? null;
  const lessonQuestions = activeLesson
    ? getLessonQuestions(quizQuestions, activeLesson.id)
    : [];

  const addTopic = () => {
    const name = `Chapter ${topics.length + 1}`;
    const id = uid("new");
    onLessonsChange([
      ...lessons,
      {
        ...EMPTY_LESSON,
        id,
        topicTitle: name,
        topicEmoji: "📖",
        topicDescription: "",
        title: "New lesson",
        slug: uid("lesson"),
        order: lessons.length,
      },
    ]);
  };

  const addLesson = (topicTitle: string, topicEmoji: string) => {
    const id = uid("new");
    const topicDescription =
      lessons.find((lesson) => topicKey(lesson) === topicTitle)?.topicDescription || "";
    onLessonsChange([
      ...lessons,
      {
        ...EMPTY_LESSON,
        id,
        topicTitle,
        topicEmoji,
        topicDescription,
        title: "New lesson",
        slug: uid("lesson"),
        badgeText: "1. NEW LESSON",
        mascotSpeech: "Hey there! Let's start this lesson.",
        order: lessons.length,
      },
    ]);
    setActiveLessonId(id);
    setPageIndex(0);
    setView("play");
  };

  const openLesson = (lesson: LessonRow) => {
    setActiveLessonId(lesson.id);
    setPageIndex(0);
    setQuizIndex(0);
    setView("play");
  };

  const duplicateTopic = (topicTitle: string) => {
    const topicLessons = lessons.filter((l) => topicKey(l) === topicTitle);
    if (topicLessons.length === 0) return;

    const existingTitles = new Set(topics.map((t) => t.title));
    let newTopicTitle = `${topicTitle} (copy)`;
    let suffix = 2;
    while (existingTitles.has(newTopicTitle)) {
      newTopicTitle = `${topicTitle} (copy ${suffix})`;
      suffix += 1;
    }

    const idMap = new Map<string, string>();
    const clonedLessons: LessonRow[] = topicLessons.map((l) => {
      const newId = uid("new");
      idMap.set(l.id, newId);
      return { ...l, id: newId, topicTitle: newTopicTitle, slug: uid("lesson") };
    });
    const clonedQuestions = quizQuestions
      .filter((q) => q.lessonId && idMap.has(q.lessonId))
      .map((q) => ({ ...q, id: uid("new-q"), lessonId: idMap.get(q.lessonId as string) as string }));

    onLessonsChange([...lessons, ...clonedLessons]);
    if (clonedQuestions.length > 0) {
      onQuestionsChange((prev) => [...prev, ...clonedQuestions]);
    }
  };

  const deleteTopic = (topicTitle: string) => {
    const topicLessons = lessons.filter((l) => topicKey(l) === topicTitle);
    const ok = window.confirm(
      `Delete chapter “${topicTitle}”?\n\nThis removes ${topicLessons.length} lesson(s) and their quizzes.`,
    );
    if (!ok) return;

    const lessonIds = new Set(topicLessons.map((l) => l.id));
    onLessonsChange(lessons.filter((l) => !lessonIds.has(l.id)));
    onQuestionsChange(quizQuestions.filter((q) => !q.lessonId || !lessonIds.has(q.lessonId)));
    if (activeTopic === topicTitle) {
      setActiveTopic(null);
      setView("topics");
    }
  };

  const deleteLesson = (lesson: LessonRow) => {
    const ok = window.confirm(
      `Delete lesson “${lesson.title || "Untitled lesson"}”?\n\nThis removes the lesson and its quiz questions.`,
    );
    if (!ok) return;

    onLessonsChange(lessons.filter((l) => l.id !== lesson.id));
    onQuestionsChange(quizQuestions.filter((q) => q.lessonId !== lesson.id));
    if (activeLessonId === lesson.id) {
      setActiveLessonId(null);
      setView("lessons");
    }
  };

  const duplicateLesson = (lesson: LessonRow) => {
    const id = uid("new");
    const clonedQuestions = getLessonQuestions(quizQuestions, lesson.id).map((q) => ({
      ...q,
      id: uid("new-q"),
      lessonId: id,
    }));
    onLessonsChange([
      ...lessons,
      {
        ...lesson,
        id,
        title: lesson.title ? `${lesson.title} (copy)` : "New lesson",
        slug: uid("lesson"),
        order: lessons.length,
      },
    ]);
    if (clonedQuestions.length > 0) {
      onQuestionsChange((prev) => [...prev, ...clonedQuestions]);
    }
  };

  /* ─────────── CHAPTERS ─────────── */
  if (view === "topics") {
    return (
      <SubjectWizardChrome
        title={`${meta.emoji || "📚"} ${subjectTitle || "Subject"} chapters`}
        subtitle="Add chapters to organize your lessons — like folders in a book."
        breadcrumbs={[
          { label: "Subjects", onClick: onBackToSubject },
          { label: subjectTitle || "Subject" },
        ]}
        footer={
          <WizardStepFooter
            onBack={onBackToSubject}
            backLabel="← Subject setup"
            saving={saving}
            onNext={() =>
              void runAfterSave(onSave, () => {
                if (topics.length === 0) return;
                setActiveTopic(topics[0].title);
                setView("lessons");
              })
            }
            nextLabel="Next →"
            nextDisabled={topics.length === 0}
          />
        }
      >
        <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
          {topics.map((t) => (
            <div
              key={t.lessons[0]?.id ?? t.title}
              className="kid-card relative text-left transition-transform hover:-translate-y-1"
            >
              <div className="absolute right-2 top-2 z-10 flex gap-1.5 sm:right-3 sm:top-3">
                <button
                  type="button"
                  title="Make a copy of this chapter, its lessons, and quizzes"
                  className="min-h-[36px] rounded-full border border-[#e9d5ff] bg-[#faf5ff] px-2.5 py-1 text-xs font-extrabold text-[var(--kid-purple)] hover:bg-[#f3e8ff] sm:min-h-[40px] sm:px-3 sm:py-1.5 sm:text-sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    duplicateTopic(t.title);
                  }}
                >
                  📋 Duplicate
                </button>
                <button
                  type="button"
                  className="min-h-[36px] rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-extrabold text-red-700 hover:bg-red-100 sm:min-h-[40px] sm:px-3 sm:py-1.5 sm:text-sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteTopic(t.title);
                  }}
                >
                  🗑️ Delete
                </button>
              </div>
              <div className="flex flex-col gap-2 pt-9 sm:flex-row sm:items-start sm:gap-3 sm:pt-10">
                <input
                  value={t.emoji}
                  onChange={(e) => {
                    const emoji = e.target.value;
                    onLessonsChange(
                      lessons.map((l) =>
                        topicKey(l) === t.title ? { ...l, topicEmoji: emoji } : l,
                      ),
                    );
                  }}
                  className="h-12 w-12 flex-shrink-0 rounded-lg border border-transparent bg-transparent text-center text-3xl outline-none focus:border-[#fed7aa] focus:bg-white sm:h-14 sm:w-14 sm:text-4xl"
                  aria-label="Chapter emoji"
                />
                <div className="min-w-0 flex-1 space-y-2 sm:space-y-2.5">
                  <label className="block">
                    <span className="text-xs font-bold text-[var(--kid-muted)] sm:text-sm">Chapter name</span>
                    {isOverWordLimit(t.title, L.topicTitle) && (
                      <span className="mt-0.5 block text-xs font-bold text-red-600">
                        {wordCountLabel(t.title, L.topicTitle)} — shorten the name
                      </span>
                    )}
                    <input
                      value={t.title}
                      onChange={(e) => {
                        const nextName = e.target.value;
                        onLessonsChange(
                          lessons.map((l) =>
                            topicKey(l) === t.title ? { ...l, topicTitle: nextName } : l,
                          ),
                        );
                        if (activeTopic === t.title) setActiveTopic(nextName);
                      }}
                      className="game-font mt-1 w-full rounded-lg border border-[#e9d5ff] bg-white px-2.5 py-1.5 text-base font-bold text-[var(--kid-text)] outline-none focus:border-[#a78bfa] sm:px-3 sm:py-2 sm:text-lg md:text-xl"
                      placeholder="Example: Numbers"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-bold text-[var(--kid-muted)] sm:text-sm">
                      What&apos;s in this chapter?
                    </span>
                    {isOverWordLimit(t.description, L.topicDescription) && (
                      <span className="mt-0.5 block text-xs font-bold text-red-600">
                        {wordCountLabel(t.description, L.topicDescription)} — shorten the description
                      </span>
                    )}
                    <textarea
                      value={t.description}
                      onChange={(e) => {
                        const topicDescription = e.target.value;
                        onLessonsChange(
                          lessons.map((l) =>
                            topicKey(l) === t.title ? { ...l, topicDescription } : l,
                          ),
                        );
                      }}
                      rows={2}
                      className="mt-1 w-full resize-y rounded-lg border border-[#e9d5ff] bg-white px-2.5 py-1.5 text-xs font-semibold text-[var(--kid-muted)] outline-none focus:border-[#a78bfa] sm:px-3 sm:py-2 sm:text-sm"
                      placeholder="Example: Compare, count and play with numbers"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTopic(t.title);
                      setView("lessons");
                    }}
                    className="min-h-[40px] rounded-full border-2 border-[#e9d5ff] bg-[#faf5ff] px-4 py-2 text-xs font-extrabold text-[var(--kid-purple)] sm:min-h-[44px] sm:text-sm"
                  >
                    Open chapter →
                  </button>
                </div>
              </div>
            </div>
          ))}

          <button
            type="button"
            onClick={addTopic}
            className="kid-card border-dashed text-left text-[var(--kid-muted)] transition-transform hover:-translate-y-1"
          >
            <span className="text-2xl sm:text-3xl">＋</span>
            <p className="game-font mt-2 text-base font-bold sm:mt-3 sm:text-lg md:text-xl">Add chapter</p>
            <p className="mt-1 text-xs font-semibold sm:text-sm">Like Numbers, Data Handling, Geometry</p>
          </button>
        </div>
      </SubjectWizardChrome>
    );
  }

  /* ─────────── LESSONS (like Numbers → Comparing Numbers) ─────────── */
  if (view === "lessons" && activeTopic) {
    const topicLessons = lessons.filter((l) => topicKey(l) === activeTopic);
    const topicEmoji = topicLessons[0]?.topicEmoji || "🐊";

    return (
      <SubjectWizardChrome
        title={`${topicEmoji} ${activeTopic}`}
        subtitle="Add lessons inside this chapter. Each lesson ends with a quiz."
        breadcrumbs={[
          { label: "Subjects", onClick: onBackToSubject },
          { label: subjectTitle || "Subject", onClick: () => setView("topics") },
          { label: activeTopic },
        ]}
        footer={
          <WizardStepFooter
            onBack={() => setView("topics")}
            backLabel="← Chapters"
            saving={saving}
            onNext={() =>
              void runAfterSave(onSave, () => {
                if (topicLessons.length === 0) return;
                openLesson(topicLessons[0]);
              })
            }
            nextLabel="Next →"
            nextDisabled={topicLessons.length === 0}
          />
        }
      >
        <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
          {topicLessons.map((lesson) => (
            <div
              key={lesson.id}
              className="kid-card relative text-left transition-transform hover:-translate-y-1"
            >
              <div className="absolute right-2 top-2 z-10 flex gap-1.5 sm:right-3 sm:top-3">
                <button
                  type="button"
                  title="Make a copy of this lesson, then edit it"
                  className="min-h-[36px] rounded-full border border-[#e9d5ff] bg-[#faf5ff] px-2.5 py-1 text-xs font-extrabold text-[var(--kid-purple)] hover:bg-[#f3e8ff] sm:min-h-[40px] sm:px-3 sm:py-1.5 sm:text-sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    duplicateLesson(lesson);
                  }}
                >
                  📋 Duplicate
                </button>
                <button
                  type="button"
                  className="min-h-[36px] rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-extrabold text-red-700 hover:bg-red-100 sm:min-h-[40px] sm:px-3 sm:py-1.5 sm:text-sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteLesson(lesson);
                  }}
                >
                  🗑️ Delete
                </button>
              </div>
              <button type="button" onClick={() => openLesson(lesson)} className="w-full text-left">
                <div className="flex flex-col gap-2 pr-2 sm:flex-row sm:items-start sm:gap-3 sm:pr-2 pt-9 sm:pt-10">
                  <span className="text-2xl sm:text-3xl" aria-hidden>
                    ⚖️
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="game-font text-base font-bold text-[var(--kid-text)] sm:text-lg md:text-xl">
                        {lesson.title || "Untitled lesson"}
                      </h2>
                      {lessonHasAssessment(quizQuestions, lesson.id) ? (
                        <span className="kid-pill border border-[#86efac] bg-[#f0fdf4] text-[10px] font-extrabold text-[#166534] sm:text-xs">
                          ✅ Ready
                        </span>
                      ) : (
                        <span className="kid-pill border border-[#fde68a] bg-[#fefce8] text-[10px] font-extrabold text-[#92400e] sm:text-xs">
                          ⚠️ Needs a quiz
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs font-semibold text-[var(--kid-muted)] sm:text-sm line-clamp-2">
                      {lesson.mascotSpeech?.trim() ||
                        stripHtml(pagePreviewText(lesson)).slice(0, 80) ||
                        "Tap to add lesson content"}
                    </p>
                    <p className="mt-2 text-xs font-extrabold text-[#ea580c] sm:mt-3 sm:text-sm">Open lesson →</p>
                  </div>
                </div>
              </button>
            </div>
          ))}

          <button
            type="button"
            onClick={() => addLesson(activeTopic, topicEmoji)}
            className="kid-card border-dashed text-left transition-transform hover:-translate-y-1"
          >
            <span className="text-2xl sm:text-3xl">＋</span>
            <p className="game-font mt-2 text-base font-bold text-[var(--kid-text)] sm:mt-3 sm:text-lg md:text-xl">Add lesson</p>
            <p className="mt-1 text-xs font-semibold text-[var(--kid-muted)] sm:text-sm">
              Opens a simple step-by-step form
            </p>
          </button>
        </div>
      </SubjectWizardChrome>
    );
  }

  /* ─────────── PLAY / QUIZ editors ─────────── */
  if (!activeLesson || (view !== "play" && view !== "quiz")) {
    return (
      <div className="kid-card py-6 text-center sm:py-8">
        <p className="text-sm font-semibold text-[var(--kid-muted)] sm:text-base">Pick a lesson to edit.</p>
        <Button type="button" variant="secondary" className="mt-4" onClick={() => setView("topics")}>
          ← Back to chapters
        </Button>
      </div>
    );
  }

  return (
    <SubjectWizardChrome
      title={view === "play" ? activeLesson.title || "Lesson" : "Quiz"}
      subtitle={
        view === "play"
          ? "Answer one question at a time — we build the student screen for you."
          : "Add at least one question so students can play after the lesson."
      }
      breadcrumbs={[
        { label: "Subjects", onClick: onBackToSubject },
        { label: subjectTitle || "Subject", onClick: () => setView("topics") },
        {
          label: topicKey(activeLesson),
          onClick: () => {
            setActiveTopic(topicKey(activeLesson));
            setView("lessons");
          },
        },
        { label: activeLesson.title || "Lesson" },
      ]}
      footer={
        <WizardStepFooter
          onBack={() => {
            if (view === "quiz") setView("play");
            else {
              setActiveTopic(topicKey(activeLesson));
              setView("lessons");
            }
          }}
          backLabel={view === "quiz" ? "← Back to lesson" : "← Back to lessons"}
          saving={saving}
          onNext={
            view === "play"
              ? () => void runAfterSave(onSave, () => setView("quiz"))
              : undefined
          }
          nextLabel={view === "play" ? "Next: Add quiz →" : undefined}
          extra={
            <button
              type="button"
              onClick={() => {
                if (window.confirm("Delete this lesson and its quiz questions?")) {
                  onLessonsChange(lessons.filter((l) => l.id !== activeLesson.id));
                  onQuestionsChange(quizQuestions.filter((q) => q.lessonId !== activeLesson.id));
                  setActiveLessonId(null);
                  setView("lessons");
                }
              }}
              className="text-sm font-extrabold text-red-600"
            >
              Delete lesson
            </button>
          }
        />
      }
    >
      {view === "play" && (
        <PlayLayoutEditor
          key={activeLesson.id}
          lesson={activeLesson}
          pageIndex={pageIndex}
          onPageIndex={setPageIndex}
          onOpenQuiz={() => setView("quiz")}
          onLessonChange={(updated) =>
            onLessonsChange(lessons.map((l) => (l.id === updated.id ? updated : l)))
          }
        />
      )}

      {view === "quiz" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-[var(--kid-muted)]">
              {lessonQuestions.length} question{lessonQuestions.length === 1 ? "" : "s"} for this lesson
            </p>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => {
                const next: QuestionRow = {
                  ...EMPTY_QUIZ_QUESTION,
                  id: uid("new-q"),
                  lessonId: activeLesson.id,
                  order: lessonQuestions.length,
                  options: ["", "", "", ""],
                  optionEmojis: ["🐊", "🐊", "🐊", "😐"],
                };
                onQuestionsChange([...quizQuestions, next]);
                setQuizIndex(lessonQuestions.length);
              }}
            >
              ➕ Add question
            </Button>
          </div>

          <BulkQuestionImport
            onAdd={(parsed) => {
              const startIndex = lessonQuestions.length;
              const newRows: QuestionRow[] = parsed.map((p, i) => ({
                ...EMPTY_QUIZ_QUESTION,
                id: uid("new-q"),
                lessonId: activeLesson.id,
                question: p.question,
                options: p.options,
                correctIndex: p.correctIndex,
                optionEmojis: ["🐊", "🐊", "🐊", "😐"],
                order: startIndex + i,
              }));
              onQuestionsChange((prev) => [...prev, ...newRows]);
              setQuizIndex(startIndex);
            }}
          />

          {lessonQuestions.length === 0 ? (
            <div className="kid-card py-6 text-center sm:py-8">
              <p className="text-4xl sm:text-5xl">🎯</p>
              <p className="game-font mt-3 text-lg font-bold sm:text-xl md:text-2xl">No quiz questions yet</p>
              <p className="mt-2 text-xs font-semibold text-[var(--kid-muted)] sm:text-sm">
                Tap “Add question” and fill in the question, four answers, and pick the correct one.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {lessonQuestions.map((q, i) => (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setQuizIndex(i)}
                    className={`kid-pill border-2 ${
                      quizIndex === i
                        ? "border-[#ea580c] bg-[#ffedd5] text-[#c2410c]"
                        : "border-gray-200 bg-white text-[var(--kid-muted)]"
                    }`}
                  >
                    Q{i + 1}
                  </button>
                ))}
              </div>
              <QuizCardEditor
                key={lessonQuestions[Math.min(quizIndex, lessonQuestions.length - 1)]?.id}
                q={lessonQuestions[Math.min(quizIndex, lessonQuestions.length - 1)]}
                idx={Math.min(quizIndex, lessonQuestions.length - 1)}
                total={lessonQuestions.length}
                onChange={(updated) =>
                  onQuestionsChange((prev) =>
                    prev.map((q) => (q.id === updated.id ? updated : q)),
                  )
                }
                onRemove={() => {
                  const id = lessonQuestions[Math.min(quizIndex, lessonQuestions.length - 1)].id;
                  onQuestionsChange((prev) => prev.filter((q) => q.id !== id));
                  setQuizIndex(0);
                }}
                onDuplicate={() => {
                  const current = lessonQuestions[Math.min(quizIndex, lessonQuestions.length - 1)];
                  const clone: QuestionRow = { ...current, id: uid("new-q") };
                  onQuestionsChange((prev) => {
                    const pos = prev.findIndex((q) => q.id === current.id);
                    const next = [...prev];
                    next.splice(pos + 1, 0, clone);
                    return next;
                  });
                  setQuizIndex((index) => index + 1);
                }}
              />
            </>
          )}
        </div>
      )}
    </SubjectWizardChrome>
  );
}
