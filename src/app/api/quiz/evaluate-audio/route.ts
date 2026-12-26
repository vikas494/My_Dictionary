import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { normalizeAudioMimeForApi } from "@/lib/audio-recorder";
import { verifyCsrfOrigin } from "@/lib/csrf";
import { AiServiceError } from "@/lib/gemini";
import { evaluateAudioAnswerWithGemini } from "@/lib/quiz-ai";
import { quizAiRateLimiter } from "@/lib/rate-limit";

export const runtime = "nodejs";

const MAX_AUDIO_BYTES = 2 * 1024 * 1024; // 2 MB strict cap

const metaSchema = z.object({
  wordId: z.string().uuid(),
  word: z.string().min(1).max(100),
  language: z.enum(["english", "hindi_urdu", "sanskrit"]),
  questionType: z.enum([
    "meaning",
    "example_creation",
    "context_scenario",
    "grammar_usage",
    "synonym_antonym",
  ]),
  questionText: z.string().min(1).max(600),
  idealAnswer: z.string().min(1).max(600),
  rubric: z.string().min(1).max(600),
});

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
      { error: "Expected multipart/form-data with audio and meta." },
      { status: 400 }
    );
  }

  const audioFile = formData.get("audio");
  const rawMeta = formData.get("meta");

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

  if (typeof rawMeta !== "string") {
    return NextResponse.json(
      { error: "Missing quiz question metadata." },
      { status: 400 }
    );
  }

  let parsedMetaJson: unknown;
  try {
    parsedMetaJson = JSON.parse(rawMeta);
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON metadata." },
      { status: 400 }
    );
  }

  const parsedMeta = metaSchema.safeParse(parsedMetaJson);
  if (!parsedMeta.success) {
    return NextResponse.json(
      {
        error:
          parsedMeta.error.issues[0]?.message ?? "Invalid question metadata.",
      },
      { status: 400 }
    );
  }

  const quota = quizAiRateLimiter.consume("global-quiz-ai");
  if (!quota.allowed) {
    return NextResponse.json(
      {
        error: `Quiz AI limit reached. Please retry in ${quota.retryAfterSeconds}s.`,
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

    const evaluation = await evaluateAudioAnswerWithGemini({
      audioBase64,
      mimeType,
      ...parsedMeta.data,
    });

    return NextResponse.json(
      { evaluation },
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
    console.error("Quiz evaluate-audio route error:", error);
    return NextResponse.json(
      { error: "Unable to grade voice answer right now." },
      { status: 500 }
    );
  }
}
