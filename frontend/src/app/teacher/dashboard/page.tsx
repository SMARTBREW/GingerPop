"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AdminShell } from "@/components/layout/AdminShell";
import { PaginatedList } from "@/components/ui/PaginatedList";
import { Button } from "@/components/ui/Button";
import { AiCopilotCard, AiUseButton, useDebouncedValue } from "@/components/admin/AiCopilot";
import { AiGenerateError, storeAiOutline, suggestSubjectPack, type SubjectPack } from "@/lib/ai-generate";

interface CourseSummary {
  id: string;
  title: string;
  description?: string;
  published: boolean;
  lessonCount: number;
  quizCount: number;
  updatedAt: string;
}

interface TeacherSession {
  id: string;
  name: string;
  email: string;
  role: string;
}

interface StandaloneQuizSummary {
  id: string;
  title: string;
  description?: string;
  questionCount: number;
  referenceCourseTitle?: string;
  referenceLessonTitle?: string;
}

export default function TeacherDashboardPage() {
  const router = useRouter();
  const [teacher, setTeacher] = useState<TeacherSession | null>(null);
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [standaloneQuizzes, setStandaloneQuizzes] = useState<StandaloneQuizSummary[]>([]);
  const [creating, setCreating] = useState(false);
  const [creatingQuiz, setCreatingQuiz] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newQuizTitle, setNewQuizTitle] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [subjectPack, setSubjectPack] = useState<SubjectPack | null>(null);
  const [packLoading, setPackLoading] = useState(false);
  const [packError, setPackError] = useState<string | null>(null);
  const [creatingWithAi, setCreatingWithAi] = useState(false);
  const debouncedTitle = useDebouncedValue(newTitle.trim(), 700);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const meRes = await fetch("/api/auth/me", { credentials: "include" });
        const meData = await meRes.json();
        if (!meRes.ok || !meData.admin) {
          window.location.href = "/login/teacher";
          return;
        }
        if (cancelled) return;
        setTeacher(meData.admin);

        const coursesRes = await fetch("/api/courses", { credentials: "include" });
        const coursesData = await coursesRes.json();
        if (!coursesRes.ok) throw new Error(coursesData.error ?? "Failed to load courses");
        if (!cancelled) setCourses(coursesData.courses ?? []);

        const quizzesRes = await fetch("/api/quizzes", { credentials: "include" });
        const quizzesData = await quizzesRes.json();
        if (!quizzesRes.ok) throw new Error(quizzesData.error ?? "Failed to load quizzes");
        if (!cancelled) setStandaloneQuizzes(quizzesData.quizzes ?? []);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Something went wrong");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (debouncedTitle.length < 3) {
      setSubjectPack(null);
      setPackError(null);
      setPackLoading(false);
      return;
    }
    let cancelled = false;
    setPackLoading(true);
    setPackError(null);
    suggestSubjectPack(debouncedTitle)
      .then((pack) => {
        if (!cancelled) setSubjectPack(pack);
      })
      .catch((err) => {
        if (cancelled) return;
        setSubjectPack(null);
        setPackError(err instanceof AiGenerateError ? err.message : "Couldn't suggest the rest. Try again.");
      })
      .finally(() => {
        if (!cancelled) setPackLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedTitle]);

  const stats = useMemo(() => {
    const published = courses.filter((c) => c.published).length;
    const lessons = courses.reduce((s, c) => s + c.lessonCount, 0);
    const questions = courses.reduce((s, c) => s + c.quizCount, 0);
    return { published, lessons, questions, total: courses.length };
  }, [courses]);

  const createSubject = async (withAi: boolean) => {
    if (!newTitle.trim()) return;
    if (withAi) setCreatingWithAi(true);
    else setCreating(true);
    setError("");

    try {
      const res = await fetch("/api/courses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          title: newTitle.trim(),
          description: withAi ? subjectPack?.description : undefined,
          emoji: withAi ? subjectPack?.emoji : undefined,
          color: withAi ? subjectPack?.color : undefined,
          accent: withAi ? subjectPack?.accent : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to create course");
      if (withAi && subjectPack && data.course?.id) {
        storeAiOutline(data.course.id, subjectPack);
      }
      router.push(`/admin/courses/${data.course.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create course");
      setCreating(false);
      setCreatingWithAi(false);
    }
  };

  const handleCreateQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newQuizTitle.trim()) return;
    setCreatingQuiz(true);
    setError("");
    try {
      const res = await fetch("/api/quizzes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ title: newQuizTitle }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to create standalone quiz");
      router.push(`/admin/quizzes/${data.quiz.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create standalone quiz");
      setCreatingQuiz(false);
    }
  };

  const firstName = teacher?.name?.split(" ")[0] ?? "Teacher";

  const handleDeleteSubject = async (course: CourseSummary) => {
    const ok = window.confirm(
      `Delete subject “${course.title}”?\n\nThis permanently removes its lessons, quizzes, and all invite links. This cannot be undone.`,
    );
    if (!ok) return;

    setError("");
    try {
      const res = await fetch(`/api/courses/${course.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Failed to delete subject");
      setCourses((prev) => prev.filter((c) => c.id !== course.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete subject");
    }
  };

  const handleDeleteQuiz = async (quiz: StandaloneQuizSummary) => {
    const ok = window.confirm(
      `Delete standalone quiz “${quiz.title}”? This also removes its share links and cannot be undone.`,
    );
    if (!ok) return;
    const res = await fetch(`/api/quizzes/${quiz.id}`, {
      method: "DELETE",
      credentials: "include",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error ?? "Failed to delete standalone quiz");
      return;
    }
    setStandaloneQuizzes((current) => current.filter((item) => item.id !== quiz.id));
  };

  return (
    <AdminShell>
      {loading ? (
        <p className="game-font text-lg font-bold text-[var(--kid-muted)]">Loading dashboard…</p>
      ) : (
        <>
          <section className="kid-card dashboard-hero mb-8 overflow-hidden p-6 sm:p-8">
            <p className="kid-pill status-pill status-pill--warning mb-3">Teacher dashboard</p>
            <h1 className="game-font text-3xl font-bold text-[var(--kid-text)] sm:text-4xl">
              Hi {firstName}! 👋
            </h1>
            <p className="mt-2 max-w-xl text-base font-semibold text-[var(--kid-muted)]">
              Tell AI the subject name. It sets up chapters, lessons, and quizzes for you to review.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Button href="#create-course" variant="primary" size="sm">
                ✨ Start with AI →
              </Button>
            </div>
          </section>

          <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="kid-card p-5 text-center">
              <p className="text-xs font-extrabold uppercase tracking-wide text-[var(--kid-muted)]">Subjects</p>
              <p className="game-font mt-1 text-3xl font-bold stat-value--primary">{stats.total}</p>
            </div>
            <div className="kid-card p-5 text-center">
              <p className="text-xs font-extrabold uppercase tracking-wide text-[var(--kid-muted)]">Ready for students</p>
              <p className="game-font mt-1 text-3xl font-bold stat-value--success">{stats.published}</p>
            </div>
            <div className="kid-card p-5 text-center">
              <p className="text-xs font-extrabold uppercase tracking-wide text-[var(--kid-muted)]">Lessons</p>
              <p className="game-font mt-1 text-3xl font-bold text-[var(--kid-purple)]">{stats.lessons}</p>
            </div>
            <div className="kid-card p-5 text-center">
              <p className="text-xs font-extrabold uppercase tracking-wide text-[var(--kid-muted)]">Questions</p>
              <p className="game-font mt-1 text-3xl font-bold stat-value--warning">{stats.questions}</p>
            </div>
          </div>

          <section id="create-course" className="mb-8">
            <AiCopilotCard
              lead
              title="✨ Start with AI"
              hint="Type a subject — or tap one below. AI fills the description, icon, chapters, and lesson names."
              loading={packLoading}
              error={packError}
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void createSubject(Boolean(subjectPack));
                }}
                className="flex flex-col gap-3 sm:flex-row sm:items-end"
              >
                <label className="block flex-1">
                  <span className="mb-1.5 block text-sm font-bold text-[var(--kid-text)]">Subject name</span>
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    required
                    placeholder="e.g. Maths"
                    className="theme-input"
                  />
                </label>
                <Button
                  type="submit"
                  disabled={creating || creatingWithAi || !newTitle.trim()}
                  variant="primary"
                  size="sm"
                  className="shrink-0"
                >
                  {creating || creatingWithAi
                    ? "Creating…"
                    : subjectPack
                      ? "✨ Create with AI"
                      : "Create subject"}
                </Button>
              </form>
              <div className="flex flex-wrap gap-2">
                {["Maths", "History", "Science", "English", "Geography"].map((name) => (
                  <AiUseButton key={name} label={name} onClick={() => setNewTitle(name)} />
                ))}
              </div>
              {subjectPack && (
                <div className="rounded-xl border border-[#ddd6fe] bg-white/80 p-3">
                  <p className="text-sm font-bold text-[var(--kid-text)]">
                    {subjectPack.emoji} {subjectPack.description || newTitle}
                  </p>
                  {subjectPack.chapters.length > 0 && (
                    <p className="mt-1 text-xs font-semibold text-[var(--kid-muted)]">
                      Chapters: {subjectPack.chapters.map((ch) => `${ch.emoji} ${ch.title}`).join(" · ")}
                    </p>
                  )}
                </div>
              )}
            </AiCopilotCard>
            <details className="mt-6">
              <summary className="cursor-pointer text-sm font-bold text-[var(--kid-purple)]">
                Or create a quick quiz only (advanced)
              </summary>
              <div className="mt-4 border-t border-[var(--border)] pt-4">
            <h3 className="game-font text-xl font-bold text-[var(--kid-text)]">
              Quick quiz
            </h3>
            <p className="mt-1 text-sm font-semibold text-[var(--kid-muted)]">
              A quiz without a full subject — for practice or sharing on its own.
            </p>
            <form onSubmit={handleCreateQuiz} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
              <label className="block flex-1">
                <span className="mb-1.5 block text-sm font-bold text-[var(--kid-text)]">Quiz name</span>
                <input
                  value={newQuizTitle}
                  onChange={(e) => setNewQuizTitle(e.target.value)}
                  required
                  placeholder="e.g. Comparing Numbers Check"
                  className="theme-input"
                />
              </label>
              <Button type="submit" disabled={creatingQuiz} variant="secondary" size="sm" className="shrink-0">
                {creatingQuiz ? "Creating..." : "Create quick quiz"}
              </Button>
            </form>
              </div>
            </details>
          </section>

          <section id="all-courses">
            <div className="mb-4">
              <h2 className="game-font text-2xl font-bold text-[var(--kid-text)]">Your subjects</h2>
              <p className="mt-1 text-sm font-semibold text-[var(--kid-muted)]">
                Open a subject to edit chapters and lessons
              </p>
            </div>

            {error && (
              <div className="status-banner status-banner--error mb-6 px-4 py-3 text-sm font-semibold">
                {error}
              </div>
            )}

            {!error && courses.length === 0 && (
              <div className="kid-card p-8 text-center sm:p-10">
                <p className="text-5xl" aria-hidden>
                  📚
                </p>
                <p className="game-font mt-4 text-2xl font-bold text-[var(--kid-text)]">No subjects yet</p>
                <p className="mx-auto mt-2 max-w-md text-sm font-semibold text-[var(--kid-muted)]">
                  Create your first subject above to publish lessons on Subjects & Play.
                </p>
                <Button href="#create-course" variant="primary" className="mt-6">
                  Create a subject
                </Button>
              </div>
            )}

            <PaginatedList
              items={courses}
              pageSize={5}
              keyExtractor={(course) => course.id}
              renderItem={(course) => (
                <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:p-5">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span className="hidden text-2xl sm:inline" aria-hidden>
                      🗺️
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`kid-pill !text-xs ${
                            course.published ? "status-pill--success" : "status-pill--warning"
                          } status-pill`}
                        >
                          {course.published ? "Ready" : "Draft"}
                        </span>
                        <p className="text-sm font-extrabold text-[var(--kid-purple)]">
                          {course.lessonCount} lessons · {course.quizCount} questions
                        </p>
                      </div>
                      <h3 className="game-font mt-1.5 text-lg font-bold text-[var(--kid-text)] sm:text-xl">
                        {course.title}
                      </h3>
                      {course.description && (
                        <p className="mt-1 line-clamp-2 text-sm font-semibold text-[var(--kid-muted)]">
                          {course.description}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
                    <Button href={`/admin/courses/${course.id}`} variant="primary" size="sm">
                      Edit subject →
                    </Button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSubject(course)}
                      className="danger-btn"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              )}
            />
          </section>

          <section className="mt-10" id="standalone-quizzes">
            <div className="mb-4">
              <h2 className="game-font text-2xl font-bold text-[var(--kid-text)]">
                Standalone quizzes
              </h2>
              <p className="mt-1 text-sm font-semibold text-[var(--kid-muted)]">
                Independent quizzes that can reference a lesson and be shared directly
              </p>
            </div>
            <PaginatedList
              items={standaloneQuizzes}
              pageSize={5}
              keyExtractor={(quiz) => quiz.id}
              empty={
                <div className="kid-card p-8 text-center">
                  <p className="text-4xl">🎯</p>
                  <p className="game-font mt-3 text-xl font-bold">No standalone quizzes yet</p>
                </div>
              }
              renderItem={(quiz) => (
                <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="kid-pill bg-[#ede9fe] text-[#5b21b6]">Standalone quiz</span>
                      <span className="text-sm font-bold text-[var(--kid-muted)]">
                        {quiz.questionCount} question{quiz.questionCount === 1 ? "" : "s"}
                      </span>
                    </div>
                    <h3 className="game-font mt-2 text-xl font-bold">{quiz.title}</h3>
                    {quiz.referenceLessonTitle && (
                      <p className="mt-1 text-sm font-semibold text-[var(--kid-muted)]">
                        Reference: {quiz.referenceCourseTitle} → {quiz.referenceLessonTitle}
                      </p>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Button href={`/admin/quizzes/${quiz.id}`} variant="primary" size="sm">
                      Edit & share →
                    </Button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteQuiz(quiz)}
                      className="rounded-full border-2 border-red-200 bg-red-50 px-4 py-2 text-sm font-extrabold text-red-700"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              )}
            />
          </section>
        </>
      )}
    </AdminShell>
  );
}
