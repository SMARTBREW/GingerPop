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
import { SubjectWizardChrome } from "@/components/admin/SubjectWizardChrome";
import { Button } from "@/components/ui/Button";
import { getLessonQuestions, isQuizOnlyCourse, lessonHasAssessment } from "@/lib/course-rules";
import { CONTENT_WORD_LIMITS, isOverWordLimit, stripHtml, wordCountLabel } from "@/lib/content-limits";
import {
  AiGenerateError,
  buildContentWithAi,
  completeQuestionWithAi,
  generateLessonWithAi,
  generateQuestionsWithAi,
  suggestChapterPack,
  suggestSubjectPack,
  type AiContext,
  type ChapterPack,
  type ContentBuildPlan,
  type GeneratedLesson,
  type GeneratedQuestion,
  type SubjectPack,
} from "@/lib/ai-generate";
import { AiCopilotCard, AiUseButton, useDebouncedValue } from "@/components/admin/AiCopilot";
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
  pendingOutline?: SubjectPack | null;
  onOutlineConsumed?: () => void;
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

/**
 * Lets a teacher type just a topic ("the water cycle") and get a full draft lesson
 * (title, greeting, page heading + explanation, plus quiz questions) written for them —
 * still editable afterwards, so it's a starting point, not a final answer.
 */
function AiLessonGeneratorPanel({
  onGenerate,
  defaultTopic,
  context,
}: {
  onGenerate: (draft: GeneratedLesson) => void;
  defaultTopic?: string;
  context?: { subject?: string; chapter?: string; existingLessons?: string[] };
}) {
  const [topic, setTopic] = useState(defaultTopic ?? "");
  const [count, setCount] = useState(4);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (defaultTopic) setTopic((current) => current || defaultTopic);
  }, [defaultTopic]);

  return (
    <AiCopilotCard
      lead
      title="✨ AI writes the next lesson"
      hint="Tap generate — it uses this chapter. You can type a more specific topic if you want."
      loading={loading}
      error={error}
    >
      <div className="flex flex-wrap items-end gap-2">
        <input
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder={defaultTopic || "Example: The water cycle"}
          disabled={loading}
          className={`${fieldInputClass} min-w-[180px] flex-1`}
        />
        <label className="flex flex-shrink-0 flex-col text-xs font-bold text-[var(--kid-muted)]">
          Questions
          <input
            type="number"
            min={1}
            max={10}
            value={count}
            disabled={loading}
            onChange={(e) => setCount(Math.max(1, Math.min(10, Number(e.target.value) || 4)))}
            className="mt-1 w-16 rounded-lg border border-[#e9d5ff] bg-white px-2 py-2 text-center font-bold outline-none focus:border-[#a78bfa]"
          />
        </label>
      </div>
      <Button
        type="button"
        variant="primary"
        size="sm"
        disabled={loading || !(topic.trim() || defaultTopic?.trim())}
        onClick={async () => {
          setLoading(true);
          setError(null);
          try {
            const draft = await generateLessonWithAi(topic.trim() || defaultTopic || "", count, {
              subject: context?.subject,
              chapter: context?.chapter,
              existingLessons: context?.existingLessons,
            });
            onGenerate(draft);
          } catch (err) {
            setError(err instanceof AiGenerateError ? err.message : "Something went wrong. Try again.");
          } finally {
            setLoading(false);
          }
        }}
      >
        {loading ? "Generating…" : "✨ Generate lesson + quiz"}
      </Button>
    </AiCopilotCard>
  );
}

/** Same idea as AiLessonGeneratorPanel, but only adds questions to an existing quiz. */
function AiQuestionGenerator({
  onAdd,
  defaultTopic,
  context,
}: {
  onAdd: (questions: GeneratedQuestion[]) => void;
  defaultTopic?: string;
  context?: { subject?: string; chapter?: string; lessonTitle?: string; lessonContent?: string };
}) {
  const [topic, setTopic] = useState(defaultTopic ?? "");
  const [count, setCount] = useState(4);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (defaultTopic) setTopic((current) => current || defaultTopic);
  }, [defaultTopic]);

  return (
    <AiCopilotCard
      lead
      title="✨ AI writes the quiz"
      hint="Tap generate — it uses this lesson. No extra topic needed."
      loading={loading}
      error={error}
    >
      <div className="flex flex-wrap items-end gap-2">
        <input
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder={defaultTopic || "Example: The water cycle"}
          disabled={loading}
          className={`${fieldInputClass} min-w-[180px] flex-1`}
        />
        <label className="flex flex-shrink-0 flex-col text-xs font-bold text-[var(--kid-muted)]">
          Questions
          <input
            type="number"
            min={1}
            max={10}
            value={count}
            disabled={loading}
            onChange={(e) => setCount(Math.max(1, Math.min(10, Number(e.target.value) || 4)))}
            className="mt-1 w-16 rounded-lg border border-[#e9d5ff] bg-white px-2 py-2 text-center font-bold outline-none focus:border-[#a78bfa]"
          />
        </label>
      </div>
      <Button
        type="button"
        variant="primary"
        size="sm"
        disabled={loading || !(topic.trim() || defaultTopic?.trim() || context?.lessonTitle || context?.chapter)}
        onClick={async () => {
          setLoading(true);
          setError(null);
          try {
            const questions = await generateQuestionsWithAi(topic.trim() || defaultTopic || "", count, context);
            onAdd(questions);
          } catch (err) {
            setError(err instanceof AiGenerateError ? err.message : "Something went wrong. Try again.");
          } finally {
            setLoading(false);
          }
        }}
      >
        {loading ? "Generating…" : "✨ Generate questions"}
      </Button>
    </AiCopilotCard>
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

function isPlaceholderCourse(lessons: LessonRow[]) {
  if (lessons.length === 0) return true;
  if (lessons.length > 1) return false;
  const lesson = lessons[0];
  const title = (lesson.title || "").trim();
  const topic = (lesson.topicTitle || "").trim();
  const content = stripHtml(lesson.pages?.[0]?.content || lesson.content || "");
  return (!title || title === "New lesson") && (!topic || topic === "Chapter 1") && !content;
}

function lessonsFromPack(pack: SubjectPack, chapters = pack.chapters): LessonRow[] {
  const rows: LessonRow[] = [];
  for (const chapter of chapters) {
    const titles = chapter.lessons.length ? chapter.lessons.map((item) => item.title) : ["New lesson"];
    for (const lessonTitle of titles) {
      rows.push({
        ...EMPTY_LESSON,
        id: uid("new"),
        topicTitle: chapter.title,
        topicEmoji: chapter.emoji || "📖",
        topicDescription: chapter.description,
        title: lessonTitle,
        slug: uid("lesson"),
        badgeText: lessonTitle.toUpperCase().slice(0, 20),
        order: rows.length,
      });
    }
  }
  return rows;
}

function questionTextDefaults(
  generated: { question: string; options: [string, string, string, string]; correctIndex: number; hint: string },
  topic?: string,
) {
  const correct = generated.options[generated.correctIndex] || generated.options[0] || "the right answer";
  const topicLabel = (topic || "").trim() || "this lesson";
  return {
    subtitle: `Think about ${topicLabel}.`,
    explanation: `Great job! ${correct} is correct.`,
    wrongExplanation: "Nice try. Use the hint and try once more.",
    examples: generated.options.filter(Boolean).join(", "),
  };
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
  aiContext,
}: {
  q: QuestionRow;
  idx: number;
  total: number;
  onChange: (updated: QuestionRow) => void;
  onRemove: () => void;
  onDuplicate?: () => void;
  aiContext?: { subject?: string; chapter?: string; lessonTitle?: string; lessonContent?: string };
}) {
  const emojis = q.optionEmojis ?? ["🐊", "🐊", "🐊", "😐"];
  const [step, setStep] = useState(0);
  const [completing, setCompleting] = useState(false);
  const [completeError, setCompleteError] = useState<string | null>(null);
  const questionText = stripHtml(q.question);
  const QUESTION_EXAMPLE = "Which is one of the earliest civilizations?";
  const HINT_EXAMPLE = "Think about rivers in South Asia";

  const questionHasContent = Boolean(
    questionText.trim() && q.options.some((o) => stripHtml(o).trim()),
  );
  const questionLooksEmpty = !questionText.trim();

  const questionFields = (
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
  );

  return (
    <div className="admin-quiz-editor space-y-4">
      {questionLooksEmpty && (
        <div className="mx-auto max-w-2xl">
          <AiCopilotCard
            lead
            title="✨ AI writes this question"
            hint="Tap to write the question, answers, and a hint from this lesson."
            loading={completing}
            error={completeError}
          >
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={completing || (!aiContext?.lessonTitle && !aiContext?.chapter && !aiContext?.subject)}
              onClick={async () => {
                setCompleting(true);
                setCompleteError(null);
                try {
                  const generated = await generateQuestionsWithAi(
                    aiContext?.lessonTitle || aiContext?.chapter || aiContext?.subject || "",
                    1,
                    aiContext,
                  );
                  const first = generated[0];
                  if (!first) throw new AiGenerateError("Couldn't write that question. Try again.");
                  onChange({
                    ...q,
                    question: first.question,
                    options: first.options,
                    correctIndex: first.correctIndex,
                    hint: first.hint,
                    subtitle: q.subtitle?.trim() ? q.subtitle : questionTextDefaults(first, aiContext?.lessonTitle).subtitle,
                    explanation: q.explanation?.trim()
                      ? q.explanation
                      : questionTextDefaults(first, aiContext?.lessonTitle).explanation,
                    wrongExplanation: q.wrongExplanation?.trim()
                      ? q.wrongExplanation
                      : questionTextDefaults(first, aiContext?.lessonTitle).wrongExplanation,
                    examples: q.examples?.trim() ? q.examples : questionTextDefaults(first, aiContext?.lessonTitle).examples,
                  });
                  setStep(1);
                } catch (err) {
                  setCompleteError(
                    err instanceof AiGenerateError ? err.message : "Couldn't fill this question. Try again.",
                  );
                } finally {
                  setCompleting(false);
                }
              }}
            >
              {completing ? "Generating…" : "✨ Write this question"}
            </Button>
          </AiCopilotCard>
        </div>
      )}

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

      {questionHasContent ? questionFields : (
        <OptionalDetails summary="Or write this question yourself">
          {questionFields}
        </OptionalDetails>
      )}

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
  subjectTitle,
  onAddQuestions,
}: {
  lesson: LessonRow;
  pageIndex: number;
  onLessonChange: (lesson: LessonRow) => void;
  onPageIndex: (idx: number) => void;
  onOpenQuiz: () => void;
  subjectTitle?: string;
  onAddQuestions?: (questions: GeneratedQuestion[]) => void;
}) {
  const pages = lesson.pages?.length
    ? lesson.pages
    : [{ ...EMPTY_LESSON_PAGE, title: "Lesson page 1" }];
  const page = pages[Math.min(pageIndex, pages.length - 1)] ?? pages[0];
  const [step, setStep] = useState(0);
  const [filling, setFilling] = useState(false);
  const [fillError, setFillError] = useState<string | null>(null);
  const prevPageIndexRef = useRef(pageIndex);

  useEffect(() => {
    if (prevPageIndexRef.current !== pageIndex) {
      // Lesson name (step 0) is shared across pages — jump straight to this page's heading.
      setStep(1);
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
  const lessonLooksEmpty =
    (!lesson.title.trim() || lesson.title.trim() === "New lesson") &&
    !pageContentText.trim() &&
    !stripHtml(lesson.mascotSpeech ?? "").trim();

  const lessonHasContent = Boolean(
    lesson.title.trim() && lesson.title.trim() !== "New lesson" && pageContentText.trim(),
  );

  const lessonFields = (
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
        ]}
      />
  );

  return (
    <div className="admin-play-editor space-y-4">
      {lessonLooksEmpty && (
        <AiCopilotCard
          lead
          title="✨ AI writes this lesson"
          hint="This is the first step. Tap once — then edit anything you don't like."
          loading={filling}
          error={fillError}
        >
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={filling}
            onClick={async () => {
              setFilling(true);
              setFillError(null);
              try {
                const draft = await generateLessonWithAi(lesson.title.trim() || topicKey(lesson), 4, {
                  subject: subjectTitle,
                  chapter: topicKey(lesson),
                  lessonTitle: lesson.title.trim() !== "New lesson" ? lesson.title : undefined,
                });
                const pageDraft = {
                  ...EMPTY_LESSON_PAGE,
                  title: draft.pageTitle,
                  content: draft.pageContent,
                  audioText: draft.pageContent,
                };
                const keepPage = Boolean(pageContentText.trim());
                const nextPages = keepPage
                  ? pages.map((p, i) =>
                      i === pageIndex
                        ? {
                            ...p,
                            title: p.title?.trim() ? p.title : draft.pageTitle,
                            content: stripHtml(p.content ?? "").trim() ? p.content : draft.pageContent,
                            audioText: p.audioText?.trim() ? p.audioText : draft.pageContent,
                          }
                        : p,
                    )
                  : [pageDraft, ...pages.slice(1)];
                onLessonChange({
                  ...lesson,
                  title:
                    lesson.title.trim() && lesson.title.trim() !== "New lesson"
                      ? lesson.title
                      : draft.lessonTitle || lesson.title,
                  slug: lesson.slug || slugify(draft.lessonTitle),
                  badgeText: lesson.badgeText || draft.badgeText,
                  mascotSpeech: lesson.mascotSpeech?.trim() ? lesson.mascotSpeech : draft.mascotSpeech,
                  ctaText: lesson.ctaText?.trim() ? lesson.ctaText : "Let's practice!",
                  audioText: lesson.audioText?.trim() ? lesson.audioText : draft.pageContent,
                  pages: nextPages,
                  content: nextPages.map((p) => `${p.title}\n${p.content ?? ""}`).join("\n\n"),
                });
                if (draft.questions.length > 0) onAddQuestions?.(draft.questions);
              } catch (err) {
                setFillError(err instanceof AiGenerateError ? err.message : "Couldn't write that lesson. Try again.");
              } finally {
                setFilling(false);
              }
            }}
          >
            {filling ? "Generating…" : "✨ Write this lesson + quiz"}
          </Button>
        </AiCopilotCard>
      )}

      {lessonHasContent ? lessonFields : (
        <OptionalDetails summary="Or write this lesson yourself">
          {lessonFields}
        </OptionalDetails>
      )}

      <div className="mx-auto max-w-2xl">
      <OptionalDetails summary="More options (greeting, photo, voice, extra pages)">
        <FieldHint
          label="Say hello to your students"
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

/**
 * The lesson-quiz and standalone-quiz screens share the exact same "list of question
 * pills + editor for the active one" UI — this factors that out so both call sites
 * (and any future ones) stay in sync instead of drifting apart.
 */
function QuizQuestionsPanel({
  questions,
  lessonId,
  quizQuestions,
  onQuestionsChange,
  activeIndex,
  onActiveIndexChange,
  emptyStateHint,
  defaultTopic,
  aiContext,
}: {
  questions: QuestionRow[];
  lessonId?: string;
  quizQuestions: QuestionRow[];
  onQuestionsChange: (questions: QuestionsUpdater) => void;
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  emptyStateHint: string;
  defaultTopic?: string;
  aiContext?: { subject?: string; chapter?: string; lessonTitle?: string; lessonContent?: string };
}) {
  const addQuestion = () => {
    const next: QuestionRow = {
      ...EMPTY_QUIZ_QUESTION,
      id: uid("new-q"),
      lessonId,
      order: questions.length,
      options: ["", "", "", ""],
      optionEmojis: ["🐊", "🐊", "🐊", "😐"],
      timeLimit: 0,
    };
    onQuestionsChange([...quizQuestions, next]);
    onActiveIndexChange(questions.length);
  };

  return (
    <div className="space-y-4">
      <AiQuestionGenerator
        defaultTopic={defaultTopic}
        context={aiContext}
        onAdd={(generated) => {
          const startIndex = questions.length;
          const newRows: QuestionRow[] = generated.map((g, i) => ({
            ...EMPTY_QUIZ_QUESTION,
            id: uid("new-q"),
            lessonId,
            question: g.question,
            options: g.options,
            correctIndex: g.correctIndex,
            hint: g.hint,
            optionEmojis: ["🐊", "🐊", "🐊", "😐"],
            order: startIndex + i,
          }));
          onQuestionsChange((prev) => [...prev, ...newRows]);
          onActiveIndexChange(startIndex);
        }}
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-[var(--kid-muted)]">
          {questions.length} question{questions.length === 1 ? "" : "s"}
        </p>
        <Button type="button" variant="secondary" size="sm" onClick={addQuestion}>
          ➕ Add question yourself
        </Button>
      </div>

      {questions.length === 0 ? (
        <p className="text-center text-xs font-semibold text-[var(--kid-muted)] sm:text-sm">
          {emptyStateHint}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {questions.map((q, i) => (
              <button
                key={q.id}
                type="button"
                onClick={() => onActiveIndexChange(i)}
                className={`kid-pill border-2 ${
                  activeIndex === i
                    ? "border-[#ea580c] bg-[#ffedd5] text-[#c2410c]"
                    : "border-gray-200 bg-white text-[var(--kid-muted)]"
                }`}
              >
                Q{i + 1}
              </button>
            ))}
          </div>
          <QuizCardEditor
            key={questions[Math.min(activeIndex, questions.length - 1)]?.id}
            q={questions[Math.min(activeIndex, questions.length - 1)]}
            idx={Math.min(activeIndex, questions.length - 1)}
            total={questions.length}
            aiContext={aiContext}
            onChange={(updated) =>
              onQuestionsChange((prev) => prev.map((q) => (q.id === updated.id ? updated : q)))
            }
            onRemove={() => {
              const id = questions[Math.min(activeIndex, questions.length - 1)].id;
              onQuestionsChange((prev) => prev.filter((q) => q.id !== id));
              onActiveIndexChange(0);
            }}
            onDuplicate={() => {
              const current = questions[Math.min(activeIndex, questions.length - 1)];
              const clone: QuestionRow = { ...current, id: uid("new-q") };
              onQuestionsChange((prev) => {
                const pos = prev.findIndex((q) => q.id === current.id);
                const next = [...prev];
                next.splice(pos + 1, 0, clone);
                return next;
              });
              onActiveIndexChange(activeIndex + 1);
            }}
          />
        </>
      )}

      <BulkQuestionImport
        onAdd={(parsed) => {
          const startIndex = questions.length;
          const newRows: QuestionRow[] = parsed.map((p, i) => ({
            ...EMPTY_QUIZ_QUESTION,
            id: uid("new-q"),
            lessonId,
            question: p.question,
            options: p.options,
            correctIndex: p.correctIndex,
            optionEmojis: ["🐊", "🐊", "🐊", "😐"],
            order: startIndex + i,
          }));
          onQuestionsChange((prev) => [...prev, ...newRows]);
          onActiveIndexChange(startIndex);
        }}
      />
    </div>
  );
}

type MainSelection =
  | { type: "chapter"; title: string }
  | { type: "lesson"; id: string; section: "content" | "quiz" }
  | { type: "standalone" }
  | null;

function AiContentCommandBox({
  context,
  onApply,
}: {
  context: AiContext;
  onApply: (plan: ContentBuildPlan) => void;
}) {
  const [command, setCommand] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);

  const run = async () => {
    const text = command.trim();
    if (!text || loading) return;
    setLoading(true);
    setError(null);
    setSummary(null);
    try {
      const plan = await buildContentWithAi(text, context);
      if (!plan.allowed) {
        setError(
          plan.refusal ||
            "This page can only create chapters, lessons, and quiz questions for this subject.",
        );
        return;
      }
      onApply(plan);
      setSummary(plan.summary || "Added that to the course map.");
      setCommand("");
    } catch (err) {
      setError(err instanceof AiGenerateError ? err.message : "Something went wrong. Try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
        <input
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void run();
            }
          }}
          placeholder="Example: create a chapter named Number System with lessons and questions"
          disabled={loading}
          className={`${fieldInputClass} min-w-0 flex-1`}
        />
        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={loading || !command.trim()}
          onClick={() => void run()}
        >
          {loading ? "Building…" : "✨ Build"}
        </Button>
      </div>
      {loading && (
        <p className="text-sm font-bold text-[var(--kid-purple)] dark:text-[var(--primary)]">✨ Building that…</p>
      )}
      {error && <p className="text-xs font-bold text-red-600">{error}</p>}
      {summary && <p className="text-xs font-bold text-[var(--kid-purple)]">{summary}</p>}
    </div>
  );
}

function ChapterAiPanel({
  subjectTitle,
  chapterTitle,
  chapterDescription,
  chapterEmoji,
  existingLessonTitles,
  existingChapterTitles,
  unusedChapters,
  onApplyDescription,
  onApplyEmoji,
  onRename,
  onApplyChapterSuggestion,
  onAddLesson,
  onAddLessons,
  onApplyChapters,
  onApplyCommand,
}: {
  subjectTitle: string;
  chapterTitle: string;
  chapterDescription: string;
  chapterEmoji: string;
  existingLessonTitles: string[];
  existingChapterTitles: string[];
  unusedChapters: SubjectPack["chapters"];
  onApplyDescription: (description: string) => void;
  onApplyEmoji: (emoji: string) => void;
  onRename: (title: string) => void;
  onApplyChapterSuggestion: (chapter: SubjectPack["chapters"][number]) => void;
  onAddLesson: (title: string) => void;
  onAddLessons: (titles: string[]) => void;
  onApplyChapters: (chapters: SubjectPack["chapters"]) => void;
  onApplyCommand: (plan: ContentBuildPlan) => void;
}) {
  const debouncedChapter = useDebouncedValue(chapterTitle.trim(), 800);
  const lessonKey = existingLessonTitles.join("|");
  const [pack, setPack] = useState<ChapterPack | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!subjectTitle.trim() || debouncedChapter.length < 2) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    suggestChapterPack(debouncedChapter, {
      subject: subjectTitle,
      existingLessons: lessonKey ? lessonKey.split("|") : [],
    })
      .then((next) => {
        if (!cancelled) setPack(next);
      })
      .catch((err) => {
        if (cancelled) return;
        setPack(null);
        setError(err instanceof AiGenerateError ? err.message : "Couldn't suggest this chapter. Try again.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [subjectTitle, debouncedChapter, lessonKey]);

  const newLessons =
    pack?.lessons.filter(
      (lesson) => !existingLessonTitles.some((title) => title.toLowerCase() === lesson.title.toLowerCase()),
    ) ?? [];

  return (
    <AiCopilotCard
      lead
      title="✨ AI ideas for this chapter"
      hint="Tap a suggestion, or type what you want — a new chapter, lessons, and quiz questions. AI only builds content for this subject."
      loading={loading}
      error={error}
    >
      <AiContentCommandBox
        context={{
          subject: subjectTitle,
          chapter: chapterTitle,
          existingLessons: existingLessonTitles,
          existingChapters: existingChapterTitles,
        }}
        onApply={onApplyCommand}
      />
      <div className="flex flex-wrap gap-2">
        {pack?.description && !chapterDescription.trim() && (
          <AiUseButton label={pack.description} onClick={() => onApplyDescription(pack.description)} />
        )}
        {pack?.emoji && pack.emoji !== chapterEmoji && (
          <AiUseButton label={`Icon ${pack.emoji}`} onClick={() => onApplyEmoji(pack.emoji)} />
        )}
        {unusedChapters.slice(0, 3).map((chapter) => (
          <AiUseButton
            key={chapter.title}
            label={`Rename to ${chapter.title}`}
            onClick={() => onApplyChapterSuggestion(chapter)}
          />
        ))}
        {newLessons.map((lesson) => (
          <AiUseButton key={lesson.title} label={`Add lesson: ${lesson.title}`} onClick={() => onAddLesson(lesson.title)} />
        ))}
        {newLessons.length > 1 && (
          <AiUseButton
            label="Add all suggested lessons"
            onClick={() => onAddLessons(newLessons.map((lesson) => lesson.title))}
          />
        )}
        {unusedChapters.length > 0 && (
          <AiUseButton
            label={`Add ${unusedChapters.length} more chapter${unusedChapters.length === 1 ? "" : "s"}`}
            onClick={() => onApplyChapters(unusedChapters)}
          />
        )}
      </div>
    </AiCopilotCard>
  );
}

export function SubjectContentEditor({
  subjectTitle,
  meta,
  lessons,
  quizQuestions,
  onLessonsChange,
  onQuestionsChange,
  onSave,
  pendingOutline,
  onOutlineConsumed,
}: SubjectContentEditorProps) {
  const [selection, setSelection] = useState<MainSelection>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [pageIndex, setPageIndex] = useState(0);
  const [quizIndex, setQuizIndex] = useState(0);
  const [standaloneIndex, setStandaloneIndex] = useState(0);
  const [subjectPack, setSubjectPack] = useState<SubjectPack | null>(pendingOutline ?? null);
  const mainPaneRef = useRef<HTMLDivElement>(null);
  const hasAutoExpandedRef = useRef(false);
  const outlineAppliedRef = useRef(false);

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

  const standaloneQuestions = useMemo(
    () => quizQuestions.filter((q) => !q.lessonId),
    [quizQuestions],
  );

  // First visit without AI: show an editable Chapter 1 card instead of only "Add chapter".
  useEffect(() => {
    if (pendingOutline || subjectPack) return;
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
  }, [topics.length, lessons, quizQuestions, onLessonsChange, pendingOutline, subjectPack]);

  useEffect(() => {
    if (!pendingOutline || outlineAppliedRef.current) return;
    outlineAppliedRef.current = true;
    setSubjectPack(pendingOutline);
    onOutlineConsumed?.();
  }, [pendingOutline, onOutlineConsumed]);

  useEffect(() => {
    if (subjectPack || subjectTitle.trim().length < 3) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      suggestSubjectPack(subjectTitle.trim())
        .then((pack) => {
          if (!cancelled) setSubjectPack(pack);
        })
        .catch(() => {
          // Live chapter suggestions still work without the subject pack.
        });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [subjectTitle, subjectPack]);

  // Open the course map with the first chapter already expanded so there's
  // something to see immediately, instead of a collapsed empty-looking list.
  useEffect(() => {
    if (hasAutoExpandedRef.current) return;
    if (topics.length === 0) return;
    hasAutoExpandedRef.current = true;
    setExpanded(new Set([topics[0].title]));
  }, [topics]);

  // A brand-new lesson's temp id gets replaced by the server's real id on first save.
  // Track its slug (stable across that round trip) so we don't lose the selected lesson.
  const lastActiveLessonSlugRef = useRef<string | null>(null);
  useEffect(() => {
    if (selection?.type !== "lesson") return;
    const stillPresent = lessons.find((l) => l.id === selection.id);
    if (stillPresent) {
      lastActiveLessonSlugRef.current = stillPresent.slug || null;
      return;
    }
    const bySlug = lastActiveLessonSlugRef.current
      ? lessons.find((l) => l.slug && l.slug === lastActiveLessonSlugRef.current)
      : undefined;
    if (bySlug) setSelection({ type: "lesson", id: bySlug.id, section: selection.section });
  }, [lessons, selection]);

  // On phones the sidebar and the editor stack vertically — jump down to the
  // editor after a tap so it doesn't feel like nothing happened.
  useEffect(() => {
    if (!selection) return;
    if (typeof window === "undefined" || window.innerWidth >= 1024) return;
    mainPaneRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [selection]);

  const activeLesson = selection?.type === "lesson" ? lessons.find((l) => l.id === selection.id) ?? null : null;
  const lessonQuestions = activeLesson ? getLessonQuestions(quizQuestions, activeLesson.id) : [];
  const selectedTopic = selection?.type === "chapter" ? topics.find((t) => t.title === selection.title) ?? null : null;

  // When renaming/adding via AI, multiple state updates can briefly cause `selection.title`
  // to not exist in `topics` during a render. Fallback prevents an empty editor panel.
  useEffect(() => {
    if (!selection || selection.type !== "chapter") return;
    if (selectedTopic) return;
    if (topics.length === 0) return;
    setSelection({ type: "chapter", title: topics[0].title });
  }, [selection, selectedTopic, topics]);

  const toggleExpand = (title: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(title)) next.delete(title);
      else next.add(title);
      return next;
    });
  };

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
    setExpanded((prev) => new Set(prev).add(name));
    setSelection({ type: "chapter", title: name });
    void onSave?.();
  };

  const addLesson = (topicTitle: string, topicEmoji: string, lessonTitle = "New lesson") => {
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
        title: lessonTitle,
        slug: uid("lesson"),
        badgeText: lessonTitle === "New lesson" ? "1. NEW LESSON" : lessonTitle.toUpperCase().slice(0, 20),
        mascotSpeech: "Hey there! Let's start this lesson.",
        order: lessons.length,
      },
    ]);
    setExpanded((prev) => new Set(prev).add(topicTitle));
    setPageIndex(0);
    setSelection({ type: "lesson", id, section: "content" });
    void onSave?.();
  };

  const addLessons = (topicTitle: string, topicEmoji: string, titles: string[]) => {
    const unique = titles.filter(Boolean);
    if (unique.length === 0) return;
    const topicDescription =
      lessons.find((lesson) => topicKey(lesson) === topicTitle)?.topicDescription || "";
    const rows: LessonRow[] = unique.map((lessonTitle, index) => ({
      ...EMPTY_LESSON,
      id: uid("new"),
      topicTitle,
      topicEmoji,
      topicDescription,
      title: lessonTitle,
      slug: uid("lesson"),
      badgeText: lessonTitle.toUpperCase().slice(0, 20),
      mascotSpeech: "Hey there! Let's start this lesson.",
      order: lessons.length + index,
    }));
    onLessonsChange([...lessons, ...rows]);
    setExpanded((prev) => new Set(prev).add(topicTitle));
    setPageIndex(0);
    setSelection({ type: "lesson", id: rows[0].id, section: "content" });
    void onSave?.();
  };

  const addLessonFromAiDraft = (topicTitle: string, topicEmoji: string, draft: GeneratedLesson) => {
    const id = uid("new");
    const topicDescription =
      lessons.find((lesson) => topicKey(lesson) === topicTitle)?.topicDescription || "";
    const page = {
      ...EMPTY_LESSON_PAGE,
      title: draft.pageTitle,
      content: draft.pageContent,
      audioText: draft.pageContent,
    };
    onLessonsChange([
      ...lessons,
      {
        ...EMPTY_LESSON,
        id,
        topicTitle,
        topicEmoji,
        topicDescription,
        title: draft.lessonTitle || "New lesson",
        slug: uid("lesson"),
        badgeText: draft.badgeText || draft.lessonTitle.toUpperCase().slice(0, 20),
        mascotSpeech: draft.mascotSpeech,
        ctaText: "Let's practice!",
        audioText: draft.pageContent,
        pages: [page],
        content: `${page.title}\n${page.content}`,
        order: lessons.length,
      },
    ]);
    if (draft.questions.length > 0) {
      const newQuestions: QuestionRow[] = draft.questions.map((q, i) => {
        const extras = questionTextDefaults(q, draft.lessonTitle || topicTitle);
        return {
          ...EMPTY_QUIZ_QUESTION,
          id: uid("new-q"),
          lessonId: id,
          question: q.question,
          options: q.options,
          correctIndex: q.correctIndex,
          hint: q.hint,
          subtitle: extras.subtitle,
          explanation: extras.explanation,
          wrongExplanation: extras.wrongExplanation,
          examples: extras.examples,
          audioText: q.question,
          optionEmojis: ["🐊", "🐊", "🐊", "😐"],
          order: i,
        };
      });
      onQuestionsChange((prev) => [...prev, ...newQuestions]);
    }
    setExpanded((prev) => new Set(prev).add(topicTitle));
    setPageIndex(0);
    setSelection({ type: "lesson", id, section: "content" });
    void onSave?.();
  };

  const applySuggestedChapters = (chapters: SubjectPack["chapters"]) => {
    const existing = new Set(topics.map((topic) => topic.title));
    const extra = chapters.filter((chapter) => chapter.title && !existing.has(chapter.title));
    if (extra.length === 0) return;
    const rows = lessonsFromPack({ chapters: extra } as SubjectPack);
    onLessonsChange(isPlaceholderCourse(lessons) ? rows : [...lessons, ...rows]);
    setExpanded((prev) => {
      const next = new Set(prev);
      extra.forEach((chapter) => next.add(chapter.title));
      return next;
    });
    setSelection({ type: "chapter", title: extra[0].title });
    void onSave?.();
  };

  const applyContentPlan = (plan: ContentBuildPlan) => {
    if (!plan.allowed || plan.chapters.length === 0) return;
    const replacePlaceholder = isPlaceholderCourse(lessons);
    const nextLessons: LessonRow[] = replacePlaceholder ? [] : [...lessons];
    const newQuestions: QuestionRow[] = [];
    const chapterTitles = new Set<string>();
    let lastChapterTitle = "";
    let lastLessonId = "";

    for (const chapter of plan.chapters) {
      const existing = topics.find(
        (topic) => topic.title.toLowerCase() === chapter.title.trim().toLowerCase(),
      );
      const topicTitle = existing?.title || chapter.title.trim() || "New chapter";
      const topicEmoji = existing?.emoji || chapter.emoji || "📖";
      const topicDescription = existing?.description || chapter.description || "";
      chapterTitles.add(topicTitle);
      lastChapterTitle = topicTitle;

      for (const draft of chapter.lessons) {
        const id = uid("new");
        lastLessonId = id;
        const page = {
          ...EMPTY_LESSON_PAGE,
          title: draft.pageTitle,
          content: draft.pageContent,
          audioText: draft.pageContent,
        };
        nextLessons.push({
          ...EMPTY_LESSON,
          id,
          topicTitle,
          topicEmoji,
          topicDescription,
          title: draft.lessonTitle || "New lesson",
          slug: uid("lesson"),
          badgeText: draft.badgeText || draft.lessonTitle.toUpperCase().slice(0, 20),
          mascotSpeech: draft.mascotSpeech,
          ctaText: "Let's practice!",
          audioText: draft.pageContent,
          pages: [page],
          content: `${page.title}\n${page.content}`,
          order: nextLessons.length,
        });
        draft.questions.forEach((q, i) => {
          const extras = questionTextDefaults(q, draft.lessonTitle || topicTitle);
          newQuestions.push({
            ...EMPTY_QUIZ_QUESTION,
            id: uid("new-q"),
            lessonId: id,
            question: q.question,
            options: q.options,
            correctIndex: q.correctIndex,
            hint: q.hint,
            subtitle: extras.subtitle,
            explanation: extras.explanation,
            wrongExplanation: extras.wrongExplanation,
            examples: extras.examples,
            audioText: q.question,
            optionEmojis: ["🐊", "🐊", "🐊", "😐"],
            order: i,
          });
        });
      }
    }

    onLessonsChange(nextLessons);
    if (newQuestions.length > 0) {
      onQuestionsChange((prev) => {
        const keep = replacePlaceholder ? prev.filter((q) => !q.lessonId) : prev;
        return [...keep, ...newQuestions];
      });
    }
    setExpanded((prev) => {
      const next = new Set(prev);
      chapterTitles.forEach((title) => next.add(title));
      return next;
    });
    if (lastLessonId) {
      setPageIndex(0);
      setSelection({ type: "lesson", id: lastLessonId, section: "content" });
    } else if (lastChapterTitle) {
      setSelection({ type: "chapter", title: lastChapterTitle });
    }
    void onSave?.();
  };

  const selectLesson = (lesson: LessonRow) => {
    setPageIndex(0);
    setQuizIndex(0);
    setSelection({ type: "lesson", id: lesson.id, section: "content" });
  };

  const renameTopic = (oldTitle: string, newTitle: string) => {
    onLessonsChange(
      lessons.map((l) => (topicKey(l) === oldTitle ? { ...l, topicTitle: newTitle } : l)),
    );
    setExpanded((prev) => {
      if (!prev.has(oldTitle)) return prev;
      const next = new Set(prev);
      next.delete(oldTitle);
      next.add(newTitle);
      return next;
    });
    setSelection((prev) => (prev?.type === "chapter" && prev.title === oldTitle ? { type: "chapter", title: newTitle } : prev));
  };

  const applyChapterSuggestion = (
    oldTitle: string,
    chapter: SubjectPack["chapters"][number],
  ) => {
    const nextTitle = chapter.title || oldTitle;
    onLessonsChange(
      lessons.map((l) =>
        topicKey(l) === oldTitle
          ? {
              ...l,
              topicTitle: nextTitle,
              topicDescription: chapter.description || l.topicDescription,
              topicEmoji: chapter.emoji || l.topicEmoji,
            }
          : l,
      ),
    );
    setExpanded((prev) => {
      if (!prev.has(oldTitle)) return prev;
      const next = new Set(prev);
      next.delete(oldTitle);
      next.add(nextTitle);
      return next;
    });
    setSelection((prev) =>
      prev?.type === "chapter" && prev.title === oldTitle
        ? { type: "chapter", title: nextTitle }
        : prev,
    );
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
    setExpanded((prev) => new Set(prev).add(newTopicTitle));
    setSelection({ type: "chapter", title: newTopicTitle });
    void onSave?.();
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
    if (
      (selection?.type === "chapter" && selection.title === topicTitle) ||
      (selection?.type === "lesson" && lessonIds.has(selection.id))
    ) {
      setSelection(null);
    }
    void onSave?.();
  };

  const deleteLesson = (lesson: LessonRow) => {
    const ok = window.confirm(
      `Delete lesson “${lesson.title || "Untitled lesson"}”?\n\nThis removes the lesson and its quiz questions.`,
    );
    if (!ok) return;

    onLessonsChange(lessons.filter((l) => l.id !== lesson.id));
    onQuestionsChange(quizQuestions.filter((q) => q.lessonId !== lesson.id));
    if (selection?.type === "lesson" && selection.id === lesson.id) {
      setSelection({ type: "chapter", title: topicKey(lesson) });
    }
    void onSave?.();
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
    setPageIndex(0);
    setSelection({ type: "lesson", id, section: "content" });
    void onSave?.();
  };

  return (
    <SubjectWizardChrome
      pill="AI builder"
      title={`${meta.emoji || "📚"} ${subjectTitle || "Subject"}`}
      subtitle="AI goes first on every screen. Tap a suggestion, then edit anything you don't like."
    >
      <div className="grid gap-4 lg:grid-cols-[300px_1fr] lg:items-start">
        {/* ─────────── SIDEBAR: always-visible course map ─────────── */}
        <div className="kid-card space-y-2 p-3 sm:p-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-140px)] lg:overflow-y-auto">
          <p className="px-1 text-xs font-extrabold uppercase tracking-wide text-[var(--kid-muted)]">
            🗺️ Course map
          </p>

          {topics.map((t) => {
            const isChapterSelected = selection?.type === "chapter" && selection.title === t.title;
            const readyCount = t.lessons.filter((l) => lessonHasAssessment(quizQuestions, l.id)).length;
            const isExpanded = expanded.has(t.title);
            return (
              <div
                key={t.title}
                className={`rounded-2xl border-2 p-2 ${
                  isChapterSelected ? "border-[#ea580c] bg-[#fff7ed]" : "border-[#e9d5ff] bg-[#faf5ff]"
                }`}
              >
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => toggleExpand(t.title)}
                    className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg text-sm text-[var(--kid-muted)] hover:bg-white/70"
                    aria-label={isExpanded ? "Collapse chapter" : "Expand chapter"}
                  >
                    {isExpanded ? "▾" : "▸"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelection({ type: "chapter", title: t.title })}
                    className={`flex min-w-0 flex-1 items-center gap-1.5 rounded-lg px-1.5 py-1 text-left ${
                      isChapterSelected ? "font-extrabold text-[#c2410c]" : "font-bold text-[var(--kid-text)]"
                    }`}
                  >
                    <span aria-hidden>{t.emoji}</span>
                    <span className="min-w-0 flex-1 truncate text-sm sm:text-base">{t.title}</span>
                  </button>
                  <span
                    className={`kid-pill flex-shrink-0 !px-2 text-[10px] ${
                      t.lessons.length > 0 && readyCount === t.lessons.length
                        ? "border-[#86efac] bg-[#f0fdf4] text-[#166534]"
                        : "border-[#fde68a] bg-[#fefce8] text-[#92400e]"
                    }`}
                  >
                    {readyCount}/{t.lessons.length}
                  </span>
                </div>

                {isExpanded && (
                  <div className="ml-7 mt-1.5 space-y-1 border-l-2 border-[#e9d5ff] pl-2.5">
                    {t.lessons.map((lesson) => {
                      const isLessonSelected = selection?.type === "lesson" && selection.id === lesson.id;
                      return (
                        <button
                          key={lesson.id}
                          type="button"
                          onClick={() => selectLesson(lesson)}
                          className={`flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-xs sm:text-sm ${
                            isLessonSelected
                              ? "bg-white font-extrabold text-[#ea580c] shadow-sm"
                              : "font-semibold text-[var(--kid-muted)] hover:bg-white/60"
                          }`}
                        >
                          <span aria-hidden>{lessonHasAssessment(quizQuestions, lesson.id) ? "✅" : "⚠️"}</span>
                          <span className="min-w-0 flex-1 truncate">{lesson.title || "Untitled lesson"}</span>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => addLesson(t.title, t.emoji)}
                      className="w-full rounded-lg border border-dashed border-[#e9d5ff] px-2 py-1.5 text-left text-xs font-bold text-[var(--kid-muted)] hover:bg-white/60"
                    >
                      ➕ Add lesson
                    </button>
                  </div>
                )}
              </div>
            );
          })}

          <button
            type="button"
            onClick={addTopic}
            className="w-full rounded-2xl border-2 border-dashed border-[#e9d5ff] px-3 py-2.5 text-left text-sm font-extrabold text-[var(--kid-purple)] hover:bg-[#faf5ff]"
          >
            ➕ Add chapter
          </button>

          <div className="border-t border-[var(--border)] pt-2">
            <button
              type="button"
              onClick={() => setSelection({ type: "standalone" })}
              className={`flex w-full items-center gap-2 rounded-2xl border-2 px-3 py-2.5 text-left text-sm font-extrabold ${
                selection?.type === "standalone"
                  ? "border-[#ea580c] bg-[#fff7ed] text-[#c2410c]"
                  : "border-[#e9d5ff] bg-[#faf5ff] text-[var(--kid-purple)]"
              }`}
            >
              🎯 Standalone quiz{standaloneQuestions.length > 0 ? ` (${standaloneQuestions.length})` : ""}
            </button>
          </div>
        </div>

        {/* ─────────── MAIN PANE: whatever is selected ─────────── */}
        <div ref={mainPaneRef} className="kid-card min-h-[320px] p-4 sm:p-6">
          {selection === null && (
            <div className="space-y-4 py-6">
              <AiCopilotCard
                lead
                title="✨ Start with AI"
                hint="Type what you want, or add a chapter on the left. AI only builds chapters, lessons, and questions for this subject."
              >
                <AiContentCommandBox
                  context={{
                    subject: subjectTitle,
                    existingChapters: topics.map((topic) => topic.title),
                  }}
                  onApply={applyContentPlan}
                />
                {subjectPack?.chapters.length ? (
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-[var(--kid-muted)]">Suggested chapters:</p>
                    <div className="flex flex-wrap gap-2">
                      {subjectPack.chapters.map((ch) => (
                        <AiUseButton
                          key={ch.title}
                          label={`${ch.emoji} ${ch.title}`}
                          onClick={() => applySuggestedChapters([ch])}
                        />
                      ))}
                      {subjectPack.chapters.length > 1 && (
                        <AiUseButton
                          label="Add all suggested chapters"
                          onClick={() => applySuggestedChapters(subjectPack.chapters)}
                        />
                      )}
                    </div>
                  </div>
                ) : (
                  <Button type="button" variant="primary" size="sm" onClick={addTopic}>
                    ➕ Add your first chapter
                  </Button>
                )}
              </AiCopilotCard>
            </div>
          )}

          {selection?.type === "chapter" && selectedTopic && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <p className="kid-pill border border-[#e9d5ff] bg-[#faf5ff] text-[var(--kid-purple)]">Chapter</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    title="Make a copy of this chapter, its lessons, and quizzes"
                    onClick={() => duplicateTopic(selectedTopic.title)}
                    className="kid-pill border border-[#e9d5ff] bg-[#faf5ff] font-extrabold text-[var(--kid-purple)] hover:bg-[#f3e8ff]"
                  >
                    📋 Duplicate
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteTopic(selectedTopic.title)}
                    className="kid-pill border border-red-200 bg-red-50 font-extrabold text-red-700 hover:bg-red-100"
                  >
                    🗑️ Delete
                  </button>
                </div>
              </div>

              <ChapterAiPanel
                subjectTitle={subjectTitle}
                chapterTitle={selectedTopic.title}
                chapterDescription={selectedTopic.description}
                chapterEmoji={selectedTopic.emoji}
                existingLessonTitles={selectedTopic.lessons.map((lesson) => lesson.title).filter(Boolean)}
                existingChapterTitles={topics.map((topic) => topic.title)}
                unusedChapters={(subjectPack?.chapters ?? []).filter(
                  (chapter) => !topics.some((topic) => topic.title === chapter.title),
                )}
                onApplyDescription={(topicDescription) =>
                  onLessonsChange(
                    lessons.map((l) =>
                      topicKey(l) === selectedTopic.title ? { ...l, topicDescription } : l,
                    ),
                  )
                }
                onApplyEmoji={(emoji) =>
                  onLessonsChange(
                    lessons.map((l) => (topicKey(l) === selectedTopic.title ? { ...l, topicEmoji: emoji } : l)),
                  )
                }
                onRename={(title) => renameTopic(selectedTopic.title, title)}
                onApplyChapterSuggestion={(chapter) => applyChapterSuggestion(selectedTopic.title, chapter)}
                onAddLesson={(title) => addLesson(selectedTopic.title, selectedTopic.emoji, title)}
                onAddLessons={(titles) => addLessons(selectedTopic.title, selectedTopic.emoji, titles)}
                onApplyChapters={applySuggestedChapters}
                onApplyCommand={applyContentPlan}
              />

              <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                <input
                  value={selectedTopic.emoji}
                  onChange={(e) => {
                    const emoji = e.target.value;
                    onLessonsChange(
                      lessons.map((l) => (topicKey(l) === selectedTopic.title ? { ...l, topicEmoji: emoji } : l)),
                    );
                  }}
                  className="h-14 w-14 flex-shrink-0 rounded-lg border border-transparent bg-transparent text-center text-4xl outline-none focus:border-[#fed7aa] focus:bg-white"
                  aria-label="Chapter emoji"
                />
                <div className="min-w-0 flex-1 space-y-3">
                  <label className="block">
                    <span className="text-xs font-bold text-[var(--kid-muted)] sm:text-sm">Chapter name</span>
                    {isOverWordLimit(selectedTopic.title, L.topicTitle) && (
                      <span className="mt-0.5 block text-xs font-bold text-red-600">
                        {wordCountLabel(selectedTopic.title, L.topicTitle)} — shorten the name
                      </span>
                    )}
                    <input
                      value={selectedTopic.title}
                      onChange={(e) => renameTopic(selectedTopic.title, e.target.value)}
                      className="game-font mt-1 w-full rounded-lg border border-[#e9d5ff] bg-white px-3 py-2 text-lg font-bold text-[var(--kid-text)] outline-none focus:border-[#a78bfa] sm:text-xl"
                      placeholder="Example: Numbers"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-bold text-[var(--kid-muted)] sm:text-sm">What&apos;s in this chapter?</span>
                    {isOverWordLimit(selectedTopic.description, L.topicDescription) && (
                      <span className="mt-0.5 block text-xs font-bold text-red-600">
                        {wordCountLabel(selectedTopic.description, L.topicDescription)} — shorten the description
                      </span>
                    )}
                    <textarea
                      value={selectedTopic.description}
                      onChange={(e) => {
                        const topicDescription = e.target.value;
                        onLessonsChange(
                          lessons.map((l) =>
                            topicKey(l) === selectedTopic.title ? { ...l, topicDescription } : l,
                          ),
                        );
                      }}
                      rows={2}
                      className="mt-1 w-full resize-y rounded-lg border border-[#e9d5ff] bg-white px-3 py-2 text-sm font-semibold text-[var(--kid-muted)] outline-none focus:border-[#a78bfa]"
                      placeholder="Example: Compare, count and play with numbers"
                    />
                  </label>
                </div>
              </div>

              <div className="border-t border-[var(--border)] pt-4">
                <AiLessonGeneratorPanel
                  defaultTopic={selectedTopic.title}
                  context={{
                    subject: subjectTitle,
                    chapter: selectedTopic.title,
                    existingLessons: selectedTopic.lessons.map((lesson) => lesson.title).filter(Boolean),
                  }}
                  onGenerate={(draft) => addLessonFromAiDraft(selectedTopic.title, selectedTopic.emoji, draft)}
                />
                <p className="mt-4 text-sm font-bold text-[var(--kid-text)]">
                  {selectedTopic.lessons.length} lesson{selectedTopic.lessons.length === 1 ? "" : "s"} in this chapter
                </p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {selectedTopic.lessons.map((lesson) => (
                    <button
                      key={lesson.id}
                      type="button"
                      onClick={() => selectLesson(lesson)}
                      className="kid-card flex items-center gap-2 p-3 text-left text-sm transition-transform hover:-translate-y-0.5"
                    >
                      <span aria-hidden>{lessonHasAssessment(quizQuestions, lesson.id) ? "✅" : "⚠️"}</span>
                      <span className="min-w-0 flex-1 truncate font-bold text-[var(--kid-text)]">
                        {lesson.title || "Untitled lesson"}
                      </span>
                      <span aria-hidden>→</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => addLesson(selectedTopic.title, selectedTopic.emoji)}
                    className="kid-card border-dashed p-3 text-left text-sm font-bold text-[var(--kid-muted)] transition-transform hover:-translate-y-0.5"
                  >
                    ➕ Add lesson yourself
                  </button>
                </div>
              </div>
            </div>
          )}

          {selection?.type === "lesson" && activeLesson && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="kid-pill border border-[#fed7aa] bg-[#fff7ed] text-[#c2410c]">{topicKey(activeLesson)}</p>
                  <h2 className="game-font mt-2 truncate text-xl font-bold text-[var(--kid-text)] sm:text-2xl">
                    {activeLesson.title || "Untitled lesson"}
                  </h2>
                </div>
                <div className="flex flex-shrink-0 gap-2">
                  <button
                    type="button"
                    title="Make a copy of this lesson, then edit it"
                    onClick={() => duplicateLesson(activeLesson)}
                    className="kid-pill border border-[#e9d5ff] bg-[#faf5ff] font-extrabold text-[var(--kid-purple)] hover:bg-[#f3e8ff]"
                  >
                    📋 Duplicate
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteLesson(activeLesson)}
                    className="kid-pill border border-red-200 bg-red-50 font-extrabold text-red-700 hover:bg-red-100"
                  >
                    🗑️ Delete
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSelection({ type: "lesson", id: activeLesson.id, section: "content" })}
                  className={`kid-pill border-2 ${
                    selection.section === "content"
                      ? "border-[#ea580c] bg-[#ffedd5] text-[#c2410c]"
                      : "border-gray-200 bg-white text-[var(--kid-muted)]"
                  }`}
                >
                  📝 Lesson content
                </button>
                <button
                  type="button"
                  onClick={() => setSelection({ type: "lesson", id: activeLesson.id, section: "quiz" })}
                  className={`kid-pill border-2 ${
                    selection.section === "quiz"
                      ? "border-[#ea580c] bg-[#ffedd5] text-[#c2410c]"
                      : "border-gray-200 bg-white text-[var(--kid-muted)]"
                  }`}
                >
                  🎯 Quiz {lessonHasAssessment(quizQuestions, activeLesson.id) ? "✅" : `(${lessonQuestions.length})`}
                </button>
              </div>

              {selection.section === "content" && (
                <PlayLayoutEditor
                  key={activeLesson.id}
                  lesson={activeLesson}
                  pageIndex={pageIndex}
                  subjectTitle={subjectTitle}
                  onPageIndex={setPageIndex}
                  onOpenQuiz={() => setSelection({ type: "lesson", id: activeLesson.id, section: "quiz" })}
                  onLessonChange={(updated) =>
                    onLessonsChange(lessons.map((l) => (l.id === updated.id ? updated : l)))
                  }
                  onAddQuestions={(generated) => {
                    const start = getLessonQuestions(quizQuestions, activeLesson.id).length;
                    const newRows: QuestionRow[] = generated.map((g, i) => ({
                      ...EMPTY_QUIZ_QUESTION,
                      id: uid("new-q"),
                      lessonId: activeLesson.id,
                      question: g.question,
                      options: g.options,
                      correctIndex: g.correctIndex,
                      hint: g.hint,
                      optionEmojis: ["🐊", "🐊", "🐊", "😐"],
                      order: start + i,
                    }));
                    onQuestionsChange((prev) => [...prev, ...newRows]);
                  }}
                />
              )}

              {selection.section === "quiz" && (
                <QuizQuestionsPanel
                  questions={lessonQuestions}
                  lessonId={activeLesson.id}
                  quizQuestions={quizQuestions}
                  onQuestionsChange={onQuestionsChange}
                  activeIndex={quizIndex}
                  onActiveIndexChange={setQuizIndex}
                  emptyStateHint="Use AI above to write the quiz, or add a question yourself."
                  defaultTopic={activeLesson.title || topicKey(activeLesson)}
                  aiContext={{
                    subject: subjectTitle,
                    chapter: topicKey(activeLesson),
                    lessonTitle: activeLesson.title,
                    lessonContent: stripHtml(
                      activeLesson.pages?.map((page) => `${page.title} ${page.content ?? ""}`).join(" ") ||
                        activeLesson.content ||
                        "",
                    ),
                  }}
                />
              )}
            </div>
          )}

          {selection?.type === "standalone" && (
            <div className="space-y-4">
              <p className="kid-pill border border-[#e9d5ff] bg-[#faf5ff] text-[var(--kid-purple)]">🎯 Standalone quiz</p>
              <p className="text-xs font-semibold text-[var(--kid-muted)] sm:text-sm">
                An alternative to chapters and lessons — learners open the quiz directly, without a lesson first.
              </p>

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
                      setSelection({ type: "standalone" });
                    }}
                    className="mt-3 min-h-[44px] rounded-full border-2 border-red-200 bg-white px-3 py-2 text-xs font-extrabold text-red-700 hover:bg-red-50 sm:mt-4 sm:px-4 sm:text-sm"
                  >
                    Remove lessons and use standalone quiz
                  </button>
                </div>
              ) : (
                <QuizQuestionsPanel
                  questions={standaloneQuestions}
                  quizQuestions={quizQuestions}
                  onQuestionsChange={onQuestionsChange}
                  activeIndex={standaloneIndex}
                  onActiveIndexChange={setStandaloneIndex}
                  emptyStateHint="Add a question to create a quiz learners can play without opening a lesson."
                />
              )}
            </div>
          )}
        </div>
      </div>
    </SubjectWizardChrome>
  );
}
