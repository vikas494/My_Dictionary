export type MicAcquireResult =
  | { ok: true; stream: MediaStream }
  | { ok: false; reason: "denied" | "unavailable" | "error"; message: string };

/**
 * Selects the best audio container MIME type supported by the current browser
 * (Chromium/Brave/Android: webm/opus; iOS Safari: mp4).
 */
export function pickBestAudioMimeType(): string {
  if (typeof window === "undefined" || typeof MediaRecorder === "undefined") {
    return "";
  }
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return "";
}

/**
 * Normalizes a recorder MIME type (strips codecs parameter) for Gemini inlineData.
 */
export function normalizeAudioMimeForApi(rawMime: string): string {
  const base = rawMime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (base === "audio/webm" || base === "audio/mp4" || base === "audio/ogg" || base === "audio/mpeg" || base === "audio/wav" || base === "audio/m4a" || base === "audio/x-m4a") {
    return base === "audio/x-m4a" ? "audio/mp4" : base;
  }
  return "audio/webm";
}

export const MEDIA_AUDIO_CONSTRAINTS: MediaStreamConstraints = {
  audio: {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  },
};

/**
 * Acquires a half-duplex audio stream with echoCancellation DISABLED so mobile
 * browsers (Android/iOS) stay on Media/Music volume instead of switching into
 * MODE_IN_COMMUNICATION (phone-call volume).
 */
export async function acquireMediaMicStream(): Promise<MicAcquireResult> {
  if (typeof window === "undefined") {
    return {
      ok: false,
      reason: "unavailable",
      message: "Microphone is not available in this environment.",
    };
  }

  if (
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== "function"
  ) {
    return {
      ok: false,
      reason: "unavailable",
      message:
        "Audio recording is not supported in this browser. You can use Written Test by typing.",
    };
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia(
      MEDIA_AUDIO_CONSTRAINTS
    );
    return { ok: true, stream };
  } catch (error) {
    const name =
      error instanceof DOMException || error instanceof Error
        ? error.name
        : "";

    if (
      name === "NotAllowedError" ||
      name === "PermissionDeniedError" ||
      name === "SecurityError"
    ) {
      return {
        ok: false,
        reason: "denied",
        message:
          "Microphone permission is blocked. Tap the lock/settings icon in your browser address bar → allow Microphone, then reload.",
      };
    }

    if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      return {
        ok: false,
        reason: "unavailable",
        message: "No microphone was detected on this device.",
      };
    }

    return {
      ok: false,
      reason: "error",
      message:
        "Could not start the microphone right now. Close any other app using it and try again.",
    };
  }
}

export const acquirePersistentMicStream = acquireMediaMicStream;

/**
 * Triggers/verifies microphone permission synchronously inside a user tap
 * gesture, then immediately stops all tracks so NO mic track stays open
 * during TTS playback (keeping hardware volume buttons on Media/Music volume).
 */
export async function unlockMicPermissionOnce(): Promise<
  { ok: true } | Extract<MicAcquireResult, { ok: false }>
> {
  const res = await acquireMediaMicStream();
  if (!res.ok) return res;
  stopStreamTracks(res.stream);
  return { ok: true };
}

export function stopStreamTracks(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // ignore
    }
  }
}

/**
 * Unlocks mobile audio playback (speechSynthesis) inside a direct user tap gesture.
 */
export function primeSpeechSynthesis(): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance("");
    u.volume = 0;
    window.speechSynthesis.speak(u);
  } catch {
    // non-blocking
  }
}

export interface VoiceActivityMonitor {
  stop: () => void;
}

/**
 * Lightweight AudioContext + AnalyserNode RMS monitor for real-time voice-level
 * visual feedback and hands-free silence detection (VAD).
 */
export function startVoiceActivityMonitor(
  stream: MediaStream,
  callbacks: {
    onVolume: (rms: number) => void;
    onSpeechStart?: () => void;
    onSilenceAfterSpeech?: () => void;
    onNoSpeechTimeout?: () => void;
    speechThreshold?: number;
    silenceDurationMs?: number;
    noSpeechTimeoutMs?: number;
  }
): VoiceActivityMonitor {
  const speechThreshold = callbacks.speechThreshold ?? 0.028;
  const silenceDurationMs = callbacks.silenceDurationMs ?? 2000;
  const noSpeechTimeoutMs = callbacks.noSpeechTimeoutMs ?? 7000;

  let stopped = false;
  let rafId = 0;
  let audioCtx: AudioContext | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let fired = false;

  const startedAt = Date.now();
  let heardSpeech = false;
  let lastSpeechAt = 0;

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    audioCtx = new AudioCtx();
    if (audioCtx.state === "suspended") {
      void audioCtx.resume().catch(() => {});
    }
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.25;
    source = audioCtx.createMediaStreamSource(stream);
    source.connect(analyser);

    const data = new Uint8Array(analyser.fftSize);

    const tick = () => {
      if (stopped) return;
      analyser.getByteTimeDomainData(data);

      let sumSq = 0;
      for (let i = 0; i < data.length; i++) {
        const centered = ((data[i] ?? 128) - 128) / 128;
        sumSq += centered * centered;
      }
      const rms = Math.sqrt(sumSq / data.length);
      callbacks.onVolume(rms);

      const now = Date.now();

      if (rms >= speechThreshold) {
        if (!heardSpeech) {
          heardSpeech = true;
          callbacks.onSpeechStart?.();
        }
        lastSpeechAt = now;
      } else if (!fired) {
        if (heardSpeech && now - lastSpeechAt >= silenceDurationMs) {
          fired = true;
          callbacks.onSilenceAfterSpeech?.();
          return;
        }
        if (!heardSpeech && now - startedAt >= noSpeechTimeoutMs) {
          fired = true;
          callbacks.onNoSpeechTimeout?.();
          return;
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
  } catch {
    // Graceful fallback if AudioContext fails (manual Done Speaking button still works!)
  }

  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      if (rafId) cancelAnimationFrame(rafId);
      try {
        source?.disconnect();
      } catch {
        // ignore
      }
      if (audioCtx && audioCtx.state !== "closed") {
        void audioCtx.close().catch(() => {});
      }
    },
  };
}
