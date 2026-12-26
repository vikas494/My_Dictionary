export type MicPermissionStatus =
  | { ok: true }
  | {
      ok: false;
      reason: "denied" | "unavailable" | "error";
      message: string;
    };

/**
 * Unlocks mobile audio playback (speechSynthesis) inside a direct user tap gesture.
 */
export function primeSpeechSynthesis(): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance("");
    utterance.volume = 0;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Non-blocking
  }
}

/**
 * Requests microphone access synchronously inside a user tap/click gesture
 * so Android Chrome and iOS Safari show the native permission prompt and
 * expose the Microphone toggle in Site Settings.
 *
 * Immediately stops the temporary stream tracks so SpeechRecognition can
 * claim the microphone cleanly afterwards.
 */
export async function requestMicrophonePermission(): Promise<MicPermissionStatus> {
  if (typeof window === "undefined") {
    return {
      ok: false,
      reason: "unavailable",
      message: "Microphone is not available in this environment.",
    };
  }

  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
    // Some older browsers expose SpeechRecognition without getUserMedia; let SpeechRecognition try.
    return { ok: true };
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const track of stream.getTracks()) {
      track.stop();
    }
    return { ok: true };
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
          "Microphone access is blocked. Tap the lock/settings icon in your browser address bar → Permissions → allow Microphone, then reload.",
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
        "Could not access the microphone right now. Close any other app using the mic and try again.",
    };
  }
}
