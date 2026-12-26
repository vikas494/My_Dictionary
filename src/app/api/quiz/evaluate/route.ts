import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { verifyCsrfOrigin } from "@/lib/csrf";
import { AiServiceError } from "@/lib/gemini";
import { evaluateQuizAnswersWithGemini } from "@/lib/quiz-ai";
import { quizAiRateLimiter } from "@/lib/rate-limit";

export const runtime = "nodejs";

const evaluationItemSchema = z.object({
  wordId: z.string().uuid(),
  word: z.string().min(1).max(80),
  language: z.enum(["english", "hindi_urdu", "sanskrit"]),
  questionType: z.enum([
    "meaning",
    "example_creation",
    "context_scenario",
    "grammar_usage",
    "synonym_antonym",
  ]),
  questionText: z.string().min(1).max(600),
  idealAnswer: z.string().min(1).max(800),
  rubric: z.string().min(1).max(800),
  userAnswer: z.string().max(1000),
});

const evaluateRequestSchema = z.object({
  items: z.array(evaluationItemSchema).min(1).max(12),
});

export async function POST(request: NextRequest) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsed = evaluateRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Invalid answer evaluation payload.",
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
    const evaluations = await evaluateQuizAnswersWithGemini(parsed.data.items);
    return NextResponse.json(
      { evaluations },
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
    console.error("Quiz evaluate route error:", error);
    return NextResponse.json(
      { error: "Unable to evaluate quiz answers right now." },
      { status: 500 }
    );
  }
}
