"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
  Trash2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { LanguageBadge } from "@/components/LanguageBadge";
import { useLexiconCache } from "@/components/LexiconCacheProvider";
import { QuizReviewView } from "@/components/QuizReviewView";
import { QuizScorecard } from "@/components/QuizScorecard";
import { QuizScoreChart } from "@/components/QuizScoreChart";
import { TalkQuizMode } from "@/components/TalkQuizMode";
import { WrittenQuizMode } from "@/components/WrittenQuizMode";
import {
  acquirePersistentMicStream,
  primeSpeechSynthesis,
  stopStreamTracks,
} from "@/lib/audio-recorder";
import type {
  QuizAttemptInput,
  QuizCompleteResponse,
  QuizLanguageFilter,
  QuizMode,
  QuizQuestion,
  QuizSessionDetailPayload,
} from "@/lib/quiz-types";
import { LANGUAGE_META } from "@/lib/types";

const SCOPE_OPTIONS: { value: QuizLanguageFilter; label: string }[] = [
  { value: "all", label: "Overall" },
  { value: "english", label: "English" },
  { value: "hindi_urdu", label: "Hindi/Urdu" },
  { value: "sanskrit", label: "Sanskrit" },
];

const COUNT_OPTIONS = [5, 7, 10] as const;

type ViewState =
  | "hub"
  | "loading_quiz"
  | "loading_review"
  | "review"
  | "voice"
  | "written"
  | "scorecard";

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
  const [reviewDetail, setReviewDetail] =
    useState<QuizSessionDetailPayload | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Persistent MediaStream kept open across ALL questions inside a Talking Quiz session!
  const micStreamRef = useRef<MediaStream | null>(null);

  const releaseMicStream = useCallback(() => {
    if (micStreamRef.current) {
      stopStreamTracks(micStreamRef.current);
      micStreamRef.current = null;
    }
  }, []);

  useEffect(() => {
    void refreshCounts();
    void refreshQuizStats();
    startBackgroundPrefetch();
    return () => {
      releaseMicStream();
    };
  }, [refreshCounts, refreshQuizStats, releaseMicStream, startBackgroundPrefetch]);

  const activeScopeStats =
    quizStats?.scopes?.[selectedScope] ?? quizStats ?? null;
  const availableWordCount =
    selectedScope === "all" ? counts.total : counts[selectedScope];
  const canStartQuiz = availableWordCount >= 3;

  const launchQuiz = useCallback(
    async (mode: QuizMode, specificWordIds?: string[]) => {
      setError(null);
      setActiveMode(mode);

      // Unlock mobile audio + acquire ONE persistent mic stream directly in user tap gesture!
      if (mode === "voice") {
        primeSpeechSynthesis();
        releaseMicStream();
        const mic = await acquirePersistentMicStream();
        if (!mic.ok) {
          setError(mic.message);
          return;
        }
        micStreamRef.current = mic.stream;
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
            ...(specificWordIds && specificWordIds.length > 0
              ? { wordIds: specificWordIds }
              : {}),
          }),
        });

        const data = (await res.json().catch(() => ({}))) as {
          questions?: QuizQuestion[];
          error?: string;
        };

        if (!res.ok || !data.questions || data.questions.length === 0) {
          releaseMicStream();
          setError(data.error ?? "Unable to generate quiz right now.");
          setView("hub");
          return;
        }

        setQuestions(data.questions);
        setAttempts([]);
        setCompletion(null);
        setView(mode);
      } catch {
        releaseMicStream();
        setError("Network error while generating quiz. Please try again.");
        setView("hub");
      }
    },
    [questionCount, releaseMicStream, selectedScope]
  );

  const handleQuizComplete = useCallback(
    async (finalAttempts: QuizAttemptInput[], durationSec: number) => {
      releaseMicStream();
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
    [activeMode, refreshQuizStats, releaseMicStream, selectedScope]
  );

  const openSessionReview = useCallback(async (sessionId: string) => {
    setError(null);
    setView("loading_review");
    try {
      const res = await fetch(`/api/quiz/sessions/${sessionId}`, {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => ({}))) as QuizSessionDetailPayload & {
        error?: string;
      };
      if (!res.ok || !data.session) {
        setError(data.error ?? "Could not load past quiz details.");
        setView("hub");
        return;
      }
      setReviewDetail(data);
      setView("review");
    } catch {
      setError("Network error while loading quiz details.");
      setView("hub");
    }
  }, []);

  const handleDeleteSessionDetails = useCallback(
    async (sessionId: string) => {
      setDeleting(true);
      setError(null);
      try {
        const res = await fetch(`/api/quiz/sessions/${sessionId}`, {
          method: "DELETE",
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          setError(data.error ?? "Unable to delete quiz details.");
          return;
        }
        setPendingDeleteId(null);
        if (reviewDetail?.session.id === sessionId) {
          setReviewDetail(null);
          setView("hub");
        }
        await refreshQuizStats(true);
      } catch {
        setError("Network error while deleting quiz details.");
      } finally {
        setDeleting(false);
      }
    },
    [refreshQuizStats, reviewDetail]
  );

  const handleClearAllDetails = useCallback(async () => {
    setDeleting(true);
    setError(null);
    try {
      const res = await fetch("/api/quiz/sessions/prune-all", {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? "Unable to clear quiz history details.");
        return;
      }
      setConfirmClearAll(false);
      setPendingDeleteId(null);
      await refreshQuizStats(true);
    } catch {
      setError("Network error while clearing quiz history details.");
    } finally {
      setDeleting(false);
    }
  }, [refreshQuizStats]);

  const mastery = activeScopeStats?.masteryBreakdown;
  const totalForBar = Math.max(1, mastery?.totalWords ?? 0);
  const masteredPct = mastery
    ? Math.round((mastery.mastered / totalForBar) * 100)
    : 0;
  const learningPct = mastery
    ? Math.round((mastery.learning / totalForBar) * 100)
    : 0;

  const activeScopeTitle =
    selectedScope === "all" ? "Overall" : LANGUAGE_META[selectedScope].label;

  return (
    <AppShell counts={counts}>
      <div className="w-full max-w-full min-w-0 overflow-x-hidden">
        {view === "loading_quiz" || view === "loading_review" ? (
          <div className="surface-card mx-auto flex min-h-[340px] max-w-2xl flex-col items-center justify-center rounded-3xl p-8 text-center animate-fade-up">
            <Loader2 className="h-9 w-9 animate-spin text-violet-500" />
            <p className="mt-4 font-editorial text-2xl text-ink">
              {view === "loading_review"
                ? "Loading saved quiz review..."
                : `Crafting your ${activeScopeTitle} quiz...`}
            </p>
            <p className="mt-1.5 text-xs text-ink-muted">
              {view === "loading_review"
                ? "Fetching your questions, answers, and coaching notes."
                : "Prioritizing due reviews, weak spots, and fresh vocabulary."}
            </p>
          </div>
        ) : view === "review" && reviewDetail ? (
          <QuizReviewView
            detail={reviewDetail}
            deleting={deleting}
            onBack={() => {
              setReviewDetail(null);
              setView("hub");
            }}
            onReattempt={(wordIds, mode) => void launchQuiz(mode, wordIds)}
            onDeleteDetails={handleDeleteSessionDetails}
          />
        ) : view === "voice" ? (
          <TalkQuizMode
            questions={questions}
            micStream={micStreamRef.current}
            onComplete={handleQuizComplete}
            onSwitchToWritten={() => {
              releaseMicStream();
              setActiveMode("written");
              setView("written");
            }}
            onExit={() => {
              releaseMicStream();
              setView("hub");
            }}
          />
        ) : view === "written" ? (
          <WrittenQuizMode
            questions={questions}
            onComplete={handleQuizComplete}
            onExit={() => setView("hub")}
          />
        ) : view === "scorecard" && completion ? (
          <div className="mx-auto max-w-3xl min-w-0">
            <QuizScorecard
              completion={completion}
              questions={questions}
              attempts={attempts}
              onStartNextQuiz={() => void launchQuiz(activeMode)}
              onBackToHub={() => setView("hub")}
            />
          </div>
        ) : (
          <div className="w-full min-w-0 space-y-6 pb-10 animate-fade-up">
            {/* Header */}
            <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="min-w-0">
                <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-violet-200 bg-violet-50 px-3 py-1 text-[11px] font-semibold tracking-wide text-violet-700 dark:border-violet-800/60 dark:bg-violet-950/45 dark:text-violet-300">
                  <Brain className="h-3.5 w-3.5" />
                  Adaptive Spaced-Repetition Coach
                </div>
                <h1 className="font-editorial text-3xl font-medium tracking-tight text-ink sm:text-4xl">
                  Quiz Studio<span className="wordmark-dot">.</span>
                </h1>
                <p className="mt-1.5 max-w-xl text-sm text-ink-secondary">
                  Track isolated progress for English, Hindi/Urdu, and Sanskrit
                  — with universal voice coaching or written recall.
                </p>
              </div>

              {activeScopeStats &&
              activeScopeStats.masteryBreakdown.dueToday > 0 ? (
                <span className="jewel-badge inline-flex shrink-0 self-start rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/45 dark:text-emerald-300 sm:self-auto">
                  {activeScopeStats.masteryBreakdown.dueToday} due (
                  {activeScopeTitle})
                </span>
              ) : null}
            </header>

            {error ? (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="break-words">{error}</span>
              </div>
            ) : null}

            {/* Synced Scope Switcher + Mode Launch Cards */}
            <section className="surface-card min-w-0 rounded-3xl p-4 shadow-xs sm:p-6">
              <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                <div className="min-w-0">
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
                            setPendingDeleteId(null);
                            setConfirmClearAll(false);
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

                <div className="shrink-0">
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
                    Add at least 3{" "}
                    {activeScopeTitle === "Overall"
                      ? ""
                      : `${activeScopeTitle} `}
                    words to unlock this quiz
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
                <div className="mt-5 grid grid-cols-1 gap-3.5 md:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => void launchQuiz("voice")}
                    className="card-interactive group flex min-w-0 flex-col justify-between rounded-2xl border-emerald-200/80 p-5 text-left dark:border-emerald-900/50"
                    style={{
                      backgroundImage:
                        "radial-gradient(200px circle at 100% 0%, rgba(16,185,129,0.14), transparent 70%)",
                    }}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300">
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
                        Zero touching. Listen, speak your answers, and get
                        instant voice coaching on Brave, Chrome &amp; Safari.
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
                    className="card-interactive group flex min-w-0 flex-col justify-between rounded-2xl border-violet-200/80 p-5 text-left dark:border-violet-900/50"
                    style={{
                      backgroundImage:
                        "radial-gradient(200px circle at 100% 0%, rgba(124,58,237,0.14), transparent 70%)",
                    }}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-800/60 dark:bg-violet-950/50 dark:text-violet-300">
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
                        Write your answers at your own pace, with reliable
                        Gemini mic dictation on every question.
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
            <section className="surface-card min-w-0 rounded-3xl p-4 shadow-xs sm:p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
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
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold ${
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

              {/* Balanced Chart + 3-Language Snapshot on Desktop, stacked cleanly on Mobile */}
              <div
                className={
                  selectedScope === "all" && quizStats?.languageSnapshot
                    ? "grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-12"
                    : "min-w-0"
                }
              >
                <div
                  className={
                    selectedScope === "all" && quizStats?.languageSnapshot
                      ? "min-w-0 lg:col-span-7"
                      : "min-w-0"
                  }
                >
                  <QuizScoreChart
                    series={activeScopeStats?.scoreSeries ?? []}
                    averageScore={activeScopeStats?.averageScore ?? 0}
                  />
                </div>

                {selectedScope === "all" && quizStats?.languageSnapshot ? (
                  <div className="grid min-w-0 grid-cols-1 gap-2.5 min-[420px]:grid-cols-3 lg:col-span-5 lg:grid-cols-1">
                    {quizStats.languageSnapshot.map((snap) => (
                      <button
                        key={snap.language}
                        type="button"
                        onClick={() => setSelectedScope(snap.language)}
                        className="card-interactive flex min-w-0 items-center justify-between gap-2 rounded-2xl p-3 text-left min-[420px]:flex-col min-[420px]:items-start lg:flex-row lg:items-center"
                      >
                        <div className="min-w-0">
                          <LanguageBadge language={snap.language} compact />
                          <p className="mt-1.5 text-[10px] leading-tight text-ink-muted">
                            {snap.masteryPercent}% mastered ({snap.mastered}/
                            {snap.totalWords})
                          </p>
                        </div>
                        <p className="shrink-0 font-editorial text-xl font-medium text-ink sm:text-2xl">
                          {snap.averageScore !== null
                            ? `${snap.averageScore}%`
                            : "—"}
                        </p>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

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
                    <div className="min-w-0">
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
                    <div className="min-w-0">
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

            {/* Recent Quizzes (clickable for Q&A Review + storage-saving delete!) */}
            {activeScopeStats && activeScopeStats.recentSessions.length > 0 ? (
              <section className="min-w-0 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <h2 className="flex items-center gap-2 text-xs font-semibold tracking-wider text-ink-muted uppercase">
                    <Clock className="h-3.5 w-3.5" />
                    Recent {activeScopeTitle} Quizzes
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingDeleteId(null);
                      setConfirmClearAll((prev) => !prev);
                    }}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-hairline bg-[var(--bg-elevated)] px-3 text-[11px] font-medium text-ink-secondary transition hover:border-red-200 hover:text-red-600 dark:hover:border-red-900/60 dark:hover:text-red-400"
                  >
                    <Trash2 className="h-3 w-3" />
                    Clear All Details
                  </button>
                </div>

                {confirmClearAll ? (
                  <div className="rounded-2xl border border-red-200 bg-red-50/90 p-4 text-sm text-red-900 dark:border-red-900/60 dark:bg-red-950/45 dark:text-red-100">
                    <p className="font-medium">
                      Clear all saved quiz Q&amp;A details to save storage?
                    </p>
                    <p className="mt-1 text-xs opacity-85">
                      All final scores, progress graphs, and word mastery stay
                      untouched permanently.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => void handleClearAllDetails()}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-red-600 px-4 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
                      >
                        {deleting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        Yes, Clear All Details
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearAll(false)}
                        className="btn-glass min-h-[38px] rounded-xl px-4 text-xs font-medium text-ink"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : null}

                <div className="grid min-w-0 gap-2.5">
                  {activeScopeStats.recentSessions.map((session) => {
                    const isConfirming = pendingDeleteId === session.id;
                    return (
                      <div
                        key={session.id}
                        className="surface-card w-full min-w-0 rounded-2xl p-3.5 sm:p-4"
                      >
                        <div className="flex w-full min-w-0 items-start justify-between gap-2.5">
                          <button
                            type="button"
                            onClick={() => void openSessionReview(session.id)}
                            className="min-w-0 flex-1 text-left transition hover:opacity-85"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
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
                              <span className="text-[11px] text-ink-muted">
                                {new Date(session.created_at).toLocaleDateString(
                                  "en-IN",
                                  { day: "numeric", month: "short" }
                                )}
                              </span>
                            </div>
                            <p className="mt-1 break-words whitespace-normal text-xs text-ink-muted">
                              {session.correct_count}/{session.total_questions}{" "}
                              strong
                              {session.summary_note
                                ? ` · ${session.summary_note}`
                                : ""}
                            </p>
                            <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)]">
                              Review Q&amp;A &amp; Re-attempt
                              <ArrowRight className="h-3 w-3" />
                            </span>
                          </button>

                          <button
                            type="button"
                            aria-label="Delete quiz details"
                            onClick={() =>
                              setPendingDeleteId(
                                isConfirming ? null : session.id
                              )
                            }
                            className="btn-glass flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-ink-muted hover:text-red-600 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        {isConfirming ? (
                          <div className="mt-3 rounded-xl border border-red-200 bg-red-50/90 p-3 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/45 dark:text-red-100">
                            <p>
                              Delete this quiz&apos;s Q&amp;A details to save
                              storage? Your final score and progress graph will
                              be kept.
                            </p>
                            <div className="mt-2.5 flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={deleting}
                                onClick={() =>
                                  void handleDeleteSessionDetails(session.id)
                                }
                                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
                              >
                                {deleting ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Trash2 className="h-3 w-3" />
                                )}
                                Delete Details
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingDeleteId(null)}
                                className="btn-glass min-h-[34px] rounded-lg px-3 text-xs font-medium text-ink"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : null}
          </div>
        )}
      </div>
    </AppShell>
  );
}
