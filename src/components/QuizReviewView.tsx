"use client";

import { useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Mic,
  PenLine,
  Trash2,
  XCircle,
} from "lucide-react";
import { LanguageBadge } from "@/components/LanguageBadge";
import {
  QUESTION_TYPE_LABELS,
  type QuizMode,
  type QuizSessionDetailPayload,
} from "@/lib/quiz-types";

export function QuizReviewView({
  detail,
  onBack,
  onReattempt,
  onDeleteDetails,
  deleting,
}: {
  detail: QuizSessionDetailPayload;
  onBack: () => void;
  onReattempt: (wordIds: string[], mode: QuizMode) => void;
  onDeleteDetails: (sessionId: string) => Promise<void>;
  deleting: boolean;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { session, attempts } = detail;
  const wordIds = Array.from(new Set(attempts.map((a) => a.word_id)));

  const scoreTone =
    session.score_percent >= 80
      ? "text-emerald-600 dark:text-emerald-400"
      : session.score_percent >= 55
        ? "text-amber-600 dark:text-amber-400"
        : "text-rose-600 dark:text-rose-400";

  return (
    <div className="mx-auto w-full max-w-3xl min-w-0 space-y-5 pb-10 animate-fade-up">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="btn-glass inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 text-xs font-medium text-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Quiz Hub
        </button>

        {!session.details_pruned ? (
          <button
            type="button"
            onClick={() => setConfirmDelete((prev) => !prev)}
            disabled={deleting}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3.5 text-xs font-medium text-red-600 transition hover:bg-red-100 disabled:opacity-50 dark:border-red-900/50 dark:bg-red-950/35 dark:text-red-400"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete Details
          </button>
        ) : null}
      </div>

      {/* Inline Storage-Saving Delete Confirmation */}
      {confirmDelete ? (
        <div className="rounded-2xl border border-red-200 bg-red-50/90 p-4 text-sm text-red-900 dark:border-red-900/60 dark:bg-red-950/45 dark:text-red-100">
          <p className="font-medium">
            Delete this quiz&apos;s Q&amp;A details to save storage?
          </p>
          <p className="mt-1 text-xs opacity-85">
            Your final score ({session.score_percent}%) and progress graph will
            be kept permanently.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={deleting}
              onClick={() => void onDeleteDetails(session.id)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-red-600 px-4 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
            >
              {deleting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              Yes, Delete Details
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="btn-glass min-h-[38px] rounded-xl px-4 text-xs font-medium text-ink"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {/* Summary Header Card */}
      <section className="surface-card rounded-3xl p-5 shadow-xs sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-hairline bg-[var(--bg)] px-2.5 py-0.5 text-[10px] font-semibold uppercase text-ink-secondary">
                {session.mode === "voice" ? "Voice" : "Written"}
              </span>
              {session.language_filter === "all" ? (
                <span className="rounded-full border border-hairline bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[10px] font-medium text-ink-secondary">
                  All Languages
                </span>
              ) : (
                <LanguageBadge language={session.language_filter} compact />
              )}
              <span className="text-xs text-ink-muted">
                {new Date(session.created_at).toLocaleDateString("en-IN", {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                })}
              </span>
            </div>
            <p className="mt-2 break-words text-sm text-ink-secondary">
              {session.correct_count}/{session.total_questions} answered
              strongly
              {session.summary_note ? ` · ${session.summary_note}` : ""}
            </p>
          </div>

          <p
            className={`shrink-0 font-editorial text-5xl font-medium tracking-tight ${scoreTone}`}
          >
            {session.score_percent}%
          </p>
        </div>

        {/* Re-attempt Actions */}
        {wordIds.length > 0 ? (
          <div className="mt-5 flex flex-wrap gap-2.5 border-t border-hairline pt-4">
            <button
              type="button"
              onClick={() => onReattempt(wordIds, "voice")}
              className="btn-premium inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-semibold"
            >
              <Mic className="h-3.5 w-3.5" />
              Re-attempt (Talk)
            </button>
            <button
              type="button"
              onClick={() => onReattempt(wordIds, "written")}
              className="btn-glass inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-semibold text-ink"
            >
              <PenLine className="h-3.5 w-3.5" />
              Re-attempt (Written)
            </button>
          </div>
        ) : null}
      </section>

      {/* Full Q&A Breakdown */}
      <section className="space-y-3">
        <h2 className="px-1 text-xs font-semibold tracking-wider text-ink-muted uppercase">
          Saved Q&amp;A Review ({attempts.length})
        </h2>

        {attempts.length === 0 ? (
          <div className="surface-card rounded-2xl p-6 text-center text-sm text-ink-secondary">
            Q&amp;A details for this quiz were cleared to save storage. Your
            score remains tracked on your progress graph.
          </div>
        ) : (
          attempts.map((attempt) => (
            <article
              key={attempt.id}
              className="surface-card min-w-0 space-y-3 rounded-2xl p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  {attempt.is_correct ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0 text-amber-500" />
                  )}
                  <span className="font-editorial text-xl font-medium text-ink">
                    {attempt.word}
                  </span>
                  <LanguageBadge language={attempt.language} compact />
                  <span className="rounded-full border border-hairline bg-[var(--bg)] px-2 py-0.5 text-[10px] font-medium text-ink-muted">
                    {QUESTION_TYPE_LABELS[attempt.question_type]}
                  </span>
                </div>

                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    attempt.is_correct
                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/45 dark:text-emerald-300"
                      : "bg-amber-50 text-amber-700 dark:bg-amber-950/45 dark:text-amber-300"
                  }`}
                >
                  {attempt.score}/10 ·{" "}
                  {attempt.is_correct ? "Correct" : "Needs Practice"}
                </span>
              </div>

              <div className="text-sm">
                <p className="text-[11px] font-semibold tracking-wide text-ink-muted uppercase">
                  Question
                </p>
                <p className="mt-1 break-words text-ink">
                  {attempt.question_text}
                </p>
              </div>

              <div className="text-sm">
                <p className="text-[11px] font-semibold tracking-wide text-ink-muted uppercase">
                  Your Answer
                </p>
                <p className="mt-1 break-words italic text-ink-secondary">
                  {attempt.user_answer || "(Skipped)"}
                </p>
              </div>

              <div className="rounded-xl border border-hairline bg-[var(--bg)] p-3 text-sm">
                <p className="text-[11px] font-semibold tracking-wide text-[var(--accent)] uppercase">
                  AI Feedback
                </p>
                <p className="mt-1 break-words text-ink">
                  {attempt.ai_feedback}
                </p>
              </div>

              {attempt.ideal_example ? (
                <div className="text-xs">
                  <span className="font-semibold tracking-wide text-ink-muted uppercase">
                    Reference:{" "}
                  </span>
                  <span className="break-words font-editorial italic text-ink-secondary">
                    &ldquo;{attempt.ideal_example}&rdquo;
                  </span>
                </div>
              ) : null}
            </article>
          ))
        )}
      </section>
    </div>
  );
}
