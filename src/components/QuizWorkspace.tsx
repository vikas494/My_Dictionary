"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Brain,
  Clock,
  Loader2,
  Mic,
  PenLine,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { LanguageBadge } from "@/components/LanguageBadge";
import { useLexiconCache } from "@/components/LexiconCacheProvider";
import { QuizScorecard } from "@/components/QuizScorecard";
import { QuizScoreChart } from "@/components/QuizScoreChart";
import { TalkQuizMode } from "@/components/TalkQuizMode";
import { WrittenQuizMode } from "@/components/WrittenQuizMode";
import {
  primeSpeechSynthesis,
  requestMicrophonePermission,
} from "@/lib/mic-permission";
import type {
  QuizAttemptInput,
  QuizCompleteResponse,
  QuizLanguageFilter,
  QuizMode,
  QuizQuestion,
} from "@/lib/quiz-types";
import { LANGUAGE_META } from "@/lib/types";

const SCOPE_OPTIONS: { value: QuizLanguageFilter; label: string }[] = [
  { value: "all", label: "Overall" },
  { value: "english", label: "English" },
  { value: "hindi_urdu", label: "Hindi/Urdu" },
  { value: "sanskrit", label: "Sanskrit" },
];

const COUNT_OPTIONS = [5, 7, 10] as const;

type ViewState = "hub" | "loading_quiz" | "voice" | "written" | "scorecard";

export function QuizWorkspace() {
  const {
    counts,
    quizStats,
    quizStatsLoading,
    refreshCounts,
    refreshQuizStats,
    startBackgroundPrefetch,
  } = useLexiconCache();

  const [view, setView] = useState<ViewState>("hub");
  const [selectedScope, setSelectedScope] =
    useState<QuizLanguageFilter>("all");
  const [questionCount, setQuestionCount] = useState<number>(5);
  const [activeMode, setActiveMode] = useState<QuizMode>("written");
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [attempts, setAttempts] = useState<QuizAttemptInput[]>([]);
  const [completion, setCompletion] = useState<QuizCompleteResponse | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void refreshCounts();
    void refreshQuizStats();
    startBackgroundPrefetch();
  }, [refreshCounts, refreshQuizStats, startBackgroundPrefetch]);

  const activeScopeStats =
    quizStats?.scopes?.[selectedScope] ?? quizStats ?? null;
  const availableWordCount =
    selectedScope === "all" ? counts.total : counts[selectedScope];
  const canStartQuiz = availableWordCount >= 3;

  const launchQuiz = useCallback(
    async (mode: QuizMode) => {
      setError(null);
      setActiveMode(mode);

      // Unlock mobile browser audio AND microphone synchronously inside the tap gesture!
      if (mode === "voice") {
        primeSpeechSynthesis();
        const micPerm = await requestMicrophonePermission();
        if (!micPerm.ok) {
          setError(micPerm.message);
          return;
        }
      }

      setView("loading_quiz");

      try {
        const res = await fetch("/api/quiz/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode,
            languageFilter: selectedScope,
            questionCount,
          }),
        });

        const data = (await res.json().catch(() => ({}))) as {
          questions?: QuizQuestion[];
          error?: string;
        };

        if (!res.ok || !data.questions || data.questions.length === 0) {
          setError(data.error ?? "Unable to generate quiz right now.");
          setView("hub");
          return;
        }

        setQuestions(data.questions);
        setAttempts([]);
        setCompletion(null);
        setView(mode);
      } catch {
        setError("Network error while generating quiz. Please try again.");
        setView("hub");
      }
    },
    [questionCount, selectedScope]
  );

  const handleQuizComplete = useCallback(
    async (finalAttempts: QuizAttemptInput[], durationSec: number) => {
      setAttempts(finalAttempts);

      try {
        const res = await fetch("/api/quiz/complete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: activeMode,
            languageFilter: selectedScope,
            durationSec,
            attempts: finalAttempts,
          }),
        });

        const data = (await res.json().catch(() => ({}))) as QuizCompleteResponse & {
          error?: string;
        };

        if (!res.ok || !data.session) {
          setError(data.error ?? "Could not save quiz scorecard.");
          setView("hub");
          return;
        }

        setCompletion(data);
        setView("scorecard");

        if (
          activeMode === "voice" &&
          typeof window !== "undefined" &&
          "speechSynthesis" in window
        ) {
          try {
            window.speechSynthesis.cancel();
            const u = new SpeechSynthesisUtterance(data.spokenSummary);
            u.lang = "en-US";
            u.rate = 0.96;
            window.speechSynthesis.speak(u);
          } catch {
            // Non-blocking
          }
        }

        void refreshQuizStats(true);
      } catch {
        setError("Network error while saving quiz results.");
        setView("hub");
      }
    },
    [activeMode, refreshQuizStats, selectedScope]
  );

  const mastery = activeScopeStats?.masteryBreakdown;
  const totalForBar = Math.max(1, mastery?.totalWords ?? 0);
  const masteredPct = mastery
    ? Math.round((mastery.mastered / totalForBar) * 100)
    : 0;
  const learningPct = mastery
    ? Math.round((mastery.learning / totalForBar) * 100)
    : 0;

  const activeScopeTitle =
    selectedScope === "all"
      ? "Overall"
      : LANGUAGE_META[selectedScope].label;

  return (
    <AppShell counts={counts}>
      {view === "loading_quiz" ? (
        <div className="surface-card flex min-h-[340px] flex-col items-center justify-center rounded-3xl p-8 text-center animate-fade-up">
          <Loader2 className="h-9 w-9 animate-spin text-violet-500" />
          <p className="mt-4 font-editorial text-2xl text-ink">
            Crafting your {activeScopeTitle} quiz...
          </p>
          <p className="mt-1.5 text-xs text-ink-muted">
            Prioritizing due reviews, weak spots, and fresh vocabulary.
          </p>
        </div>
      ) : view === "voice" ? (
        <TalkQuizMode
          questions={questions}
          onComplete={handleQuizComplete}
          onSwitchToWritten={() => setView("written")}
          onExit={() => setView("hub")}
        />
      ) : view === "written" ? (
        <WrittenQuizMode
          questions={questions}
          onComplete={handleQuizComplete}
          onExit={() => setView("hub")}
        />
      ) : view === "scorecard" && completion ? (
        <QuizScorecard
          completion={completion}
          questions={questions}
          attempts={attempts}
          onStartNextQuiz={() => void launchQuiz(activeMode)}
          onBackToHub={() => setView("hub")}
        />
      ) : (
        <div className="space-y-6 pb-10 animate-fade-up">
          {/* Header */}
          <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-violet-200 bg-violet-50 px-3 py-1 text-[11px] font-semibold tracking-wide text-violet-700 dark:border-violet-800/60 dark:bg-violet-950/45 dark:text-violet-300">
                <Brain className="h-3.5 w-3.5" />
                Adaptive Spaced-Repetition Coach
              </div>
              <h1 className="font-editorial text-3xl font-medium tracking-tight text-ink sm:text-4xl">
                Quiz Studio<span className="wordmark-dot">.</span>
              </h1>
              <p className="mt-1.5 text-sm text-ink-secondary">
                Track isolated progress for English, Hindi/Urdu, and Sanskrit —
                with hands-free voice coaching or written recall.
              </p>
            </div>

            {activeScopeStats && activeScopeStats.masteryBreakdown.dueToday > 0 ? (
              <span className="jewel-badge inline-flex self-start rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/45 dark:text-emerald-300 sm:self-auto">
                {activeScopeStats.masteryBreakdown.dueToday} due ({activeScopeTitle})
              </span>
            ) : null}
          </header>

          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          {/* Synced Scope Switcher + Mode Launch Cards */}
          <section className="surface-card rounded-3xl p-5 shadow-xs sm:p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                  Language Scope (Synced with Progress)
                </p>
                <div
                  role="tablist"
                  aria-label="Quiz language scope"
                  className="mt-2 flex flex-wrap gap-1.5"
                >
                  {SCOPE_OPTIONS.map((opt) => {
                    const active = selectedScope === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => {
                          setSelectedScope(opt.value);
                          setError(null);
                        }}
                        className={`min-h-[36px] rounded-full border px-3.5 text-xs font-semibold transition active:scale-95 ${
                          active
                            ? "border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)] shadow-xs"
                            : "border-hairline bg-[var(--bg)] text-ink-secondary hover:border-[var(--border-strong)] hover:text-ink"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                  Questions
                </p>
                <div className="mt-2 inline-flex rounded-xl border border-hairline bg-[var(--bg)] p-1">
                  {COUNT_OPTIONS.map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setQuestionCount(n)}
                      className={`min-h-[34px] rounded-lg px-3.5 text-xs font-semibold transition ${
                        questionCount === n
                          ? "btn-premium"
                          : "text-ink-secondary hover:text-ink"
                      }`}
                    >
                      <span>{n}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {!canStartQuiz ? (
              <div className="mt-5 rounded-2xl border border-dashed border-amber-300/80 bg-amber-50/70 p-5 text-center dark:border-amber-800/60 dark:bg-amber-950/30">
                <p className="font-editorial text-xl text-ink">
                  Add at least 3 {activeScopeTitle === "Overall" ? "" : `${activeScopeTitle} `}words to unlock this quiz
                </p>
                <p className="mx-auto mt-1 max-w-sm text-xs text-ink-secondary">
                  You currently have {availableWordCount} saved{" "}
                  {availableWordCount === 1 ? "word" : "words"} in this scope.
                </p>
                <Link
                  href="/"
                  prefetch={true}
                  className="btn-premium mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-xl px-5 text-xs font-semibold"
                >
                  <span>Go Search Words</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            ) : (
              <div className="mt-5 grid gap-3.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => void launchQuiz("voice")}
                  className="card-interactive group flex flex-col justify-between rounded-2xl border-emerald-200/80 p-5 text-left dark:border-emerald-900/50"
                  style={{
                    backgroundImage:
                      "radial-gradient(200px circle at 100% 0%, rgba(16,185,129,0.14), transparent 70%)",
                  }}
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300">
                        <Mic className="h-5 w-5" />
                      </span>
                      <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-semibold tracking-wide text-emerald-700 uppercase dark:border-emerald-800/60 dark:bg-emerald-950/45 dark:text-emerald-300">
                        Hands-Free
                      </span>
                    </div>
                    <h2 className="mt-4 font-editorial text-2xl font-medium text-ink">
                      Talk with Quiz Master
                    </h2>
                    <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                      Zero touching. Listen, speak your answers, and get instant
                      voice coaching.
                    </p>
                  </div>
                  <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    Start {activeScopeTitle} Voice Quiz
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void launchQuiz("written")}
                  className="card-interactive group flex flex-col justify-between rounded-2xl border-violet-200/80 p-5 text-left dark:border-violet-900/50"
                  style={{
                    backgroundImage:
                      "radial-gradient(200px circle at 100% 0%, rgba(124,58,237,0.14), transparent 70%)",
                  }}
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-800/60 dark:bg-violet-950/50 dark:text-violet-300">
                        <PenLine className="h-5 w-5" />
                      </span>
                      <span className="rounded-full border border-violet-200 bg-violet-50 px-2.5 py-0.5 text-[10px] font-semibold tracking-wide text-violet-700 uppercase dark:border-violet-800/60 dark:bg-violet-950/45 dark:text-violet-300">
                        Type or Mic
                      </span>
                    </div>
                    <h2 className="mt-4 font-editorial text-2xl font-medium text-ink">
                      Written Test
                    </h2>
                    <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                      Write your answers at your own pace, with a mic button on
                      every question.
                    </p>
                  </div>
                  <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-violet-700 dark:text-violet-300">
                    Start {activeScopeTitle} Written Test
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                  </span>
                </button>
              </div>
            )}
          </section>

          {/* Isolated Progress & Growth Over Time */}
          <section className="surface-card rounded-3xl p-5 shadow-xs sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
                  {activeScopeTitle} Growth Over Time
                </h2>
                {activeScopeStats && activeScopeStats.scoreSeries.length > 0 ? (
                  <p className="mt-1 font-editorial text-2xl font-medium text-ink">
                    {activeScopeStats.averageScore}% avg{" "}
                    <span className="font-sans text-xs font-normal text-ink-muted">
                      across {activeScopeStats.scoreSeries.length}{" "}
                      {activeScopeStats.scoreSeries.length === 1
                        ? "quiz record"
                        : "quiz records"}
                    </span>
                  </p>
                ) : (
                  <p className="mt-1 text-sm text-ink-secondary">
                    {quizStatsLoading
                      ? "Loading progress..."
                      : `No ${activeScopeTitle} quizzes yet`}
                  </p>
                )}
              </div>

              {activeScopeStats ? (
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold ${
                    activeScopeStats.trend.direction === "improving"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/45 dark:text-emerald-300"
                      : activeScopeStats.trend.direction === "dipping"
                        ? "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/45 dark:text-amber-300"
                        : "border-hairline bg-[var(--bg)] text-ink-secondary"
                  }`}
                >
                  {activeScopeStats.trend.direction === "improving" ? (
                    <TrendingUp className="h-3.5 w-3.5" />
                  ) : activeScopeStats.trend.direction === "dipping" ? (
                    <TrendingDown className="h-3.5 w-3.5" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  {activeScopeStats.trend.label}
                </span>
              ) : null}
            </div>

            {/* 3-Language Snapshot (shown strictly on Overall view!) */}
            {selectedScope === "all" && quizStats?.languageSnapshot ? (
              <div className="mb-4 grid grid-cols-3 gap-2.5">
                {quizStats.languageSnapshot.map((snap) => (
                  <button
                    key={snap.language}
                    type="button"
                    onClick={() => setSelectedScope(snap.language)}
                    className="card-interactive flex flex-col items-start rounded-2xl p-3 text-left sm:p-3.5"
                  >
                    <LanguageBadge language={snap.language} compact />
                    <p className="mt-2.5 font-editorial text-xl font-medium text-ink sm:text-2xl">
                      {snap.averageScore !== null ? `${snap.averageScore}%` : "—"}
                    </p>
                    <p className="text-[10px] text-ink-muted">
                      {snap.masteryPercent}% mastered ({snap.mastered}/{snap.totalWords})
                    </p>
                  </button>
                ))}
              </div>
            ) : null}

            <QuizScoreChart
              series={activeScopeStats?.scoreSeries ?? []}
              averageScore={activeScopeStats?.averageScore ?? 0}
            />

            {/* Mastery Breakdown Bar */}
            {mastery ? (
              <div className="mt-5">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    Mastered: {mastery.mastered}
                  </span>
                  <span className="font-semibold text-violet-600 dark:text-violet-400">
                    Learning: {mastery.learning}
                  </span>
                  <span className="font-semibold text-amber-600 dark:text-amber-400">
                    Needs Practice: {mastery.needsPractice}
                  </span>
                </div>
                <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-amber-200/60 dark:bg-amber-950/60">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-500"
                    style={{ width: `${masteredPct}%` }}
                  />
                  <div
                    className="h-full bg-violet-500 transition-all duration-500"
                    style={{ width: `${learningPct}%` }}
                  />
                </div>
              </div>
            ) : null}

            {/* Weak Words & Strongest Areas */}
            {activeScopeStats &&
            (activeScopeStats.weakWords.length > 0 ||
              activeScopeStats.strongestAreas.length > 0) ? (
              <div className="mt-5 grid gap-4 border-t border-hairline pt-4 sm:grid-cols-2">
                {activeScopeStats.weakWords.length > 0 ? (
                  <div>
                    <h3 className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                      Focus Next ({activeScopeTitle})
                    </h3>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {activeScopeStats.weakWords.map((w) => (
                        <span
                          key={w.word_id}
                          className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50/70 px-3 py-1 text-xs font-medium text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-200"
                        >
                          {w.word}
                          <span className="text-[10px] opacity-75">
                            {w.mastery_score}%
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}

                {activeScopeStats.strongestAreas.length > 0 ? (
                  <div>
                    <h3 className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                      Strongest Skills
                    </h3>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {activeScopeStats.strongestAreas.map((area) => (
                        <span
                          key={area}
                          className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50/70 px-3 py-1 text-xs font-medium text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/35 dark:text-emerald-200"
                        >
                          {area}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>

          {/* Past Quiz History (scoped & badged!) */}
          {activeScopeStats && activeScopeStats.recentSessions.length > 0 ? (
            <section className="space-y-2.5">
              <h2 className="flex items-center gap-2 px-1 text-xs font-semibold tracking-wider text-ink-muted uppercase">
                <Clock className="h-3.5 w-3.5" />
                Recent {activeScopeTitle} Quizzes
              </h2>
              <div className="grid gap-2.5">
                {activeScopeStats.recentSessions.map((session) => (
                  <div
                    key={session.id}
                    className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-editorial text-lg font-medium text-ink">
                          {session.score_percent}%
                        </span>
                        <span className="rounded-full border border-hairline bg-[var(--bg)] px-2 py-0.5 text-[10px] font-semibold uppercase text-ink-secondary">
                          {session.mode === "voice" ? "Voice" : "Written"}
                        </span>
                        {session.language_filter === "all" ? (
                          <span className="rounded-full border border-hairline bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-medium text-ink-secondary">
                            All Languages
                          </span>
                        ) : (
                          <LanguageBadge
                            language={session.language_filter}
                            compact
                          />
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-ink-muted">
                        {session.correct_count}/{session.total_questions} strong
                        {session.summary_note ? ` · ${session.summary_note}` : ""}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs text-ink-muted">
                      {new Date(session.created_at).toLocaleDateString("en-IN", {
                        day: "numeric",
                        month: "short",
                      })}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      )}
    </AppShell>
  );
}
