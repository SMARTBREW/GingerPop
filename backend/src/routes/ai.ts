import { Router, Request, Response } from "express";
import { requireAdmin, sendAuthError } from "@/lib/permissions";
import { jsonError, jsonOk } from "@/lib/api";
import {
  AiGenerationError,
  buildContentFromCommand,
  completeQuestionDraft,
  generateLessonDraft,
  generateQuestionsDraft,
  resolveTopic,
  suggestChapterPack,
  suggestSubjectPack,
  type GenerationContext,
} from "@/lib/ai";

const router = Router();

/**
 * In-memory per-admin rate limit so one account can't rack up unbounded OpenAI cost
 * (e.g. a buggy client retry loop, or a leaked session). Resets on server restart —
 * fine for this app's scale; move to a shared store if this ever runs multi-instance.
 */
const MAX_GENERATIONS_PER_WINDOW = 40;
const WINDOW_MS = 60 * 60 * 1000;
const generationLog = new Map<string, number[]>();

function isRateLimited(adminId: string): boolean {
  const now = Date.now();
  const timestamps = (generationLog.get(adminId) ?? []).filter((t) => now - t < WINDOW_MS);
  if (timestamps.length >= MAX_GENERATIONS_PER_WINDOW) {
    generationLog.set(adminId, timestamps);
    return true;
  }
  timestamps.push(now);
  generationLog.set(adminId, timestamps);
  return false;
}

function readSeed(value: unknown, label: string, res: Response, max = 200): string | null {
  const seed = String(value ?? "").trim();
  if (!seed) {
    jsonError(res, `Type a ${label} first.`, 400);
    return null;
  }
  if (seed.length > max) {
    jsonError(res, `That ${label} is a bit long — try something shorter.`, 400);
    return null;
  }
  return seed;
}

function readContext(body: Record<string, unknown> | undefined): GenerationContext {
  const existingLessons = Array.isArray(body?.existingLessons)
    ? body.existingLessons.map((item) => String(item ?? "").trim()).filter(Boolean).slice(0, 20)
    : undefined;
  const existingChapters = Array.isArray(body?.existingChapters)
    ? body.existingChapters.map((item) => String(item ?? "").trim()).filter(Boolean).slice(0, 20)
    : undefined;
  return {
    subject: String(body?.subject ?? "").trim() || undefined,
    chapter: String(body?.chapter ?? "").trim() || undefined,
    lessonTitle: String(body?.lessonTitle ?? "").trim() || undefined,
    lessonContent: String(body?.lessonContent ?? "").trim() || undefined,
    existingLessons,
    existingChapters,
  };
}

function handleAiError(res: Response, err: unknown, fallback: string) {
  if (err instanceof AiGenerationError) return jsonError(res, err.message, err.status);
  return jsonError(res, fallback, 500);
}

async function requireAiAdmin(req: Request, res: Response) {
  const auth = await requireAdmin(req);
  if ("error" in auth) {
    sendAuthError(res, auth);
    return null;
  }
  if (isRateLimited(auth.admin.id)) {
    jsonError(res, "You've hit the AI generation limit for now. Try again in a bit.", 429);
    return null;
  }
  return auth.admin;
}

router.post("/suggest-subject", async (req: Request, res: Response) => {
  const admin = await requireAiAdmin(req, res);
  if (!admin) return;

  const title = readSeed(req.body?.title ?? req.body?.topic, "subject name", res);
  if (!title) return;

  try {
    const pack = await suggestSubjectPack(title, admin.id);
    return jsonOk(res, { pack });
  } catch (err) {
    return handleAiError(res, err, "Something went wrong suggesting that subject. Try again.");
  }
});

router.post("/suggest-chapter", async (req: Request, res: Response) => {
  const admin = await requireAiAdmin(req, res);
  if (!admin) return;

  const ctx = readContext(req.body);
  const chapter = readSeed(req.body?.chapter ?? req.body?.title, "chapter name", res);
  if (!chapter) return;
  const subject = String(ctx.subject ?? "").trim() || "this subject";

  try {
    const pack = await suggestChapterPack(subject, chapter, ctx.existingLessons ?? [], admin.id);
    return jsonOk(res, { pack });
  } catch (err) {
    return handleAiError(res, err, "Something went wrong suggesting that chapter. Try again.");
  }
});

router.post("/generate-lesson", async (req: Request, res: Response) => {
  const admin = await requireAiAdmin(req, res);
  if (!admin) return;

  const ctx = readContext(req.body);
  const topic = resolveTopic(req.body?.topic, ctx);
  if (!topic) {
    return jsonError(res, "Type a topic first — or name the subject, chapter, or lesson.", 400);
  }
  if (topic.length > 240) {
    return jsonError(res, "That topic is a bit long — try something shorter.", 400);
  }

  try {
    const draft = await generateLessonDraft(topic, req.body?.questionCount, admin.id, ctx);
    return jsonOk(res, { draft });
  } catch (err) {
    return handleAiError(res, err, "Something went wrong generating that lesson. Try again.");
  }
});

router.post("/generate-questions", async (req: Request, res: Response) => {
  const admin = await requireAiAdmin(req, res);
  if (!admin) return;

  const ctx = readContext(req.body);
  const topic = resolveTopic(req.body?.topic, ctx);
  if (!topic) {
    return jsonError(res, "Type a topic first — or name the subject, chapter, or lesson.", 400);
  }
  if (topic.length > 240) {
    return jsonError(res, "That topic is a bit long — try something shorter.", 400);
  }

  try {
    const questions = await generateQuestionsDraft(topic, req.body?.questionCount, admin.id, ctx);
    return jsonOk(res, { questions });
  } catch (err) {
    return handleAiError(res, err, "Something went wrong generating those questions. Try again.");
  }
});

router.post("/complete-question", async (req: Request, res: Response) => {
  const admin = await requireAiAdmin(req, res);
  if (!admin) return;

  const question = readSeed(req.body?.question, "question", res, 400);
  if (!question) return;
  const ctx = readContext(req.body);

  try {
    const completed = await completeQuestionDraft(question, admin.id, ctx);
    return jsonOk(res, { question: completed });
  } catch (err) {
    return handleAiError(res, err, "Something went wrong filling in those answers. Try again.");
  }
});

router.post("/build-content", async (req: Request, res: Response) => {
  const admin = await requireAiAdmin(req, res);
  if (!admin) return;

  const command = readSeed(req.body?.command ?? req.body?.prompt, "request", res, 400);
  if (!command) return;
  const ctx = readContext(req.body);

  try {
    const plan = await buildContentFromCommand(command, admin.id, ctx);
    return jsonOk(res, { plan });
  } catch (err) {
    return handleAiError(res, err, "Something went wrong building that. Try again.");
  }
});

export default router;
