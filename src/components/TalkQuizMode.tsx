"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Loader2,
  Mic,
  MicOff,
  Pause,
  Play,
  Send,
  Square,
  Volume2,
} from "lucide-react";
import { LanguageBadge } from "@/components/LanguageBadge";
import {
  QUESTION_TYPE_LABELS,
  type QuizAttemptInput,
  type QuizEvaluationResult,
  type QuizQuestion,
} from "@/lib/quiz-types";

type VoicePhase =
  | "SPEAKING_QUESTION"
  | "LISTENING"
  | "EVALUATING"
  | "SPEAKING_FEEDBACK"
  | "PAUSED"
  | "FINISHING";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function TalkQuizMode({
  questions,
  onComplete,
  onSwitchToWritten,
  onExit,
}: {
  questions: QuizQuestion[];
  onComplete: (attempts: QuizAttemptInput[], durationSec: number) => Promise<void>;
  onSwitchToWritten: () => void;
  onExit: () => void;
}) {
  const [supported, setSupported] = useState(true);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [phase, setPhase] = useState<VoicePhase>("SPEAKING_QUESTION");
  const [transcript, setTranscript] = useState("");
  const [lastFeedback, setLastFeedback] = useState<QuizEvaluationResult | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);

  const startedAtRef = useRef(Date.now());
  const attemptsRef = useRef<QuizAttemptInput[]>([]);
  const mountedRef = useRef(true);
  const pausedRef = useRef(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const echoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const transcriptRef = useRef("");
  const indexRef = useRef(0);
  const submittingRef = useRef(false);
  const noSpeechRetriesRef = useRef(0);

  const currentQuestion = questions[currentIndex];

  const clearTimers = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (echoTimerRef.current) {
      clearTimeout(echoTimerRef.current);
      echoTimerRef.current = null;
    }
  }, []);

  const stopAudioAndMic = useCallback(() => {
    clearTimers();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.abort();
      } catch {
        // Ignore abort errors
      }
      recognitionRef.current = null;
    }
  }, [clearTimers]);

  useEffect(() => {
    mountedRef.current = true;
    const ctor = getSpeechRecognitionCtor();
    if (!ctor) {
      setSupported(false);
    }
    return () => {
      mountedRef.current = false;
      stopAudioAndMic();
    };
  }, [stopAudioAndMic]);

  const speakText = useCallback(
    (text: string, onDone: () => void) => {
      if (
        !mountedRef.current ||
        typeof window === "undefined" ||
        !("speechSynthesis" in window)
      ) {
        onDone();
        return;
      }

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "en-US";
      utterance.rate = 0.96;

      let finished = false;
      const doneOnce = () => {
        if (finished || !mountedRef.current) return;
        finished = true;
        onDone();
      };

      utterance.onend = doneOnce;
      utterance.onerror = doneOnce;
      window.speechSynthesis.speak(utterance);
    },
    []
  );

  const finishQuiz = useCallback(async () => {
    stopAudioAndMic();
    setPhase("FINISHING");
    const elapsedSec = Math.round((Date.now() - startedAtRef.current) / 1000);
    await onComplete(attemptsRef.current, elapsedSec);
  }, [onComplete, stopAudioAndMic]);

  const evaluateAndAdvanceRef = useRef<(rawAnswer: string) => Promise<void>>(
    async () => {}
  );
  const startListeningRef = useRef<() => void>(() => {});
  const askQuestionRef = useRef<(idx: number) => void>(() => {});

  const handleVoiceCommandOrSubmit = useCallback(
    (raw: string) => {
      const cleaned = raw.trim();
      const lower = cleaned.toLowerCase();
      const q = questions[indexRef.current];
      if (!q) return;

      if (/\b(stop quiz|end quiz|quit quiz)\b/.test(lower)) {
        if (attemptsRef.current.length > 0) {
          void finishQuiz();
        } else {
          stopAudioAndMic();
          onExit();
        }
        return;
      }

      if (/\b(repeat|say again|repeat question)\b/.test(lower)) {
        stopAudioAndMic();
        setTranscript("");
        transcriptRef.current = "";
        setPhase("SPEAKING_QUESTION");
        speakText(q.spokenPrompt, () => {
          echoTimerRef.current = setTimeout(() => {
            if (!pausedRef.current && mountedRef.current) {
              startListeningRef.current();
            }
          }, 350);
        });
        return;
      }

      if (/\b(hint|give me a hint|clue)\b/.test(lower)) {
        stopAudioAndMic();
        setTranscript("");
        transcriptRef.current = "";
        setPhase("SPEAKING_QUESTION");
        speakText(`Here is a hint: ${q.hint}. ${q.spokenPrompt}`, () => {
          echoTimerRef.current = setTimeout(() => {
            if (!pausedRef.current && mountedRef.current) {
              startListeningRef.current();
            }
          }, 350);
        });
        return;
      }

      if (/\bskip\b/.test(lower) && cleaned.split(/\s+/).length <= 3) {
        void evaluateAndAdvanceRef.current("[skipped]");
        return;
      }

      void evaluateAndAdvanceRef.current(cleaned);
    },
    [finishQuiz, onExit, questions, speakText, stopAudioAndMic]
  );

  startListeningRef.current = () => {
    if (!mountedRef.current || pausedRef.current) return;
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setSupported(false);
      return;
    }

    stopAudioAndMic();
    setPhase("LISTENING");
    setError(null);
    setTranscript("");
    transcriptRef.current = "";
    submittingRef.current = false;

    try {
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = "en-IN";
      recognitionRef.current = rec;

      rec.onresult = (event) => {
        if (!mountedRef.current || submittingRef.current) return;
        let combined = "";
        for (let i = 0; i < event.results.length; i++) {
          combined += event.results[i]?.[0]?.transcript ?? "";
        }
        const trimmed = combined.trim();
        transcriptRef.current = trimmed;
        setTranscript(trimmed);

        if (silenceTimerRef.current) {
          clearTimeout(silenceTimerRef.current);
        }

        // Auto end-of-speech detection: submit after 2.2s of silence once user spoke.
        if (trimmed.length > 0) {
          silenceTimerRef.current = setTimeout(() => {
            if (submittingRef.current || !mountedRef.current || pausedRef.current) {
              return;
            }
            submittingRef.current = true;
            try {
              rec.stop();
            } catch {
              // ignore
            }
            handleVoiceCommandOrSubmit(transcriptRef.current);
          }, 2200);
        }
      };

      rec.onerror = (event) => {
        const errCode = event.error ?? "";

        // Never treat aborted or silence as a permission error!
        if (errCode === "aborted") {
          return;
        }

        if (errCode === "no-speech") {
          if (
            !submittingRef.current &&
            !pausedRef.current &&
            mountedRef.current &&
            transcriptRef.current.length === 0
          ) {
            if (noSpeechRetriesRef.current < 2) {
              noSpeechRetriesRef.current += 1;
              stopAudioAndMic();
              setPhase("SPEAKING_QUESTION");
              speakText("I didn't catch that, please try again.", () => {
                echoTimerRef.current = setTimeout(() => {
                  if (!pausedRef.current && mountedRef.current) {
                    startListeningRef.current();
                  }
                }, 350);
              });
            } else {
              setError("No speech detected. Tap Resume when ready, or say your answer clearly.");
              setPaused(true);
              pausedRef.current = true;
              setPhase("PAUSED");
            }
          }
          return;
        }

        if (
          errCode === "not-allowed" ||
          errCode === "service-not-allowed" ||
          errCode === "audio-capture"
        ) {
          setError(
            errCode === "audio-capture"
              ? "No microphone input detected. Check your device mic and try again."
              : "Microphone permission is blocked. Tap the address bar lock/settings icon → Permissions → allow Microphone, then reload."
          );
          setPaused(true);
          pausedRef.current = true;
          setPhase("PAUSED");
        }
      };

      rec.onend = () => {
        if (
          !submittingRef.current &&
          !pausedRef.current &&
          mountedRef.current &&
          transcriptRef.current.length > 0
        ) {
          submittingRef.current = true;
          handleVoiceCommandOrSubmit(transcriptRef.current);
        }
      };

      try {
        rec.start();
      } catch (err) {
        const name = err instanceof Error ? err.name : "";
        if (name !== "InvalidStateError") {
          setError("Could not start microphone. Tap Pause/Resume or switch to Written Test.");
        }
      }
    } catch {
      setError("Could not start microphone. Try tapping Send or switch to Written Test.");
    }
  };

  evaluateAndAdvanceRef.current = async (rawAnswer: string) => {
    const idx = indexRef.current;
    const q = questions[idx];
    if (!q) return;

    stopAudioAndMic();
    setPhase("EVALUATING");
    setError(null);

    try {
      const res = await fetch("/api/quiz/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: [
            {
              wordId: q.wordId,
              word: q.word,
              language: q.language,
              questionType: q.questionType,
              questionText: q.questionText,
              idealAnswer: q.idealAnswer,
              rubric: q.rubric,
              userAnswer: rawAnswer,
            },
          ],
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        evaluations?: QuizEvaluationResult[];
        error?: string;
      };

      if (!res.ok || !data.evaluations?.[0]) {
        setError(data.error ?? "Unable to grade answer. Try again.");
        setPhase("PAUSED");
        setPaused(true);
        pausedRef.current = true;
        return;
      }

      const ev = data.evaluations[0];
      setLastFeedback(ev);

      attemptsRef.current.push({
        wordId: q.wordId,
        word: q.word,
        questionType: q.questionType,
        questionText: q.questionText,
        userAnswer: rawAnswer === "[skipped]" ? "" : rawAnswer,
        score: ev.score,
        isCorrect: ev.isCorrect,
        aiFeedback: ev.feedback,
        idealExample: ev.idealExample,
      });

      setPhase("SPEAKING_FEEDBACK");
      speakText(ev.spokenFeedback, () => {
        if (!mountedRef.current || pausedRef.current) return;
        const nextIdx = idx + 1;
        if (nextIdx >= questions.length) {
          void finishQuiz();
        } else {
          indexRef.current = nextIdx;
          noSpeechRetriesRef.current = 0;
          setCurrentIndex(nextIdx);
          setLastFeedback(null);
          setTranscript("");
          transcriptRef.current = "";
          askQuestionRef.current(nextIdx);
        }
      });
    } catch {
      setError("Network error while grading. Please retry or exit.");
      setPhase("PAUSED");
      setPaused(true);
      pausedRef.current = true;
    }
  };

  askQuestionRef.current = (idx: number) => {
    const q = questions[idx];
    if (!q || !mountedRef.current || pausedRef.current) return;
    stopAudioAndMic();
    setPhase("SPEAKING_QUESTION");
    speakText(q.spokenPrompt, () => {
      echoTimerRef.current = setTimeout(() => {
        if (!pausedRef.current && mountedRef.current) {
          startListeningRef.current();
        }
      }, 350);
    });
  };

  // Start Question 1 immediately after launch tap (which already unlocked audio/mic!)
  useEffect(() => {
    if (!supported || questions.length === 0) return;
    indexRef.current = 0;
    askQuestionRef.current(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supported]);

  function togglePause() {
    if (paused) {
      pausedRef.current = false;
      setPaused(false);
      askQuestionRef.current(indexRef.current);
    } else {
      pausedRef.current = true;
      setPaused(true);
      stopAudioAndMic();
      setPhase("PAUSED");
    }
  }

  function handleManualSend() {
    if (transcriptRef.current.trim()) {
      submittingRef.current = true;
      handleVoiceCommandOrSubmit(transcriptRef.current);
    } else {
      void evaluateAndAdvanceRef.current("[skipped]");
    }
  }

  if (!supported) {
    return (
      <div className="surface-card rounded-3xl p-8 text-center animate-fade-up">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-200 bg-amber-50 text-amber-600 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">
          <MicOff className="h-6 w-6" />
        </div>
        <h2 className="font-editorial text-2xl text-ink">
          Voice recognition not supported here
        </h2>
        <p className="mx-auto mt-2 max-w-sm text-sm text-ink-secondary">
          Your browser doesn&apos;t support the Web Speech Recognition API. Try
          Chrome/Edge on Android or desktop, or switch straight to Written Test.
        </p>
        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={onSwitchToWritten}
            className="btn-premium min-h-[46px] rounded-2xl px-6 text-sm font-semibold"
          >
            Switch to Written Test
          </button>
          <button
            type="button"
            onClick={onExit}
            className="btn-glass min-h-[46px] rounded-2xl px-5 text-sm font-medium text-ink"
          >
            Back to Quiz Hub
          </button>
        </div>
      </div>
    );
  }

  const orbClass =
    phase === "LISTENING"
      ? "bg-gradient-to-br from-emerald-400 to-teal-600 shadow-[0_0_48px_rgba(16,185,129,0.55)] scale-105 animate-pulse"
      : phase === "SPEAKING_QUESTION" || phase === "SPEAKING_FEEDBACK"
        ? "bg-gradient-to-br from-violet-500 to-indigo-600 shadow-[0_0_44px_rgba(124,58,237,0.5)] scale-105"
        : phase === "EVALUATING" || phase === "FINISHING"
          ? "bg-gradient-to-br from-amber-400 to-orange-500 shadow-[0_0_36px_rgba(245,158,11,0.45)]"
          : "bg-[var(--bg-subtle)] border border-hairline";

  const statusLabel =
    phase === "SPEAKING_QUESTION"
      ? "Quiz Master is speaking..."
      : phase === "LISTENING"
        ? "Listening... speak naturally"
        : phase === "EVALUATING"
          ? "Grading your answer..."
          : phase === "SPEAKING_FEEDBACK"
            ? "Coaching feedback..."
            : phase === "FINISHING"
              ? "Saving your scorecard..."
              : "Paused";

  return (
    <div className="surface-card flex min-h-[520px] flex-col justify-between rounded-3xl p-6 shadow-md sm:p-8 animate-fade-up">
      {/* Top Progress */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {currentQuestion ? (
            <>
              <LanguageBadge language={currentQuestion.language} compact />
              <span className="rounded-full border border-hairline bg-[var(--bg)] px-2.5 py-0.5 text-[11px] font-medium text-ink-secondary">
                {QUESTION_TYPE_LABELS[currentQuestion.questionType]}
              </span>
            </>
          ) : null}
        </div>
        <span className="text-xs font-semibold text-ink-muted">
          {Math.min(currentIndex + 1, questions.length)} / {questions.length}
        </span>
      </div>

      {/* Center Animated Voice Orb & Live Transcript */}
      <div className="my-6 flex flex-col items-center text-center">
        <div
          className={`flex h-28 w-28 items-center justify-center rounded-full text-white transition-all duration-300 ${orbClass}`}
        >
          {phase === "LISTENING" ? (
            <Mic className="h-10 w-10" />
          ) : phase === "SPEAKING_QUESTION" || phase === "SPEAKING_FEEDBACK" ? (
            <Volume2 className="h-10 w-10" />
          ) : phase === "EVALUATING" || phase === "FINISHING" ? (
            <Loader2 className="h-10 w-10 animate-spin" />
          ) : (
            <Pause className="h-10 w-10 text-ink-muted" />
          )}
        </div>

        <p className="mt-4 text-xs font-semibold tracking-wider text-ink-muted uppercase">
          {statusLabel}
        </p>

        {currentQuestion ? (
          <p className="mt-4 max-w-lg font-editorial text-2xl leading-snug text-ink sm:text-[28px]">
            {currentQuestion.questionText}
          </p>
        ) : null}

        {/* Live Transcript or Feedback */}
        {lastFeedback && phase === "SPEAKING_FEEDBACK" ? (
          <div className="mt-5 w-full max-w-md rounded-2xl border border-hairline bg-[var(--bg)] p-4 text-sm">
            <span
              className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                lastFeedback.isCorrect
                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/45 dark:text-emerald-300"
                  : "bg-amber-50 text-amber-700 dark:bg-amber-950/45 dark:text-amber-300"
              }`}
            >
              {lastFeedback.score}/10
            </span>
            <p className="mt-2 text-ink">{lastFeedback.feedback}</p>
          </div>
        ) : transcript ? (
          <div className="mt-5 w-full max-w-md rounded-2xl border border-emerald-200/70 bg-emerald-50/60 px-4 py-3 text-sm italic text-ink dark:border-emerald-900/50 dark:bg-emerald-950/30">
            &ldquo;{transcript}&rdquo;
          </div>
        ) : phase === "LISTENING" ? (
          <p className="mt-4 text-xs text-ink-muted">
            Say &ldquo;repeat&rdquo;, &ldquo;hint&rdquo;, &ldquo;skip&rdquo;, or &ldquo;stop quiz&rdquo; anytime.
          </p>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="mt-4 flex max-w-md items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}
      </div>

      {/* Discrete Fallback Controls */}
      <div className="flex flex-wrap items-center justify-center gap-2.5 border-t border-hairline pt-4">
        <button
          type="button"
          onClick={togglePause}
          disabled={phase === "FINISHING" || phase === "EVALUATING"}
          className="btn-glass inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-medium text-ink disabled:opacity-50"
        >
          {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
          {paused ? "Resume" : "Pause"}
        </button>

        {phase === "LISTENING" ? (
          <button
            type="button"
            onClick={handleManualSend}
            className="btn-premium inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-semibold"
          >
            <Send className="h-3.5 w-3.5" />
            {transcript ? "Send Now" : "Skip"}
          </button>
        ) : null}

        <button
          type="button"
          onClick={() => {
            if (attemptsRef.current.length > 0) {
              void finishQuiz();
            } else {
              stopAudioAndMic();
              onExit();
            }
          }}
          disabled={phase === "FINISHING"}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 text-xs font-medium text-red-600 transition hover:bg-red-100 disabled:opacity-50 dark:border-red-900/50 dark:bg-red-950/35 dark:text-red-400"
        >
          <Square className="h-3 w-3 fill-current" />
          Stop Quiz
        </button>
      </div>
    </div>
  );
}
