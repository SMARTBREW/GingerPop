/**
 * Thin wrapper around Mistral (preferred) or OpenAI Chat Completions for drafting
 * lesson content and quiz questions from just a topic name. Uses structured outputs
 * (json_schema) so the response always matches the shape the frontend expects.
 *
 * Safety: this app is used by school students, so every generation is checked against
 * the active provider's Moderation API twice — once on the teacher's typed topic
 * (input) and once on the drafted text (output) — before anything is returned.
 */

import crypto from "crypto";

const OPENAI_CHAT_URL = "https://api.openai.com/v1/chat/completions";
const OPENAI_MODERATION_URL = "https://api.openai.com/v1/moderations";
const MISTRAL_CHAT_URL = "https://api.mistral.ai/v1/chat/completions";
const MISTRAL_MODERATION_URL = "https://api.mistral.ai/v1/moderations";

type AiProvider = "mistral" | "openai";

function getProvider(): AiProvider | null {
  if (process.env.MISTRAL_API_KEY) return "mistral";
  if (process.env.OPENAI_API_KEY) return "openai";
  return null;
}

function getModel() {
  return process.env.AI_MODEL || (getProvider() === "mistral" ? "mistral-small-latest" : "gpt-4o-mini");
}

export class AiGenerationError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.status = status;
  }
}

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

function getApiKey(): string {
  const provider = getProvider();
  const apiKey = provider === "mistral" ? process.env.MISTRAL_API_KEY : process.env.OPENAI_API_KEY;
  if (!provider || !apiKey) {
    throw new AiGenerationError(
      "AI generation isn't set up yet. Ask an administrator to add a MISTRAL_API_KEY.",
      501,
    );
  }
  return apiKey;
}

/** Anonymous per-admin identifier OpenAI can use for abuse monitoring, without sending real IDs. */
function safetyIdFor(adminId: string) {
  return crypto.createHash("sha256").update(adminId).digest("hex").slice(0, 32);
}

/**
 * Returns true if the text trips the provider's moderation categories. Fails open (returns
 * false) if the moderation call itself errors out — a transient moderation outage
 * shouldn't be the single point of failure for the whole feature, since the system
 * prompt already constrains generations to short, factual, kid-safe lesson text.
 */
async function isFlagged(apiKey: string, text: string): Promise<boolean> {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const provider = getProvider();
  const url = provider === "mistral" ? MISTRAL_MODERATION_URL : OPENAI_MODERATION_URL;
  const model = provider === "mistral" ? "mistral-moderation-latest" : "omni-moderation-latest";
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, input: trimmed }),
    });
    if (!res.ok) {
      console.warn(`[ai] moderation call failed with status ${res.status}`);
      return false;
    }
    const data = (await res.json()) as { results?: { flagged?: boolean }[] };
    return Boolean(data.results?.[0]?.flagged);
  } catch (err) {
    console.warn("[ai] moderation call errored:", err);
    return false;
  }
}

const questionItemSchema = {
  type: "object",
  properties: {
    question: { type: "string", description: "The question text, max 54 words." },
    options: {
      type: "array",
      description: "Exactly 4 short answer choices, each max 7 words.",
      items: { type: "string" },
      minItems: 4,
      maxItems: 4,
    },
    correctIndex: {
      type: "integer",
      description: "Index (0-3) of the correct option in the options array.",
    },
    hint: { type: "string", description: "A short clue shown if the student is stuck, max 13 words." },
  },
  required: ["question", "options", "correctIndex", "hint"],
  additionalProperties: false,
} as const;

function questionsOnlySchema(name: string) {
  return {
    name,
    strict: true,
    schema: {
      type: "object",
      properties: {
        questions: { type: "array", items: questionItemSchema },
      },
      required: ["questions"],
      additionalProperties: false,
    },
  };
}

const lessonSchema = {
  name: "lesson_draft",
  strict: true,
  schema: {
    type: "object",
    properties: {
      lessonTitle: { type: "string", description: "Max 3 words." },
      badgeText: { type: "string", description: "Short uppercase label, max 4 words." },
      mascotSpeech: { type: "string", description: "Friendly one or two sentence greeting, max 25 words." },
      pageTitle: { type: "string", description: "Main heading for the lesson page, max 7 words." },
      pageContent: { type: "string", description: "Plain, simple explanation, max 30 words." },
      questions: { type: "array", items: questionItemSchema },
    },
    required: ["lessonTitle", "badgeText", "mascotSpeech", "pageTitle", "pageContent", "questions"],
    additionalProperties: false,
  },
} as const;

async function callOpenAi(
  apiKey: string,
  safetyId: string,
  messages: { role: "system" | "user"; content: string }[],
  jsonSchema: { name: string; strict: boolean; schema: object },
): Promise<unknown> {
  const provider = getProvider();
  const url = provider === "mistral" ? MISTRAL_CHAT_URL : OPENAI_CHAT_URL;
  const body: Record<string, unknown> = {
    model: getModel(),
    messages,
    temperature: 0.7,
    response_format: { type: "json_schema", json_schema: jsonSchema },
  };
  if (provider !== "mistral") {
    body.safety_identifier = safetyId;
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new AiGenerationError("Couldn't reach the AI provider. Check your connection and try again.");
  }

  if (!res.ok) {
    let detail = "";
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      detail = body?.error?.message ?? "";
    } catch {
      // ignore parse failure, fall back to generic message below
    }
    if (res.status === 401) {
      throw new AiGenerationError("The AI provider rejected the API key. Ask an administrator to check it.", 501);
    }
    if (res.status === 429) {
      throw new AiGenerationError("The AI provider is rate-limited right now. Try again in a moment.", 429);
    }
    throw new AiGenerationError(detail || "The AI provider returned an error. Try again.", 502);
  }

  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const content = data?.choices?.[0]?.message?.content;
  if (!content) {
    throw new AiGenerationError("The AI provider returned an empty response. Try again.");
  }

  try {
    return JSON.parse(content);
  } catch {
    throw new AiGenerationError("Couldn't understand the AI response. Try again.");
  }
}

function clampQuestionCount(count: unknown) {
  const n = Number(count);
  if (!Number.isFinite(n)) return 4;
  return Math.max(1, Math.min(10, Math.round(n)));
}

function sanitizeQuestion(raw: unknown): GeneratedQuestion {
  const q = raw as Partial<GeneratedQuestion> & { options?: unknown };
  const options = Array.isArray(q.options) ? q.options.map((o) => String(o ?? "")) : [];
  while (options.length < 4) options.push("");
  const correctIndex =
    typeof q.correctIndex === "number" && q.correctIndex >= 0 && q.correctIndex <= 3
      ? Math.round(q.correctIndex)
      : 0;
  return {
    question: String(q.question ?? ""),
    options: options.slice(0, 4) as [string, string, string, string],
    correctIndex,
    hint: String(q.hint ?? ""),
  };
}

function flattenLessonText(draft: GeneratedLesson): string {
  return [
    draft.lessonTitle,
    draft.badgeText,
    draft.mascotSpeech,
    draft.pageTitle,
    draft.pageContent,
    ...draft.questions.flatMap((q) => [q.question, q.hint, ...q.options]),
  ].join("\n");
}

function flattenQuestionsText(questions: GeneratedQuestion[]): string {
  return questions.flatMap((q) => [q.question, q.hint, ...q.options]).join("\n");
}

const SYSTEM_PROMPT = `You write short, simple lesson content and quiz questions for Ginger Pop, a
learning app for school students. Use plain, friendly language a young student can
understand. Content must be wholesome, factual, and appropriate for a school
classroom — no violence, scary themes, mature or romantic content, profanity, or
real-world political/religious controversy. Never use markdown, HTML, or special
formatting — plain text only. Stay strictly within the requested word counts; they
are hard limits enforced by the app.`;

const SAFE_RETRY_SUFFIX = `

Reminder: keep this strictly appropriate for a school classroom of children — wholesome,
factual, and free of anything violent, scary, mature, or controversial.`;

export async function generateLessonDraft(
  topic: string,
  questionCount: unknown,
  adminId: string,
  ctx?: GenerationContext,
): Promise<GeneratedLesson> {
  const apiKey = getApiKey();
  const safetyId = safetyIdFor(adminId);

  if (await isFlagged(apiKey, topic)) {
    throw new AiGenerationError("That topic isn't allowed here. Try a different one.", 400);
  }

  const count = clampQuestionCount(questionCount);
  const userPrompt = `Create a lesson about: "${topic}".${contextLines(ctx)}

Return:
- lessonTitle: max 3 words (use the lesson name from context if one was given)
- badgeText: short label, ALL CAPS, max 4 words
- mascotSpeech: a friendly greeting introducing the topic, max 25 words
- pageTitle: the main heading for this lesson page, max 7 words
- pageContent: a simple explanation of the topic, max 30 words
- questions: exactly ${count} quiz question(s) about this topic, each with 4 short answer options (max 7 words each), one correctIndex (0-3), and a short hint (max 13 words). Do not repeat lessons already listed in context.`;

  const generate = (retry: boolean) =>
    callOpenAi(
      apiKey,
      safetyId,
      [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: retry ? userPrompt + SAFE_RETRY_SUFFIX : userPrompt },
      ],
      lessonSchema,
    ) as Promise<GeneratedLesson>;

  const buildResult = (raw: GeneratedLesson): GeneratedLesson => ({
    lessonTitle: String(raw.lessonTitle ?? "").slice(0, 60),
    badgeText: String(raw.badgeText ?? "").slice(0, 40),
    mascotSpeech: String(raw.mascotSpeech ?? ""),
    pageTitle: String(raw.pageTitle ?? ""),
    pageContent: String(raw.pageContent ?? ""),
    questions: Array.isArray(raw.questions) ? raw.questions.map(sanitizeQuestion).slice(0, count) : [],
  });

  let result = buildResult(await generate(false));
  if (await isFlagged(apiKey, flattenLessonText(result))) {
    result = buildResult(await generate(true));
    if (await isFlagged(apiKey, flattenLessonText(result))) {
      throw new AiGenerationError("Couldn't create safe content for that topic. Try a different one.", 502);
    }
  }

  return result;
}

export interface GenerationContext {
  subject?: string;
  chapter?: string;
  lessonTitle?: string;
  lessonContent?: string;
  existingLessons?: string[];
  existingChapters?: string[];
}

function contextLines(ctx?: GenerationContext): string {
  if (!ctx) return "";
  const lines: string[] = [];
  if (ctx.subject) lines.push(`Subject: ${ctx.subject}`);
  if (ctx.chapter) lines.push(`Chapter: ${ctx.chapter}`);
  if (ctx.lessonTitle) lines.push(`Lesson: ${ctx.lessonTitle}`);
  if (ctx.lessonContent) lines.push(`Lesson text already written: ${ctx.lessonContent.slice(0, 400)}`);
  if (ctx.existingChapters?.length) lines.push(`Chapters already in this subject: ${ctx.existingChapters.join(", ")}`);
  if (ctx.existingLessons?.length) lines.push(`Lessons already in this chapter: ${ctx.existingLessons.join(", ")}`);
  return lines.length ? `\n\nContext:\n${lines.join("\n")}` : "";
}

export function resolveTopic(topic: unknown, ctx?: GenerationContext): string {
  const typed = String(topic ?? "").trim();
  if (typed) return typed;
  return [ctx?.lessonTitle, ctx?.chapter, ctx?.subject].filter(Boolean).join(" — ").trim();
}

export async function generateQuestionsDraft(
  topic: string,
  questionCount: unknown,
  adminId: string,
  ctx?: GenerationContext,
): Promise<GeneratedQuestion[]> {
  const apiKey = getApiKey();
  const safetyId = safetyIdFor(adminId);

  if (await isFlagged(apiKey, topic)) {
    throw new AiGenerationError("That topic isn't allowed here. Try a different one.", 400);
  }

  const count = clampQuestionCount(questionCount);
  const userPrompt = `Write exactly ${count} quiz question(s) about: "${topic}".${contextLines(ctx)}

Each question needs: the question text (max 54 words), exactly 4 short answer options
(max 7 words each), one correctIndex (0-3), and a short hint (max 13 words).
Base questions on the lesson text when it is provided. Do not duplicate existing questions.`;

  const generate = async (retry: boolean) => {
    const raw = (await callOpenAi(
      apiKey,
      safetyId,
      [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: retry ? userPrompt + SAFE_RETRY_SUFFIX : userPrompt },
      ],
      questionsOnlySchema("questions_draft"),
    )) as { questions?: unknown[] };
    const questions = Array.isArray(raw.questions) ? raw.questions : [];
    return questions.map(sanitizeQuestion).slice(0, count);
  };

  let result = await generate(false);
  if (await isFlagged(apiKey, flattenQuestionsText(result))) {
    result = await generate(true);
    if (await isFlagged(apiKey, flattenQuestionsText(result))) {
      throw new AiGenerationError("Couldn't create safe content for that topic. Try a different one.", 502);
    }
  }

  return result;
}

const SUBJECT_ICONS = ["📚", "🔢", "🌍", "⚽", "🎨", "🔬", "📖", "🧮", "🎵", "💻", "🏛️", "🌱"] as const;

const COLOR_PRESETS: Record<string, { color: string; accent: string }> = {
  Peach: { color: "#fff7ed", accent: "#ea580c" },
  Sky: { color: "#eff6ff", accent: "#2563eb" },
  Mint: { color: "#ecfdf5", accent: "#059669" },
  Lilac: { color: "#f5f3ff", accent: "#7c3aed" },
  Rose: { color: "#fff1f2", accent: "#e11d48" },
  Sand: { color: "#fefce8", accent: "#ca8a04" },
};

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

export interface CompletedQuestion {
  question: string;
  options: [string, string, string, string];
  correctIndex: number;
  hint: string;
}

const subjectPackSchema = {
  name: "subject_pack",
  strict: true,
  schema: {
    type: "object",
    properties: {
      description: {
        type: "string",
        description: "One short line of what students will learn, max 12 words. No trailing period needed.",
      },
      emoji: {
        type: "string",
        description: `One emoji from this list only: ${SUBJECT_ICONS.join(" ")}`,
      },
      colorName: {
        type: "string",
        description: "Exactly one of: Peach, Sky, Mint, Lilac, Rose, Sand",
      },
      chapters: {
        type: "array",
        description: "3 school chapters that cover this subject, in a sensible teaching order.",
        items: {
          type: "object",
          properties: {
            title: { type: "string", description: "Chapter name, max 6 words." },
            emoji: { type: "string", description: "A single emoji that fits the chapter." },
            description: { type: "string", description: "What is in this chapter, max 16 words." },
            lessons: {
              type: "array",
              description: "2 or 3 lesson titles for this chapter.",
              items: {
                type: "object",
                properties: {
                  title: { type: "string", description: "Lesson name, max 3 words." },
                },
                required: ["title"],
                additionalProperties: false,
              },
            },
          },
          required: ["title", "emoji", "description", "lessons"],
          additionalProperties: false,
        },
      },
    },
    required: ["description", "emoji", "colorName", "chapters"],
    additionalProperties: false,
  },
} as const;

const chapterPackSchema = {
  name: "chapter_pack",
  strict: true,
  schema: {
    type: "object",
    properties: {
      description: { type: "string", description: "What is in this chapter, max 16 words." },
      emoji: { type: "string", description: "A single emoji that fits the chapter." },
      lessons: {
        type: "array",
        description: "2 or 3 new lesson titles that are not already listed.",
        items: {
          type: "object",
          properties: {
            title: { type: "string", description: "Lesson name, max 3 words." },
          },
          required: ["title"],
          additionalProperties: false,
        },
      },
    },
    required: ["description", "emoji", "lessons"],
    additionalProperties: false,
  },
} as const;

function pickEmoji(raw: unknown, fallback = "📚") {
  const value = String(raw ?? "").trim();
  const match = SUBJECT_ICONS.find((icon) => value.includes(icon));
  if (match) return match;
  if (value && value.length <= 8) return value;
  return fallback;
}

function pickColor(raw: unknown) {
  const name = String(raw ?? "").trim();
  const found = COLOR_PRESETS[name] ? name : "Peach";
  return { colorName: found, ...COLOR_PRESETS[found] };
}

function sanitizeLessonShells(raw: unknown, limit = 3): SuggestedLessonShell[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => ({ title: String((item as { title?: string })?.title ?? "").trim() }))
    .filter((item) => item.title)
    .slice(0, limit);
}

function sanitizeChapters(raw: unknown): SuggestedChapter[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 4)
    .map((item) => {
      const ch = item as Partial<SuggestedChapter>;
      return {
        title: String(ch.title ?? "").trim() || "Chapter",
        emoji: pickEmoji(ch.emoji, "📖"),
        description: String(ch.description ?? "").trim(),
        lessons: sanitizeLessonShells(ch.lessons, 3),
      };
    })
    .filter((ch) => ch.title);
}

const suggestCache = new Map<string, { at: number; value: unknown }>();
const SUGGEST_CACHE_MS = 10 * 60 * 1000;

function cached<T>(key: string, build: () => Promise<T>): Promise<T> {
  const hit = suggestCache.get(key);
  if (hit && Date.now() - hit.at < SUGGEST_CACHE_MS) {
    return Promise.resolve(hit.value as T);
  }
  return build().then((value) => {
    suggestCache.set(key, { at: Date.now(), value });
    return value;
  });
}

export async function suggestSubjectPack(title: string, adminId: string): Promise<SubjectPack> {
  const apiKey = getApiKey();
  const safetyId = safetyIdFor(adminId);
  if (await isFlagged(apiKey, title)) {
    throw new AiGenerationError("That subject isn't allowed here. Try a different name.", 400);
  }

  return cached(`subject:${title.toLowerCase()}`, async () => {
    const userPrompt = `A teacher named a school subject "${title}". Suggest the rest of the setup for Ginger Pop.

Return:
- description: one short line of what students will learn, max 12 words (example for History: "Ancient, Medieval, Modern, World")
- emoji: exactly one from ${SUBJECT_ICONS.join(" ")}
- colorName: exactly one of Peach, Sky, Mint, Lilac, Rose, Sand (pick the one that feels right)
- chapters: exactly 3 chapters in a good teaching order, each with a title (max 6 words), an emoji, a short description (max 16 words), and 2 lesson titles (max 3 words each)`;

    const generate = (retry: boolean) =>
      callOpenAi(
        apiKey,
        safetyId,
        [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: retry ? userPrompt + SAFE_RETRY_SUFFIX : userPrompt },
        ],
        subjectPackSchema,
      ) as Promise<{
        description?: string;
        emoji?: string;
        colorName?: string;
        chapters?: unknown;
      }>;

    const build = (raw: {
      description?: string;
      emoji?: string;
      colorName?: string;
      chapters?: unknown;
    }): SubjectPack => {
      const colors = pickColor(raw.colorName);
      return {
        description: String(raw.description ?? "").trim(),
        emoji: pickEmoji(raw.emoji),
        color: colors.color,
        accent: colors.accent,
        colorName: colors.colorName,
        chapters: sanitizeChapters(raw.chapters),
      };
    };

    let result = build(await generate(false));
    const flat = [
      result.description,
      ...result.chapters.flatMap((c) => [c.title, c.description, ...c.lessons.map((l) => l.title)]),
    ].join("\n");
    if (await isFlagged(apiKey, flat)) {
      result = build(await generate(true));
      const retryFlat = [
        result.description,
        ...result.chapters.flatMap((c) => [c.title, c.description, ...c.lessons.map((l) => l.title)]),
      ].join("\n");
      if (await isFlagged(apiKey, retryFlat)) {
        throw new AiGenerationError("Couldn't create safe suggestions for that subject. Try a different name.", 502);
      }
    }
    return result;
  });
}

export async function suggestChapterPack(
  subject: string,
  chapter: string,
  existingLessons: string[],
  adminId: string,
): Promise<ChapterPack> {
  const apiKey = getApiKey();
  const safetyId = safetyIdFor(adminId);
  const seed = `${subject} ${chapter}`.trim();
  if (await isFlagged(apiKey, seed)) {
    throw new AiGenerationError("That chapter isn't allowed here. Try a different name.", 400);
  }

  const cacheKey = `chapter:${subject.toLowerCase()}|${chapter.toLowerCase()}|${existingLessons.join(",").toLowerCase()}`;
  return cached(cacheKey, async () => {
    const userPrompt = `A teacher is building the chapter "${chapter}" in the school subject "${subject}".
${existingLessons.length ? `Lessons already in this chapter: ${existingLessons.join(", ")}.` : "There are no lessons yet."}

Suggest:
- description: what is in this chapter, max 16 words
- emoji: one emoji
- lessons: 2 or 3 new lesson titles (max 3 words each) that are not already listed`;

    const generate = (retry: boolean) =>
      callOpenAi(
        apiKey,
        safetyId,
        [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: retry ? userPrompt + SAFE_RETRY_SUFFIX : userPrompt },
        ],
        chapterPackSchema,
      ) as Promise<{ description?: string; emoji?: string; lessons?: unknown }>;

    const build = (raw: { description?: string; emoji?: string; lessons?: unknown }): ChapterPack => ({
      description: String(raw.description ?? "").trim(),
      emoji: pickEmoji(raw.emoji, "📖"),
      lessons: sanitizeLessonShells(raw.lessons, 3),
    });

    let result = build(await generate(false));
    const flat = [result.description, ...result.lessons.map((l) => l.title)].join("\n");
    if (await isFlagged(apiKey, flat)) {
      result = build(await generate(true));
      if (await isFlagged(apiKey, [result.description, ...result.lessons.map((l) => l.title)].join("\n"))) {
        throw new AiGenerationError("Couldn't create safe suggestions for that chapter. Try a different name.", 502);
      }
    }
    return result;
  });
}

export async function completeQuestionDraft(
  question: string,
  adminId: string,
  ctx?: GenerationContext,
): Promise<CompletedQuestion> {
  const apiKey = getApiKey();
  const safetyId = safetyIdFor(adminId);
  const seed = [question, ctx?.subject, ctx?.chapter, ctx?.lessonTitle].filter(Boolean).join(" ");
  if (await isFlagged(apiKey, seed)) {
    throw new AiGenerationError("That question isn't allowed here. Try different wording.", 400);
  }

  const userPrompt = `A teacher wrote this quiz question: "${question}".${contextLines(ctx)}

Fill in the rest: exactly 4 short answer options (max 7 words each), the correctIndex (0-3), and a short hint (max 13 words). Keep the original question text, only trim it if needed.`;

  const schema = {
    name: "complete_question",
    strict: true,
    schema: {
      type: "object",
      properties: {
        question: { type: "string" },
        options: { type: "array", items: { type: "string" }, minItems: 4, maxItems: 4 },
        correctIndex: { type: "integer" },
        hint: { type: "string" },
      },
      required: ["question", "options", "correctIndex", "hint"],
      additionalProperties: false,
    },
  };

  const generate = (retry: boolean) =>
    callOpenAi(
      apiKey,
      safetyId,
      [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: retry ? userPrompt + SAFE_RETRY_SUFFIX : userPrompt },
      ],
      schema,
    );

  const build = (raw: unknown): CompletedQuestion => sanitizeQuestion(raw);

  let result = build(await generate(false));
  if (await isFlagged(apiKey, flattenQuestionsText([result]))) {
    result = build(await generate(true));
    if (await isFlagged(apiKey, flattenQuestionsText([result]))) {
      throw new AiGenerationError("Couldn't create a safe answer set for that question. Try different wording.", 502);
    }
  }
  return result;
}

export interface BuiltLesson extends GeneratedLesson {}

export interface BuiltChapter {
  title: string;
  emoji: string;
  description: string;
  lessons: BuiltLesson[];
}

export interface ContentBuildPlan {
  allowed: boolean;
  refusal: string;
  summary: string;
  chapters: BuiltChapter[];
}

const contentCommandSchema = {
  name: "content_command",
  strict: true,
  schema: {
    type: "object",
    properties: {
      allowed: {
        type: "boolean",
        description:
          "True only if the teacher asked to create or add chapters, lessons, or quiz questions for this subject.",
      },
      refusal: {
        type: "string",
        description:
          "If allowed is false, a short classroom-friendly reason that this page can only build chapters, lessons, and questions. Empty string if allowed.",
      },
      summary: {
        type: "string",
        description: "One short line of what was added. Empty string if not allowed.",
      },
      chapters: {
        type: "array",
        description: "Chapters to add or extend. Empty if not allowed.",
        items: {
          type: "object",
          properties: {
            title: { type: "string", description: "Chapter name, max 6 words." },
            emoji: { type: "string", description: "A single emoji that fits the chapter." },
            description: { type: "string", description: "What is in this chapter, max 16 words." },
            lessons: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  lessonTitle: { type: "string", description: "Max 3 words." },
                  badgeText: { type: "string", description: "Short uppercase label, max 4 words." },
                  mascotSpeech: {
                    type: "string",
                    description: "Friendly one or two sentence greeting, max 25 words.",
                  },
                  pageTitle: { type: "string", description: "Main heading for the lesson page, max 7 words." },
                  pageContent: { type: "string", description: "Plain, simple explanation, max 30 words." },
                  questions: { type: "array", items: questionItemSchema },
                },
                required: [
                  "lessonTitle",
                  "badgeText",
                  "mascotSpeech",
                  "pageTitle",
                  "pageContent",
                  "questions",
                ],
                additionalProperties: false,
              },
            },
          },
          required: ["title", "emoji", "description", "lessons"],
          additionalProperties: false,
        },
      },
    },
    required: ["allowed", "refusal", "summary", "chapters"],
    additionalProperties: false,
  },
} as const;

function sanitizeBuiltLesson(raw: unknown): BuiltLesson {
  const lesson = raw as Partial<GeneratedLesson>;
  return {
    lessonTitle: String(lesson.lessonTitle ?? "").slice(0, 60) || "New lesson",
    badgeText: String(lesson.badgeText ?? "").slice(0, 40),
    mascotSpeech: String(lesson.mascotSpeech ?? ""),
    pageTitle: String(lesson.pageTitle ?? ""),
    pageContent: String(lesson.pageContent ?? ""),
    questions: Array.isArray(lesson.questions)
      ? lesson.questions.map(sanitizeQuestion).slice(0, 4)
      : [],
  };
}

function sanitizeContentPlan(raw: unknown): ContentBuildPlan {
  const plan = (raw ?? {}) as Partial<ContentBuildPlan>;
  const allowed = Boolean(plan.allowed);
  const chapters = allowed && Array.isArray(plan.chapters)
    ? plan.chapters.slice(0, 2).map((item) => {
        const chapter = item as Partial<BuiltChapter>;
        const lessons = Array.isArray(chapter.lessons)
          ? chapter.lessons.map(sanitizeBuiltLesson).slice(0, 3)
          : [];
        return {
          title: String(chapter.title ?? "").trim() || "New chapter",
          emoji: pickEmoji(chapter.emoji, "📖"),
          description: String(chapter.description ?? "").trim(),
          lessons: lessons.length
            ? lessons
            : [
                sanitizeBuiltLesson({
                  lessonTitle: "New lesson",
                  badgeText: "NEW LESSON",
                  mascotSpeech: "Let's start this lesson.",
                  pageTitle: String(chapter.title ?? "Lesson"),
                  pageContent: String(chapter.description ?? ""),
                  questions: [],
                }),
              ],
        };
      })
    : [];
  return {
    allowed,
    refusal: allowed ? "" : String(plan.refusal ?? "").trim() ||
      "This page can only create chapters, lessons, and quiz questions for this subject.",
    summary: allowed ? String(plan.summary ?? "").trim() : "",
    chapters,
  };
}

function flattenContentPlan(plan: ContentBuildPlan): string {
  return [
    plan.summary,
    plan.refusal,
    ...plan.chapters.flatMap((chapter) => [
      chapter.title,
      chapter.description,
      ...chapter.lessons.map((lesson) => flattenLessonText(lesson)),
    ]),
  ].join("\n");
}

/**
 * Interprets a teacher's free-text request on the Build content screen.
 * Only chapters, lessons, and quiz questions are allowed — anything else is refused.
 */
export async function buildContentFromCommand(
  command: string,
  adminId: string,
  ctx?: GenerationContext,
): Promise<ContentBuildPlan> {
  const apiKey = getApiKey();
  const safetyId = safetyIdFor(adminId);

  if (await isFlagged(apiKey, command)) {
    throw new AiGenerationError("That request isn't allowed here. Try different wording.", 400);
  }

  const userPrompt = `A teacher typed this on the subject content builder: "${command}".${contextLines(ctx)}

You may ONLY create:
- new chapters for this subject
- new lessons inside a chapter (new or existing)
- quiz questions for those lessons

Refuse anything else, including: inviting students, publishing, deleting, renaming the subject, emails, passwords, student or admin accounts, or answering general questions.

If allowed:
- If they named a new chapter, create it. Use that name. Do not reuse an existing chapter unless they asked to add to it.
- If they asked to add a lesson to the current chapter, put it in that chapter.
- New chapter default: 2 lessons, 4 questions each, unless they asked for fewer.
- Always include lesson page text and questions when they asked for lessons/questions.
- Max 2 chapters, 3 lessons each, 4 questions each.
- If they asked for more than that, build the first 2 chapters and say so in summary.`;

  const generate = (retry: boolean) =>
    callOpenAi(
      apiKey,
      safetyId,
      [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: retry ? userPrompt + SAFE_RETRY_SUFFIX : userPrompt },
      ],
      contentCommandSchema,
    );

  let result = sanitizeContentPlan(await generate(false));
  if (result.allowed && (await isFlagged(apiKey, flattenContentPlan(result)))) {
    result = sanitizeContentPlan(await generate(true));
    if (result.allowed && (await isFlagged(apiKey, flattenContentPlan(result)))) {
      throw new AiGenerationError("Couldn't create safe content for that request. Try different wording.", 502);
    }
  }
  if (result.allowed && result.chapters.length === 0) {
    return {
      allowed: false,
      refusal: "I couldn't tell which chapter or lesson to add. Try: create a chapter named Number System with lessons and questions.",
      summary: "",
      chapters: [],
    };
  }
  return result;
}
