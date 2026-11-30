"use client";

import { useEffect, useState } from "react";
import { Card, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Spinner } from "@/components/ui/Spinner";

interface QuestionStat {
  id: string;
  question: string;
  lessonTitle: string | null;
  topicTitle: string | null;
  attempts: number;
  correctRate: number | null;
  weak: boolean;
}

interface AnalyticsData {
  totals: {
    invited: number;
    completed: number;
    started: number;
    notStarted: number;
    completionRate: number;
  };
  averageScorePercent: number | null;
  scoreDistribution: { label: string; count: number }[];
  questions: QuestionStat[];
}

function StatBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-gray-200 bg-gray-50 p-3 text-center">
      <p className="text-2xl font-bold text-gray-900">{value}</p>
      <p className="mt-1 text-xs font-medium uppercase tracking-wide text-gray-500">{label}</p>
    </div>
  );
}

/**
 * Reporting layer on top of data the app already collects (Invitation.answers) — no new
 * data model needed. Surfaces the two things research says matter most: which questions
 * the class is actually struggling with (item analysis), and completion/score trends.
 */
export function ClassInsights({
  courseId,
  invitationCount,
}: {
  courseId: string;
  invitationCount: number;
}) {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (invitationCount === 0) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/courses/${courseId}/analytics`)
      .then((r) => r.json())
      .then((json) => {
        if (cancelled) return;
        if (json.error) {
          setError(json.error);
          return;
        }
        setData(json);
      })
      .catch(() => {
        if (!cancelled) setError("Couldn't load class insights. Try again.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // invitationCount as a dep re-fetches after new invites are sent so the numbers stay fresh.
  }, [courseId, invitationCount]);

  if (invitationCount === 0) return null;

  const weakQuestions = data?.questions.filter((q) => q.weak) ?? [];
  const maxBucketCount = Math.max(1, ...(data?.scoreDistribution.map((b) => b.count) ?? [1]));

  return (
    <Card>
      <CardHeader
        title="📊 Class insights"
        description="How this class is actually doing, based on real quiz attempts so far."
      />

      {loading && (
        <div className="flex items-center justify-center py-8">
          <Spinner label="Crunching the numbers..." />
        </div>
      )}

      {!loading && error && <p className="text-sm text-red-600">{error}</p>}

      {!loading && data && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatBox label="Invited" value={String(data.totals.invited)} />
            <StatBox label="Completed" value={String(data.totals.completed)} />
            <StatBox label="Completion rate" value={`${data.totals.completionRate}%`} />
            <StatBox
              label="Average score"
              value={data.averageScorePercent !== null ? `${data.averageScorePercent}%` : "—"}
            />
          </div>

          {data.scoreDistribution.some((b) => b.count > 0) && (
            <div>
              <p className="mb-2 text-sm font-semibold text-gray-700">Score spread</p>
              <div className="flex items-end gap-2">
                {data.scoreDistribution.map((b) => {
                  const heightPct = b.count > 0 ? Math.max(8, Math.round((b.count / maxBucketCount) * 100)) : 0;
                  return (
                    <div key={b.label} className="flex flex-1 flex-col items-center gap-1">
                      <div className="flex h-24 w-full items-end">
                        <div
                          className="w-full rounded-t-md bg-[var(--primary)]/70"
                          style={{ height: `${heightPct}%` }}
                          title={`${b.count} student(s)`}
                        />
                      </div>
                      <span className="text-xs font-medium text-gray-500">{b.label}</span>
                      <span className="text-xs font-bold text-gray-700">{b.count}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <p className="mb-2 text-sm font-semibold text-gray-700">Questions that need attention</p>
            {weakQuestions.length === 0 ? (
              <p className="text-sm text-gray-500">
                {data.questions.length === 0
                  ? "No quiz attempts yet — check back once students start taking the quiz."
                  : "Nothing stands out yet — the class is handling every question well. 🎉"}
              </p>
            ) : (
              <div className="space-y-2">
                {weakQuestions.map((q) => (
                  <div key={q.id} className="rounded-md border border-amber-200 bg-amber-50 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-medium text-gray-900">{q.question || "Untitled question"}</p>
                      <Badge variant="warning">{q.correctRate}% correct</Badge>
                    </div>
                    <p className="mt-1 text-xs text-gray-500">
                      {q.topicTitle ? `${q.topicTitle} · ` : ""}
                      {q.lessonTitle ?? "Standalone quiz"} · {q.attempts} attempt{q.attempts === 1 ? "" : "s"}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {data.questions.length > 0 && (
            <details className="rounded-md border border-gray-200">
              <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-gray-700">
                See all {data.questions.length} question{data.questions.length === 1 ? "" : "s"}
              </summary>
              <div className="table-scroll border-t border-gray-200">
                <table className="min-w-full divide-y divide-gray-200">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="px-4 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500">
                        Question
                      </th>
                      <th className="px-4 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500">
                        Attempts
                      </th>
                      <th className="px-4 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500">
                        Correct
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {data.questions.map((q) => (
                      <tr key={q.id}>
                        <td className="max-w-xs truncate px-4 py-2 text-sm text-gray-900" title={q.question}>
                          {q.question || "Untitled question"}
                        </td>
                        <td className="px-4 py-2 text-sm text-gray-600">{q.attempts}</td>
                        <td className="px-4 py-2 text-sm text-gray-600">
                          <span className={q.weak ? "font-semibold text-amber-700" : ""}>{q.correctRate}%</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </div>
      )}
    </Card>
  );
}
