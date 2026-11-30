/** Client for the admin AI copilot — see backend/src/routes/ai.ts. */

export interface GeneratedQuestion {
  question: string;
  options: [string, string, string, string];
  correctIndex: number;
  hint: string;
}

export interface GeneratedLesson {
  lessonTitle: string;
  badgeText: string;
  mascotSpeech: string;
  pageTitle: string;
  pageContent: string;
  questions: GeneratedQuestion[];
}

export interface SuggestedLessonShell {
  title: string;
}

export interface SuggestedChapter {
  title: string;
  emoji: string;
  description: string;
  lessons: SuggestedLessonShell[];
}

export interface SubjectPack {
  description: string;
  emoji: string;
  color: string;
  accent: string;
  colorName: string;
  chapters: SuggestedChapter[];
}

export interface ChapterPack {
  description: string;
  emoji: string;
  lessons: SuggestedLessonShell[];
}

export interface AiContext {
  subject?: string;
  chapter?: string;
  lessonTitle?: string;
  lessonContent?: string;
  existingLessons?: string[];
  existingChapters?: string[];
}

export interface BuiltChapter {
  title: string;
  emoji: string;
  description: string;
  lessons: GeneratedLesson[];
}

export interface ContentBuildPlan {
  allowed: boolean;
  refusal: string;
  summary: string;
  chapters: BuiltChapter[];
}

export class AiGenerateError extends Error {}

const OUTLINE_STORAGE_PREFIX = "gp-ai-outline:";

export function storeAiOutline(courseId: string, pack: SubjectPack) {
  try {
    sessionStorage.setItem(`${OUTLINE_STORAGE_PREFIX}${courseId}`, JSON.stringify(pack));
  } catch {
    // Private mode / quota — suggestions still work later from live fetches.
  }
}

export function takeAiOutline(courseId: string): SubjectPack | null {
  try {
    const raw = sessionStorage.getItem(`${OUTLINE_STORAGE_PREFIX}${courseId}`);
    if (!raw) return null;
    sessionStorage.removeItem(`${OUTLINE_STORAGE_PREFIX}${courseId}`);
    return JSON.parse(raw) as SubjectPack;
  } catch {
    return null;
  }
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new AiGenerateError(data?.error || "Something went wrong. Try again.");
  }
  return data as T;
}

export function suggestSubjectPack(title: string) {
  return postJson<{ pack: SubjectPack }>("/api/ai/suggest-subject", { title }).then((res) => res.pack);
}

export function suggestChapterPack(chapter: string, ctx: AiContext) {
  return postJson<{ pack: ChapterPack }>("/api/ai/suggest-chapter", { chapter, ...ctx }).then(
    (res) => res.pack,
  );
}

export function generateLessonWithAi(topic: string, questionCount: number, ctx?: AiContext) {
  return postJson<{ draft: GeneratedLesson }>("/api/ai/generate-lesson", {
    topic,
    questionCount,
    ...ctx,
  }).then((res) => res.draft);
}

export function generateQuestionsWithAi(topic: string, questionCount: number, ctx?: AiContext) {
  return postJson<{ questions: GeneratedQuestion[] }>("/api/ai/generate-questions", {
    topic,
    questionCount,
    ...ctx,
  }).then((res) => res.questions);
}

export function completeQuestionWithAi(question: string, ctx?: AiContext) {
  return postJson<{ question: GeneratedQuestion }>("/api/ai/complete-question", {
    question,
    ...ctx,
  }).then((res) => res.question);
}

export function buildContentWithAi(command: string, ctx?: AiContext) {
  return postJson<{ plan: ContentBuildPlan }>("/api/ai/build-content", {
    command,
    ...ctx,
  }).then((res) => res.plan);
}
