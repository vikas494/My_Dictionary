"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Loader2,
  Mic,
  Pause,
  Play,
  Square,
  Volume2,
} from "lucide-react";
import { LanguageBadge } from "@/components/LanguageBadge";
import {
  acquirePersistentMicStream,
  pickBestAudioMimeType,
  startVoiceActivityMonitor,
  stopStreamTracks,
  type VoiceActivityMonitor,
} from "@/lib/audio-recorder";
import {
  QUESTION_TYPE_LABELS,
  type AudioEvaluationResult,
  type QuizAttemptInput,
  type QuizQuestion,
} from "@/lib/quiz-types";

type VoicePhase =
  | "SPEAKING_QUESTION"
  | "LISTENING"
  | "EVALUATING"
  | "SPEAKING_FEEDBACK"
  | "PAUSED"
  | "FINISHING";

const MAX_ANSWER_MS = 20_000;

export function TalkQuizMode({
  questions,
  micStream,
  onComplete,
  onSwitchToWritten,
  onExit,
}: {
  questions: QuizQuestion[];
  micStream: MediaStream | null;
  onComplete: (attempts: QuizAttemptInput[], durationSec: number) => Promise<void>;
  onSwitchToWritten: () => void;
  onExit: () => void;
}) {
  const [recorderSupported, setRecorderSupported] = useState(true);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [phase, setPhase] = useState<VoicePhase>("SPEAKING_QUESTION");
  const [transcript, setTranscript] = useState("");
  const [lastFeedback, setLastFeedback] =
    useState<AudioEvaluationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [volumeLevel, setVolumeLevel] = useState(0);
  const [speechDetected, setSpeechDetected] = useState(false);

  const startedAtRef = useRef(Date.now());
  const attemptsRef = useRef<QuizAttemptInput[]>([]);
  const mountedRef = useRef(true);
  const pausedRef = useRef(false);
  const indexRef = useRef(0);
  const noSpeechRetriesRef = useRef(0);

  const streamRef = useRef<MediaStream | null>(micStream);
  const ownsStreamRef = useRef(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const vadRef = useRef<VoiceActivityMonitor | null>(null);
  const echoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const maxDurationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const discardOnStopRef = useRef(false);
  const skipRequestedRef = useRef(false);
  const mimeTypeRef = useRef("");

  const currentQuestion = questions[currentIndex];

  useEffect(() => {
    if (micStream && !streamRef.current) {
      streamRef.current = micStream;
    }
  }, [micStream]);

  const clearTimersAndVad = useCallback(() => {
    if (echoTimerRef.current) {
      clearTimeout(echoTimerRef.current);
      echoTimerRef.current = null;
    }
    if (maxDurationTimerRef.current) {
      clearTimeout(maxDurationTimerRef.current);
      maxDurationTimerRef.current = null;
    }
    if (vadRef.current) {
      vadRef.current.stop();
      vadRef.current = null;
    }
    setVolumeLevel(0);
  }, []);

  const stopRecorder = useCallback(
    (discard: boolean) => {
      discardOnStopRef.current = discard;
      clearTimersAndVad();
      const rec = recorderRef.current;
      if (rec) {
        if (rec.state === "recording" || rec.state === "paused") {
          try {
            rec.stop();
          } catch {
            // ignore
          }
        }
        if (discard) {
          recorderRef.current = null;
        }
      }
    },
    [clearTimersAndVad]
  );

  const stopAudioAndRecorder = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    stopRecorder(true);
  }, [stopRecorder]);

  useEffect(() => {
    mountedRef.current = true;
    const hasRecorder =
      typeof window !== "undefined" && typeof MediaRecorder !== "undefined";
    setRecorderSupported(hasRecorder);
    if (hasRecorder) {
      mimeTypeRef.current = pickBestAudioMimeType();
    }

    return () => {
      mountedRef.current = false;
      stopAudioAndRecorder();
      if (ownsStreamRef.current && streamRef.current) {
        stopStreamTracks(streamRef.current);
        streamRef.current = null;
      }
    };
  }, [stopAudioAndRecorder]);

  const ensureActiveStream = useCallback(async (): Promise<MediaStream | null> => {
    const existing = streamRef.current;
    if (existing && existing.getAudioTracks().some((t) => t.readyState === "live")) {
      return existing;
    }
    const res = await acquirePersistentMicStream();
    if (!res.ok) {
      setError(res.message);
      setPaused(true);
      pausedRef.current = true;
      setPhase("PAUSED");
      return null;
    }
    streamRef.current = res.stream;
    ownsStreamRef.current = true;
    return res.stream;
  }, []);

  const speakText = useCallback((text: string, onDone: () => void) => {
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
  }, []);

  const finishQuiz = useCallback(async () => {
    stopAudioAndRecorder();
    if (ownsStreamRef.current && streamRef.current) {
      stopStreamTracks(streamRef.current);
      streamRef.current = null;
    }
    setPhase("FINISHING");
    const elapsedSec = Math.round((Date.now() - startedAtRef.current) / 1000);
    await onComplete(attemptsRef.current, elapsedSec);
  }, [onComplete, stopAudioAndRecorder]);

  const startListeningRef = useRef<() => Promise<void>>(async () => {});
  const askQuestionRef = useRef<(idx: number) => void>(() => {});
  const evaluateAudioBlobRef = useRef<(blob: Blob) => Promise<void>>(
    async () => {}
  );
  const skipCurrentQuestionRef = useRef<() => Promise<void>>(async () => {});

  skipCurrentQuestionRef.current = async () => {
    const idx = indexRef.current;
    const q = questions[idx];
    if (!q) return;

    stopAudioAndRecorder();
    const feedback = `Skipped — remember "${q.word}" means: ${q.idealAnswer}`;
    const spoken = `We skipped ${q.word}. It means ${q.idealAnswer}. Let's keep going.`;

    setTranscript("");
    setLastFeedback({
      wordId: q.wordId,
      transcript: "",
      command: null,
      score: 0,
      isCorrect: false,
      feedback,
      spokenFeedback: spoken,
      idealExample: q.idealAnswer,
    });

    attemptsRef.current.push({
      wordId: q.wordId,
      word: q.word,
      questionType: q.questionType,
      questionText: q.questionText,
      userAnswer: "",
      score: 0,
      isCorrect: false,
      aiFeedback: feedback,
      idealExample: q.idealAnswer,
    });

    setPhase("SPEAKING_FEEDBACK");
    speakText(spoken, () => {
      if (!mountedRef.current || pausedRef.current) return;
      const nextIdx = idx + 1;
      if (nextIdx >= questions.length) {
        void finishQuiz();
      } else {
        indexRef.current = nextIdx;
        noSpeechRetriesRef.current = 0;
        setCurrentIndex(nextIdx);
        setLastFeedback(null);
        askQuestionRef.current(nextIdx);
      }
    });
  };

  evaluateAudioBlobRef.current = async (blob: Blob) => {
    const idx = indexRef.current;
    const q = questions[idx];
    if (!q || !mountedRef.current) return;

    if (blob.size < 400) {
      if (noSpeechRetriesRef.current < 2) {
        noSpeechRetriesRef.current += 1;
        setPhase("SPEAKING_QUESTION");
        speakText("I didn't hear an answer, please try again.", () => {
          echoTimerRef.current = setTimeout(() => {
            if (!pausedRef.current && mountedRef.current) {
              void startListeningRef.current();
            }
          }, 350);
        });
      } else {
        setError("Audio clip was empty. Tap Resume when you're ready to speak.");
        setPaused(true);
        pausedRef.current = true;
        setPhase("PAUSED");
      }
      return;
    }

    setPhase("EVALUATING");
    setError(null);

    try {
      const formData = new FormData();
      const mime = blob.type || mimeTypeRef.current || "audio/webm";
      const ext = mime.includes("mp4") ? "mp4" : mime.includes("ogg") ? "ogg" : "webm";
      formData.append("audio", blob, `answer.${ext}`);
      formData.append(
        "meta",
        JSON.stringify({
          wordId: q.wordId,
          word: q.word,
          language: q.language,
          questionType: q.questionType,
          questionText: q.questionText,
          idealAnswer: q.idealAnswer,
          rubric: q.rubric,
        })
      );

      const res = await fetch("/api/quiz/evaluate-audio", {
        method: "POST",
        body: formData,
      });

      const data = (await res.json().catch(() => ({}))) as {
        evaluation?: AudioEvaluationResult;
        error?: string;
      };

      if (!res.ok || !data.evaluation) {
        setError(data.error ?? "Unable to evaluate your voice answer.");
        setPaused(true);
        pausedRef.current = true;
        setPhase("PAUSED");
        return;
      }

      const ev = data.evaluation;
      setTranscript(ev.transcript);

      // Handle hands-free voice commands returned directly by Gemini
      if (ev.command === "stop") {
        if (attemptsRef.current.length > 0) {
          void finishQuiz();
        } else {
          stopAudioAndRecorder();
          onExit();
        }
        return;
      }

      if (ev.command === "repeat") {
        setPhase("SPEAKING_QUESTION");
        speakText(q.spokenPrompt, () => {
          echoTimerRef.current = setTimeout(() => {
            if (!pausedRef.current && mountedRef.current) {
              void startListeningRef.current();
            }
          }, 350);
        });
        return;
      }

      if (ev.command === "hint") {
        setPhase("SPEAKING_QUESTION");
        speakText(`Here is a hint: ${q.hint}. ${q.spokenPrompt}`, () => {
          echoTimerRef.current = setTimeout(() => {
            if (!pausedRef.current && mountedRef.current) {
              void startListeningRef.current();
            }
          }, 350);
        });
        return;
      }

      if (ev.command === "skip") {
        await skipCurrentQuestionRef.current();
        return;
      }

      // If Gemini detected pure silence
      if (!ev.transcript.trim()) {
        if (noSpeechRetriesRef.current < 2) {
          noSpeechRetriesRef.current += 1;
          setPhase("SPEAKING_QUESTION");
          speakText("I didn't hear an answer, please try again.", () => {
            echoTimerRef.current = setTimeout(() => {
              if (!pausedRef.current && mountedRef.current) {
                void startListeningRef.current();
              }
            }, 350);
          });
        } else {
          setError("No clear speech detected. Tap Resume to try again, or tap Skip.");
          setPaused(true);
          pausedRef.current = true;
          setPhase("PAUSED");
        }
        return;
      }

      setLastFeedback(ev);
      attemptsRef.current.push({
        wordId: q.wordId,
        word: q.word,
        questionType: q.questionType,
        questionText: q.questionText,
        userAnswer: ev.transcript,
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
          askQuestionRef.current(nextIdx);
        }
      });
    } catch {
      setError("Network error while grading voice answer. Tap Resume to retry.");
      setPaused(true);
      pausedRef.current = true;
      setPhase("PAUSED");
    }
  };

  startListeningRef.current = async () => {
    if (!mountedRef.current || pausedRef.current) return;

    const stream = await ensureActiveStream();
    if (!stream || !mountedRef.current || pausedRef.current) return;

    stopRecorder(true);
    setError(null);
    setTranscript("");
    setSpeechDetected(false);
    setPhase("LISTENING");
    chunksRef.current = [];
    discardOnStopRef.current = false;
    skipRequestedRef.current = false;

    try {
      const mime = mimeTypeRef.current;
      const recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        clearTimersAndVad();
        recorderRef.current = null;
        if (skipRequestedRef.current) {
          skipRequestedRef.current = false;
          void skipCurrentQuestionRef.current();
          return;
        }
        if (discardOnStopRef.current || !mountedRef.current || pausedRef.current) {
          chunksRef.current = [];
          return;
        }
        const blobType = recorder.mimeType || mime || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: blobType });
        chunksRef.current = [];
        void evaluateAudioBlobRef.current(blob);
      };

      recorder.onerror = () => {
        clearTimersAndVad();
        setError("Audio recorder encountered an issue. Tap Resume or switch to Written Test.");
        setPaused(true);
        pausedRef.current = true;
        setPhase("PAUSED");
      };

      recorder.start(250);

      // Attach live AudioContext RMS monitor + hands-free silence detection (VAD)
      vadRef.current = startVoiceActivityMonitor(stream, {
        speechThreshold: 0.028,
        silenceDurationMs: 2000,
        noSpeechTimeoutMs: 7000,
        onVolume: (rms) => {
          if (mountedRef.current) {
            setVolumeLevel(Math.min(1, rms * 6.5));
          }
        },
        onSpeechStart: () => {
          if (mountedRef.current) setSpeechDetected(true);
        },
        onSilenceAfterSpeech: () => {
          if (!pausedRef.current && mountedRef.current) {
            stopRecorder(false);
          }
        },
        onNoSpeechTimeout: () => {
          if (pausedRef.current || !mountedRef.current) return;
          stopRecorder(true);
          if (noSpeechRetriesRef.current < 2) {
            noSpeechRetriesRef.current += 1;
            setPhase("SPEAKING_QUESTION");
            speakText("I didn't hear an answer, please try again.", () => {
              echoTimerRef.current = setTimeout(() => {
                if (!pausedRef.current && mountedRef.current) {
                  void startListeningRef.current();
                }
              }, 350);
            });
          } else {
            setError("No speech detected yet. Tap Resume when ready, or tap Skip.");
            setPaused(true);
            pausedRef.current = true;
            setPhase("PAUSED");
          }
        },
      });

      // Hard safety cap of 20s per answer so payload stays well below 2 MB.
      maxDurationTimerRef.current = setTimeout(() => {
        if (!pausedRef.current && mountedRef.current && recorderRef.current) {
          stopRecorder(false);
        }
      }, MAX_ANSWER_MS);
    } catch {
      setError("Could not start audio recording. Switch to Written Test or reload.");
      setPaused(true);
      pausedRef.current = true;
      setPhase("PAUSED");
    }
  };

  askQuestionRef.current = (idx: number) => {
    const q = questions[idx];
    if (!q || !mountedRef.current || pausedRef.current) return;
    stopAudioAndRecorder();
    setSpeechDetected(false);
    setPhase("SPEAKING_QUESTION");
    speakText(q.spokenPrompt, () => {
      echoTimerRef.current = setTimeout(() => {
        if (!pausedRef.current && mountedRef.current) {
          void startListeningRef.current();
        }
      }, 350);
    });
  };

  useEffect(() => {
    if (!recorderSupported || questions.length === 0) return;
    indexRef.current = 0;
    askQuestionRef.current(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recorderSupported]);

  function togglePause() {
    if (paused) {
      pausedRef.current = false;
      setPaused(false);
      setError(null);
      askQuestionRef.current(indexRef.current);
    } else {
      pausedRef.current = true;
      setPaused(true);
      stopAudioAndRecorder();
      setPhase("PAUSED");
    }
  }

  function handleDoneSpeaking() {
    if (phase !== "LISTENING") return;
    if (recorderRef.current && recorderRef.current.state === "recording") {
      stopRecorder(false);
    }
  }

  function handleSkip() {
    if (phase === "LISTENING" && recorderRef.current) {
      skipRequestedRef.current = true;
      stopRecorder(true);
      return;
    }
    void skipCurrentQuestionRef.current();
  }

  if (!recorderSupported) {
    return (
      <div className="surface-card mx-auto w-full max-w-2xl rounded-3xl p-6 text-center sm:p-8 animate-fade-up">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-200 bg-amber-50 text-amber-600 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">
          <Mic className="h-6 w-6" />
        </div>
        <h2 className="font-editorial text-2xl text-ink">
          Audio recording unavailable
        </h2>
        <p className="mx-auto mt-2 max-w-sm text-sm text-ink-secondary">
          This browser doesn&apos;t support MediaRecorder audio capture. Switch
          straight to Written Test to continue.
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

  const orbScale =
    phase === "LISTENING" ? 1 + volumeLevel * 0.24 : phase === "SPEAKING_QUESTION" || phase === "SPEAKING_FEEDBACK" ? 1.04 : 1;

  const orbClass =
    phase === "LISTENING"
      ? "bg-gradient-to-br from-emerald-400 to-teal-600 shadow-[0_0_44px_rgba(16,185,129,0.5)]"
      : phase === "SPEAKING_QUESTION" || phase === "SPEAKING_FEEDBACK"
        ? "bg-gradient-to-br from-violet-500 to-indigo-600 shadow-[0_0_44px_rgba(124,58,237,0.45)]"
        : phase === "EVALUATING" || phase === "FINISHING"
          ? "bg-gradient-to-br from-amber-400 to-orange-500 shadow-[0_0_36px_rgba(245,158,11,0.45)]"
          : "bg-[var(--bg-subtle)] border border-hairline";

  const statusLabel =
    phase === "SPEAKING_QUESTION"
      ? "Quiz Master is speaking..."
      : phase === "LISTENING"
        ? speechDetected
          ? "Hearing you... pause when done"
          : "Listening... speak naturally"
        : phase === "EVALUATING"
          ? "Transcribing & grading..."
          : phase === "SPEAKING_FEEDBACK"
            ? "Coaching feedback..."
            : phase === "FINISHING"
              ? "Saving your scorecard..."
              : "Paused";

  return (
    <div className="surface-card mx-auto flex min-h-[490px] w-full max-w-2xl min-w-0 flex-col justify-between rounded-3xl p-5 shadow-md sm:min-h-[530px] sm:p-8 animate-fade-up">
      {/* Top Progress */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {currentQuestion ? (
            <>
              <LanguageBadge language={currentQuestion.language} compact />
              <span className="rounded-full border border-hairline bg-[var(--bg)] px-2.5 py-0.5 text-[11px] font-medium text-ink-secondary">
                {QUESTION_TYPE_LABELS[currentQuestion.questionType]}
              </span>
            </>
          ) : null}
        </div>
        <span className="shrink-0 text-xs font-semibold text-ink-muted">
          {Math.min(currentIndex + 1, questions.length)} / {questions.length}
        </span>
      </div>

      {/* Center Animated Voice Orb + Live Volume Ring */}
      <div className="my-6 flex flex-col items-center text-center">
        <div className="relative flex h-32 w-32 items-center justify-center">
          {phase === "LISTENING" ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full bg-emerald-400/25 transition-transform duration-75"
              style={{
                transform: `scale(${1 + volumeLevel * 0.45})`,
                opacity: 0.35 + volumeLevel * 0.55,
              }}
            />
          ) : null}
          <div
            style={{ transform: `scale(${orbScale})` }}
            className={`relative flex h-24 w-24 items-center justify-center rounded-full text-white transition-all duration-100 sm:h-28 sm:w-28 ${orbClass}`}
          >
            {phase === "LISTENING" ? (
              <Mic className="h-9 w-9 sm:h-10 sm:w-10" />
            ) : phase === "SPEAKING_QUESTION" ||
              phase === "SPEAKING_FEEDBACK" ? (
              <Volume2 className="h-9 w-9 sm:h-10 sm:w-10" />
            ) : phase === "EVALUATING" || phase === "FINISHING" ? (
              <Loader2 className="h-9 w-9 animate-spin sm:h-10 sm:w-10" />
            ) : (
              <Pause className="h-9 w-9 text-ink-muted sm:h-10 sm:w-10" />
            )}
          </div>
        </div>

        {/* Live volume bar when listening */}
        {phase === "LISTENING" ? (
          <div
            aria-label="Live microphone level"
            className="mt-2 flex h-3 items-center gap-1"
          >
            {[0.3, 0.65, 1, 0.75, 0.35].map((weight, i) => (
              <span
                key={i}
                className="w-1 rounded-full bg-emerald-500 transition-all duration-75"
                style={{
                  height: `${Math.max(4, Math.round(volumeLevel * 14 * weight + 3))}px`,
                }}
              />
            ))}
          </div>
        ) : null}

        <p className="mt-3 text-xs font-semibold tracking-wider text-ink-muted uppercase">
          {statusLabel}
        </p>

        {currentQuestion ? (
          <p className="mt-4 max-w-lg break-words font-editorial text-2xl leading-snug text-ink sm:text-[28px]">
            {currentQuestion.questionText}
          </p>
        ) : null}

        {/* Transcript / Evaluation Feedback */}
        {lastFeedback && phase === "SPEAKING_FEEDBACK" ? (
          <div className="mt-5 w-full max-w-md rounded-2xl border border-hairline bg-[var(--bg)] p-4 text-left text-sm">
            <div className="flex items-center justify-between gap-2">
              <span
                className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  lastFeedback.isCorrect
                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/45 dark:text-emerald-300"
                    : "bg-amber-50 text-amber-700 dark:bg-amber-950/45 dark:text-amber-300"
                }`}
              >
                {lastFeedback.score}/10
              </span>
              {lastFeedback.transcript ? (
                <span className="truncate text-[11px] italic text-ink-muted">
                  &ldquo;{lastFeedback.transcript}&rdquo;
                </span>
              ) : null}
            </div>
            <p className="mt-2 break-words text-ink">{lastFeedback.feedback}</p>
          </div>
        ) : transcript && phase === "EVALUATING" ? (
          <div className="mt-5 w-full max-w-md rounded-2xl border border-emerald-200/70 bg-emerald-50/60 px-4 py-3 text-sm italic text-ink dark:border-emerald-900/50 dark:bg-emerald-950/30">
            &ldquo;{transcript}&rdquo;
          </div>
        ) : phase === "LISTENING" ? (
          <p className="mt-4 max-w-sm text-xs text-ink-muted">
            Works on Brave, Chrome &amp; Safari. Say &ldquo;repeat&rdquo;,
            &ldquo;hint&rdquo;, &ldquo;skip&rdquo;, or &ldquo;stop quiz&rdquo;
            anytime.
          </p>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="mt-4 flex w-full max-w-md items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-left text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="break-words">{error}</span>
          </div>
        ) : null}
      </div>

      {/* Fallback Controls */}
      <div className="flex flex-wrap items-center justify-center gap-2 border-t border-hairline pt-4">
        <button
          type="button"
          onClick={togglePause}
          disabled={phase === "FINISHING" || phase === "EVALUATING"}
          className="btn-glass inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-xs font-medium text-ink disabled:opacity-50"
        >
          {paused ? (
            <Play className="h-3.5 w-3.5" />
          ) : (
            <Pause className="h-3.5 w-3.5" />
          )}
          {paused ? "Resume" : "Pause"}
        </button>

        {phase === "LISTENING" ? (
          <button
            type="button"
            onClick={handleDoneSpeaking}
            className="btn-premium inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold"
          >
            <Check className="h-3.5 w-3.5" />
            Done Speaking
          </button>
        ) : null}

        <button
          type="button"
          onClick={handleSkip}
          disabled={
            phase === "FINISHING" ||
            phase === "EVALUATING" ||
            phase === "SPEAKING_FEEDBACK"
          }
          className="btn-glass inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium text-ink-secondary hover:text-ink disabled:opacity-50"
        >
          Skip
        </button>

        <button
          type="button"
          onClick={() => {
            if (attemptsRef.current.length > 0) {
              void finishQuiz();
            } else {
              stopAudioAndRecorder();
              onExit();
            }
          }}
          disabled={phase === "FINISHING"}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 text-xs font-medium text-red-600 transition hover:bg-red-100 disabled:opacity-50 dark:border-red-900/50 dark:bg-red-950/35 dark:text-red-400"
        >
          <Square className="h-3 w-3 fill-current" />
          Stop Quiz
        </button>
      </div>
    </div>
  );
}
