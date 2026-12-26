import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { verifyCsrfOrigin } from "@/lib/csrf";
import { saveCompletedQuiz } from "@/lib/quiz-repository";

export const runtime = "nodejs";

const attemptSchema = z.object({
  wordId: z.string().uuid(),
  word: z.string().min(1).max(80),
  questionType: z.enum([
    "meaning",
    "example_creation",
    "context_scenario",
    "grammar_usage",
    "synonym_antonym",
  ]),
  questionText: z.string().min(1).max(600),
  userAnswer: z.string().max(1000),
  score: z.number().int().min(0).max(10),
  isCorrect: z.boolean(),
  aiFeedback: z.string().max(1000),
  idealExample: z.string().max(1000).optional(),
});

const completeRequestSchema = z.object({
  mode: z.enum(["voice", "written"]),
  languageFilter: z.enum(["all", "english", "hindi_urdu", "sanskrit"]),
  durationSec: z.number().int().min(0).max(7200),
  attempts: z.array(attemptSchema).min(1).max(12),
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

  const parsed = completeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Invalid quiz completion payload.",
      },
      { status: 400 }
    );
  }

  try {
    const result = await saveCompletedQuiz(parsed.data);
    return NextResponse.json(result, {
      headers: {
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("Quiz complete error:", error);
    return NextResponse.json(
      { error: "Unable to save quiz results right now." },
      { status: 500 }
    );
  }
}
