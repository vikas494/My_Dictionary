import { NextResponse, type NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { normalizeAudioMimeForApi } from "@/lib/audio-recorder";
import { verifyCsrfOrigin } from "@/lib/csrf";
import { AiServiceError } from "@/lib/gemini";
import { transcribeAudioWithGemini } from "@/lib/quiz-ai";
import { quizAiRateLimiter } from "@/lib/rate-limit";

export const runtime = "nodejs";

const MAX_AUDIO_BYTES = 2 * 1024 * 1024; // 2 MB strict cap

export async function POST(request: NextRequest) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Expected multipart/form-data with audio." },
      { status: 400 }
    );
  }

  const audioFile = formData.get("audio");
  if (!(audioFile instanceof Blob) || audioFile.size === 0) {
    return NextResponse.json(
      { error: "No audio recording received." },
      { status: 400 }
    );
  }

  if (audioFile.size > MAX_AUDIO_BYTES) {
    return NextResponse.json(
      { error: "Audio clip exceeds the 2 MB size limit." },
      { status: 413 }
    );
  }

  const quota = quizAiRateLimiter.consume("global-quiz-ai");
  if (!quota.allowed) {
    return NextResponse.json(
      {
        error: `Voice transcription limit reached. Please retry in ${quota.retryAfterSeconds}s.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(quota.retryAfterSeconds) },
      }
    );
  }

  try {
    const buffer = Buffer.from(await audioFile.arrayBuffer());
    const audioBase64 = buffer.toString("base64");
    const mimeType = normalizeAudioMimeForApi(audioFile.type || "audio/webm");

    const transcript = await transcribeAudioWithGemini(audioBase64, mimeType);
    return NextResponse.json(
      { transcript },
      {
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (error) {
    if (error instanceof AiServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode }
      );
    }
    console.error("Quiz transcribe route error:", error);
    return NextResponse.json(
      { error: "Unable to transcribe audio right now." },
      { status: 500 }
    );
  }
}
