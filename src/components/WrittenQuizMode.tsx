"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  HelpCircle,
  Loader2,
  Mic,
  MicOff,
  Sparkles,
} from "lucide-react";
import { requestMicrophonePermission } from "@/lib/mic-permission";
import { LanguageBadge } from "@/components/LanguageBadge";
import {
  QUESTION_TYPE_LABELS,
  type QuizAttemptInput,
  type QuizEvaluationResult,
  type QuizQuestion,
} from "@/lib/quiz-types";

interface DictationRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

function getDictationCtor(): (new () => DictationRecognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => DictationRecognition;
    webkitSpeechRecognition?: new () => DictationRecognition;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function WrittenQuizMode({
  questions,
  onComplete,
  onExit,
}: {
  questions: QuizQuestion[];
  onComplete: (attempts: QuizAttemptInput[], durationSec: number) => Promise<void>;
  onExit: () => void;
}) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<string[]>(() =>
    questions.map(() => "")
  );
  const [showHint, setShowHint] = useState(false);
  const [recording, setRecording] = useState(false);
  const [micSupported, setMicSupported] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startedAtRef = useRef(Date.now());
  const recRef = useRef<DictationRecognition | null>(null);
  const micUnlockedRef = useRef(false);

  const q = questions[currentIndex];
  const currentAnswer = answers[currentIndex] ?? "";
  const isLast = currentIndex === questions.length - 1;
  const progressPct = Math.round(((currentIndex + 1) / questions.length) * 100);

  useEffect(() => {
    setMicSupported(Boolean(getDictationCtor()));
    return () => {
      if (recRef.current) {
        try {
          recRef.current.abort();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  useEffect(() => {
    setShowHint(false);
    stopDictation();
  }, [currentIndex]);

  function stopDictation() {
    if (recRef.current) {
      try {
        recRef.current.onresult = null;
        recRef.current.onerror = null;
        recRef.current.onend = null;
        recRef.current.stop();
      } catch {
        // ignore
      }
      recRef.current = null;
    }
    setRecording(false);
  }

  async function toggleDictation() {
    if (recording) {
      stopDictation();
      return;
    }

    const Ctor = getDictationCtor();
    if (!Ctor) {
      setMicSupported(false);
      return;
    }

    setError(null);

    // Unlock native mobile mic permission synchronously on first tap!
    if (!micUnlockedRef.current) {
      const perm = await requestMicrophonePermission();
      if (!perm.ok) {
        setError(perm.message);
        return;
      }
      micUnlockedRef.current = true;
    }

    const prefix = currentAnswer.trim() ? `${currentAnswer.trim()} ` : "";
    try {
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = "en-IN";
      recRef.current = rec;

      rec.onresult = (event) => {
        let spoken = "";
        for (let i = 0; i < event.results.length; i++) {
          spoken += event.results[i]?.[0]?.transcript ?? "";
        }
        setAnswers((prev) => {
          const next = [...prev];
          next[currentIndex] = `${prefix}${spoken.trim()}`;
          return next;
        });
      };

      rec.onerror = (event) => {
        const errCode = event.error ?? "";
        setRecording(false);
        // Never show a permission error for silence or normal abort!
        if (errCode === "aborted" || errCode === "no-speech") {
          return;
        }
        if (errCode === "not-allowed" || errCode === "service-not-allowed") {
          micUnlockedRef.current = false;
          setError(
            "Microphone access is blocked. Tap the address bar lock/settings icon → Permissions → allow Microphone, then reload."
          );
          return;
        }
        if (errCode === "audio-capture") {
          setError("No microphone input detected on this device.");
        }
      };

      rec.onend = () => {
        setRecording(false);
      };

      rec.start();
      setRecording(true);
    } catch (err) {
      setRecording(false);
      const name = err instanceof Error ? err.name : "";
      if (name !== "InvalidStateError") {
        setError("Could not start voice dictation. You can keep typing.");
      }
    }
  }

  async function handleSubmitQuiz() {
    stopDictation();
    setSubmitting(true);
    setError(null);

    try {
      const evalRes = await fetch("/api/quiz/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: questions.map((item, idx) => ({
            wordId: item.wordId,
            word: item.word,
            language: item.language,
            questionType: item.questionType,
            questionText: item.questionText,
            idealAnswer: item.idealAnswer,
            rubric: item.rubric,
            userAnswer: (answers[idx] ?? "").trim() || "[skipped]",
          })),
        }),
      });

      const evalData = (await evalRes.json().catch(() => ({}))) as {
        evaluations?: QuizEvaluationResult[];
        error?: string;
      };

      if (!evalRes.ok || !evalData.evaluations) {
        setError(evalData.error ?? "Unable to grade quiz right now. Please retry.");
        setSubmitting(false);
        return;
      }

      const evByWord = new Map(evalData.evaluations.map((e) => [e.wordId, e]));
      const attempts: QuizAttemptInput[] = questions.map((item, idx) => {
        const ev = evByWord.get(item.wordId);
        return {
          wordId: item.wordId,
          word: item.word,
          questionType: item.questionType,
          questionText: item.questionText,
          userAnswer: (answers[idx] ?? "").trim(),
          score: ev?.score ?? 0,
          isCorrect: ev?.isCorrect ?? false,
          aiFeedback: ev?.feedback ?? "Graded.",
          idealExample: ev?.idealExample ?? item.idealAnswer,
        };
      });

      const durationSec = Math.round((Date.now() - startedAtRef.current) / 1000);
      await onComplete(attempts, durationSec);
    } catch {
      setError("Network error while grading quiz. Please try again.");
      setSubmitting(false);
    }
  }

  if (!q) return null;

  return (
    <div className="space-y-5 animate-fade-up">
      {/* Progress bar */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs font-medium text-ink-secondary">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1 hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Exit quiz
          </button>
          <span>
            Question {currentIndex + 1} of {questions.length}
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
          <div
            className="h-full rounded-full bg-gradient-to-r from-violet-500 to-indigo-500 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Question Card */}
      <article className="surface-card rounded-3xl p-5 shadow-md sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <LanguageBadge language={q.language} compact />
            <span className="rounded-full border border-violet-200 bg-violet-50 px-2.5 py-0.5 text-[11px] font-medium text-violet-700 dark:border-violet-800/60 dark:bg-violet-950/45 dark:text-violet-300">
              {QUESTION_TYPE_LABELS[q.questionType]}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowHint((prev) => !prev)}
            className="btn-glass inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3 text-xs font-medium text-ink-secondary hover:text-ink"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            {showHint ? "Hide Hint" : "Show Hint"}
          </button>
        </div>

        <h2 className="mt-5 font-editorial text-2xl leading-snug text-ink sm:text-[30px]">
          {q.questionText}
        </h2>

        {showHint ? (
          <div className="mt-3 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-200">
            <strong>Hint:</strong> {q.hint}
          </div>
        ) : null}

        {/* Answer textarea + per-question Mic dictation button */}
        <form
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            if (isLast) void handleSubmitQuiz();
            else setCurrentIndex((i) => i + 1);
          }}
          className="mt-6"
        >
          <label
            htmlFor={`quiz-answer-${q.wordId}`}
            className="mb-1.5 block text-[11px] font-semibold tracking-wider text-ink-muted uppercase"
          >
            Your Answer (Type or Tap Mic)
          </label>
          <div className="relative">
            <textarea
              id={`quiz-answer-${q.wordId}`}
              name={`quiz-answer-${currentIndex}`}
              rows={4}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="sentences"
              spellCheck={false}
              data-form-type="other"
              data-lpignore="true"
              data-1p-ignore="true"
              value={currentAnswer}
              onChange={(e) => {
                const val = e.target.value;
                setAnswers((prev) => {
                  const next = [...prev];
                  next[currentIndex] = val;
                  return next;
                });
              }}
              placeholder="Write your answer in English script, or tap the mic button..."
              className="w-full resize-none rounded-2xl border border-hairline bg-[var(--bg)] py-3.5 pr-14 pl-4 text-[15px] leading-relaxed text-ink placeholder:text-ink-muted focus:border-[var(--accent)] focus:ring-3 focus:ring-[var(--ring)] focus:outline-none"
            />

            {micSupported ? (
              <button
                type="button"
                onClick={() => void toggleDictation()}
                aria-label={recording ? "Stop dictation" : "Dictate answer"}
                title={recording ? "Stop recording" : "Speak your answer"}
                className={`absolute right-2.5 bottom-3 flex h-10 w-10 items-center justify-center rounded-xl transition active:scale-95 ${
                  recording
                    ? "bg-red-600 text-white shadow-[0_0_16px_rgba(220,38,38,0.55)] animate-pulse"
                    : "btn-glass text-ink-secondary hover:text-ink"
                }`}
              >
                {recording ? (
                  <MicOff className="h-4 w-4" />
                ) : (
                  <Mic className="h-4 w-4" />
                )}
              </button>
            ) : null}
          </div>

          {recording ? (
            <p className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">
              Recording... tap the mic button again when finished.
            </p>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          <div className="mt-6 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
              disabled={currentIndex === 0 || submitting}
              className="btn-glass inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 text-xs font-medium text-ink disabled:opacity-40"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Previous
            </button>

            {isLast ? (
              <button
                type="submit"
                disabled={submitting}
                className="btn-premium inline-flex min-h-[44px] items-center gap-2 rounded-xl px-6 text-sm font-semibold"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Grading...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4 text-amber-300 dark:text-amber-600" />
                    <span>Submit &amp; Grade</span>
                  </>
                )}
              </button>
            ) : (
              <button
                type="submit"
                disabled={submitting}
                className="btn-premium inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-5 text-sm font-semibold"
              >
                <span>Next</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </div>
        </form>
      </article>
    </div>
  );
}
