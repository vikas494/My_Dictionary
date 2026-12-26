"use client";

import { useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Sparkles,
  TrendingUp,
  Trophy,
  XCircle,
} from "lucide-react";
import { LanguageBadge } from "@/components/LanguageBadge";
import { tierLabel } from "@/lib/quiz-engine";
import {
  QUESTION_TYPE_LABELS,
  type QuizAttemptInput,
  type QuizCompleteResponse,
  type QuizQuestion,
} from "@/lib/quiz-types";

export function QuizScorecard({
  completion,
  questions,
  attempts,
  onStartNextQuiz,
  onBackToHub,
}: {
  completion: QuizCompleteResponse;
  questions: QuizQuestion[];
  attempts: QuizAttemptInput[];
  onStartNextQuiz: () => void;
  onBackToHub: () => void;
}) {
  const [expandedIndex, setExpandedIndex] = useState<number | null>(0);
  const { session, comparisonNote, deltaVsAverage, masteryUpdates } = completion;

  const updatesByWordId = new Map(masteryUpdates.map((u) => [u.wordId, u]));
  const scoreTone =
    session.score_percent >= 80
      ? "text-emerald-600 dark:text-emerald-400"
      : session.score_percent >= 55
        ? "text-amber-600 dark:text-amber-400"
        : "text-rose-600 dark:text-rose-400";

  return (
    <div className="space-y-6 animate-fade-up">
      {/* Hero Score Banner */}
      <section className="surface-card rounded-3xl p-6 text-center shadow-md sm:p-8">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border border-violet-200 bg-violet-50 text-violet-600 dark:border-violet-800/60 dark:bg-violet-950/50 dark:text-violet-300">
          <Trophy className="h-7 w-7" strokeWidth={1.8} />
        </div>

        <p className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
          Quiz Complete · {session.mode === "voice" ? "Talk Mode" : "Written Test"}
        </p>

        <p className={`mt-2 font-editorial text-6xl font-medium tracking-tight ${scoreTone}`}>
          {session.score_percent}%
        </p>

        <p className="mt-2 text-sm text-ink-secondary">
          {session.correct_count} of {session.total_questions} answered strongly
        </p>

        <div className="mx-auto mt-4 inline-flex items-center gap-1.5 rounded-full border border-hairline bg-[var(--bg)] px-3.5 py-1.5 text-xs font-medium text-ink">
          <TrendingUp
            className={`h-3.5 w-3.5 ${
              deltaVsAverage !== null && deltaVsAverage > 0
                ? "text-emerald-600"
                : "text-violet-500"
            }`}
          />
          <span>{comparisonNote}</span>
        </div>

        {/* Per-Language Breakdown Pills (for All Languages quizzes) */}
        {completion.perLanguageBreakdown.length > 1 ? (
          <div className="mx-auto mt-4 flex flex-wrap items-center justify-center gap-2">
            {completion.perLanguageBreakdown.map((item) => (
              <span
                key={item.language}
                className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-[var(--bg)] px-3 py-1 text-xs font-medium text-ink"
              >
                <LanguageBadge language={item.language} compact />
                <span className="font-semibold">{item.scorePercent}%</span>
                <span className="text-[10px] text-ink-muted">
                  ({item.correctCount}/{item.totalQuestions})
                </span>
              </span>
            ))}
          </div>
        ) : null}

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={onStartNextQuiz}
            className="btn-premium inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl px-6 text-sm font-semibold"
          >
            <Sparkles className="h-4 w-4 text-amber-300 dark:text-amber-600" />
            <span>Start Next Adaptive Quiz</span>
            <ArrowRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onBackToHub}
            className="btn-glass inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl px-5 text-sm font-medium text-ink"
          >
            <RotateCcw className="h-4 w-4" />
            Back to Quiz Hub
          </button>
        </div>
      </section>

      {/* Expandable Per-Question Review */}
      <section className="space-y-3">
        <h2 className="px-1 text-xs font-semibold tracking-wider text-ink-muted uppercase">
          Question Breakdown &amp; Mastery Changes
        </h2>

        {attempts.map((attempt, idx) => {
          const q = questions[idx];
          const mastery = updatesByWordId.get(attempt.wordId);
          const isOpen = expandedIndex === idx;
          const promoted =
            mastery && mastery.newTier !== mastery.previousTier;

          return (
            <div
              key={`${attempt.wordId}-${idx}`}
              className="surface-card overflow-hidden rounded-2xl"
            >
              <button
                type="button"
                onClick={() => setExpandedIndex(isOpen ? null : idx)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-[var(--bg-subtle)]/50"
              >
                <div className="flex min-w-0 items-center gap-3">
                  {attempt.isCorrect ? (
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-500" />
                  ) : (
                    <XCircle className="h-5 w-5 shrink-0 text-amber-500" />
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-editorial text-lg font-medium text-ink">
                        {attempt.word}
                      </span>
                      {q ? <LanguageBadge language={q.language} compact /> : null}
                      <span className="rounded-full border border-hairline bg-[var(--bg)] px-2 py-0.5 text-[10px] font-medium text-ink-muted">
                        {QUESTION_TYPE_LABELS[attempt.questionType]}
                      </span>
                    </div>
                    {mastery ? (
                      <p className="mt-0.5 text-[11px] text-ink-muted">
                        Mastery: {mastery.previousScore} → {mastery.newScore}
                        {promoted ? (
                          <span className="ml-1.5 font-semibold text-emerald-600 dark:text-emerald-400">
                            ({tierLabel(mastery.previousTier)} → {tierLabel(mastery.newTier)})
                          </span>
                        ) : null}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      attempt.isCorrect
                        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/45 dark:text-emerald-300"
                        : "bg-amber-50 text-amber-700 dark:bg-amber-950/45 dark:text-amber-300"
                    }`}
                  >
                    {attempt.score}/10
                  </span>
                  {isOpen ? (
                    <ChevronUp className="h-4 w-4 text-ink-muted" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-ink-muted" />
                  )}
                </div>
              </button>

              {isOpen ? (
                <div className="space-y-3 border-t border-hairline bg-[var(--bg)]/70 px-4 py-4 text-sm">
                  <div>
                    <p className="text-[11px] font-semibold tracking-wide text-ink-muted uppercase">
                      Question
                    </p>
                    <p className="mt-1 text-ink">{attempt.questionText}</p>
                  </div>

                  <div>
                    <p className="text-[11px] font-semibold tracking-wide text-ink-muted uppercase">
                      Your Answer
                    </p>
                    <p className="mt-1 italic text-ink-secondary">
                      {attempt.userAnswer || "(Skipped)"}
                    </p>
                  </div>

                  <div className="rounded-xl border border-hairline bg-[var(--bg-elevated)] p-3">
                    <p className="text-[11px] font-semibold tracking-wide text-[var(--accent)] uppercase">
                      Coach Feedback
                    </p>
                    <p className="mt-1 text-ink">{attempt.aiFeedback}</p>
                  </div>

                  {attempt.idealExample ? (
                    <div>
                      <p className="text-[11px] font-semibold tracking-wide text-ink-muted uppercase">
                        Ideal Example
                      </p>
                      <p className="mt-1 font-editorial italic text-ink-secondary">
                        &ldquo;{attempt.idealExample}&rdquo;
                      </p>
                    </div>
                  ) : null}

                  {mastery ? (
                    <p className="text-xs text-ink-muted">
                      Next review in {mastery.nextReviewDays}{" "}
                      {mastery.nextReviewDays === 1 ? "day" : "days"} · Streak:{" "}
                      {mastery.streak}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </section>
    </div>
  );
}
