"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
import {
  acquireMediaMicStream,
  pickBestAudioMimeType,
  stopStreamTracks,
} from "@/lib/audio-recorder";
import { authFetch } from "@/lib/client-auth";
import { LanguageBadge } from "@/components/LanguageBadge";
import {
  QUESTION_TYPE_LABELS,
  type QuizAttemptInput,
  type QuizEvaluationResult,
  type QuizQuestion,
} from "@/lib/quiz-types";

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
  const [transcribing, setTranscribing] = useState(false);
  const [micSupported, setMicSupported] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startedAtRef = useRef(Date.now());
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const discardOnStopRef = useRef(false);
  const mountedRef = useRef(true);
  const activeIndexRef = useRef(0);

  const q = questions[currentIndex];
  const currentAnswer = answers[currentIndex] ?? "";
  const isLast = currentIndex === questions.length - 1;
  const progressPct = Math.round(((currentIndex + 1) / questions.length) * 100);

  activeIndexRef.current = currentIndex;

  const stopDictation = useCallback((discard: boolean) => {
    discardOnStopRef.current = discard;
    const rec = recorderRef.current;
    if (rec && (rec.state === "recording" || rec.state === "paused")) {
      try {
        rec.stop();
      } catch {
        // ignore
      }
    }
    if (discard) {
      recorderRef.current = null;
      setRecording(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    setMicSupported(
      typeof window !== "undefined" && typeof MediaRecorder !== "undefined"
    );
    return () => {
      mountedRef.current = false;
      stopDictation(true);
      if (streamRef.current) {
        stopStreamTracks(streamRef.current);
        streamRef.current = null;
      }
    };
  }, [stopDictation]);

  useEffect(() => {
    setShowHint(false);
    stopDictation(true);
  }, [currentIndex, stopDictation]);

  async function transcribeBlob(blob: Blob, targetIdx: number) {
    if (blob.size < 350) return;
    setTranscribing(true);
    setError(null);
    try {
      const formData = new FormData();
      const mime = blob.type || "audio/webm";
      const ext = mime.includes("mp4") ? "mp4" : mime.includes("ogg") ? "ogg" : "webm";
      formData.append("audio", blob, `dictation.${ext}`);

      const res = await authFetch("/api/quiz/transcribe", {
        method: "POST",
        body: formData,
      });
      const data = (await res.json().catch(() => ({}))) as {
        transcript?: string;
        error?: string;
      };

      if (!res.ok) {
        if (mountedRef.current) {
          setError(data.error ?? "Unable to transcribe audio. Please try typing.");
        }
        return;
      }

      const text = (data.transcript ?? "").trim();
      if (text && mountedRef.current) {
        setAnswers((prev) => {
          const next = [...prev];
          const existing = (next[targetIdx] ?? "").trim();
          next[targetIdx] = existing ? `${existing} ${text}` : text;
          return next;
        });
      }
    } catch {
      if (mountedRef.current) {
        setError("Network error while transcribing voice note.");
      }
    } finally {
      if (mountedRef.current) setTranscribing(false);
    }
  }

  async function toggleDictation() {
    if (recording) {
      stopDictation(false);
      return;
    }
    if (transcribing) return;

    setError(null);

    const acquired = await acquireMediaMicStream();
    if (!acquired.ok) {
      setError(acquired.message);
      return;
    }
    const stream = acquired.stream;
    streamRef.current = stream;

    try {
      const mime = pickBestAudioMimeType();
      const recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      discardOnStopRef.current = false;
      const capturedIdx = activeIndexRef.current;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        recorderRef.current = null;
        if (streamRef.current) {
          stopStreamTracks(streamRef.current);
          streamRef.current = null;
        }
        if (mountedRef.current) setRecording(false);
        if (discardOnStopRef.current || !mountedRef.current) {
          chunksRef.current = [];
          return;
        }
        const blobType = recorder.mimeType || mime || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: blobType });
        chunksRef.current = [];
        void transcribeBlob(blob, capturedIdx);
      };

      recorder.onerror = () => {
        recorderRef.current = null;
        if (streamRef.current) {
          stopStreamTracks(streamRef.current);
          streamRef.current = null;
        }
        if (mountedRef.current) {
          setRecording(false);
          setError("Could not record audio. You can keep typing.");
        }
      };

      recorder.start(250);
      setRecording(true);
    } catch {
      setRecording(false);
      setError("Could not start voice dictation. You can keep typing.");
    }
  }

  async function handleSubmitQuiz() {
    stopDictation(true);
    setSubmitting(true);
    setError(null);

    try {
      const evalRes = await authFetch("/api/quiz/evaluate", {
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
    <div className="mx-auto w-full max-w-2xl min-w-0 space-y-5 animate-fade-up">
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

        <h2 className="mt-5 break-words font-editorial text-2xl leading-snug text-ink sm:text-[30px]">
          {q.questionText}
        </h2>

        {showHint ? (
          <div className="mt-3 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-200">
            <strong>Hint:</strong> {q.hint}
          </div>
        ) : null}

        {/* Answer textarea + per-question MediaRecorder Mic button */}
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
                disabled={transcribing}
                aria-label={
                  transcribing
                    ? "Transcribing audio"
                    : recording
                      ? "Stop dictation"
                      : "Dictate answer"
                }
                title={recording ? "Stop recording" : "Speak your answer"}
                className={`absolute right-2.5 bottom-3 flex h-10 w-10 items-center justify-center rounded-xl transition active:scale-95 disabled:opacity-60 ${
                  recording
                    ? "bg-red-600 text-white shadow-[0_0_16px_rgba(220,38,38,0.55)] animate-pulse"
                    : "btn-glass text-ink-secondary hover:text-ink"
                }`}
              >
                {transcribing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : recording ? (
                  <MicOff className="h-4 w-4" />
                ) : (
                  <Mic className="h-4 w-4" />
                )}
              </button>
            ) : null}
          </div>

          {recording ? (
            <p className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">
              Recording... tap the mic button again to transcribe.
            </p>
          ) : transcribing ? (
            <p className="mt-2 text-xs font-medium text-violet-600 dark:text-violet-400">
              Transcribing your voice into English script...
            </p>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="break-words">{error}</span>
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
                disabled={submitting || transcribing}
                className="btn-premium inline-flex min-h-[44px] items-center gap-2 rounded-xl px-6 text-sm font-semibold disabled:opacity-60"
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
                disabled={submitting || transcribing}
                className="btn-premium inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-5 text-sm font-semibold disabled:opacity-60"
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
