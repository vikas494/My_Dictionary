import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { verifyCsrfOrigin } from "@/lib/csrf";
import { AiServiceError } from "@/lib/gemini";
import { generateQuizQuestionsWithGemini } from "@/lib/quiz-ai";
import { selectAdaptiveWords } from "@/lib/quiz-engine";
import {
  getWordsWithMastery,
  getWordsWithMasteryByIds,
} from "@/lib/quiz-repository";
import { quizAiRateLimiter } from "@/lib/rate-limit";

export const runtime = "nodejs";

const generateRequestSchema = z.object({
  mode: z.enum(["voice", "written"]).default("written"),
  languageFilter: z
    .enum(["all", "english", "hindi_urdu", "sanskrit"])
    .default("all"),
  questionCount: z
    .number()
    .int()
    .refine((n) => n === 5 || n === 7 || n === 10, {
      message: "Question count must be 5, 7, or 10.",
    })
    .default(5),
  wordIds: z.array(z.string().uuid()).min(1).max(12).optional(),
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

  const parsed = generateRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Invalid quiz configuration.",
      },
      { status: 400 }
    );
  }

  try {
    let selected;
    if (parsed.data.wordIds && parsed.data.wordIds.length > 0) {
      selected = await getWordsWithMasteryByIds(parsed.data.wordIds);
      if (selected.length === 0) {
        return NextResponse.json(
          {
            error: "None of the words from that past quiz are saved anymore.",
            code: "INSUFFICIENT_WORDS",
          },
          { status: 422 }
        );
      }
    } else {
      const candidates = await getWordsWithMastery(parsed.data.languageFilter);
      if (candidates.length < 3) {
        return NextResponse.json(
          {
            error:
              "Save at least 3 words in this language scope before starting a quiz.",
            code: "INSUFFICIENT_WORDS",
            availableCount: candidates.length,
          },
          { status: 422 }
        );
      }
      const targetCount = Math.min(parsed.data.questionCount, candidates.length);
      selected = selectAdaptiveWords(candidates, targetCount);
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

    const questions = await generateQuizQuestionsWithGemini(selected);

    return NextResponse.json(
      {
        mode: parsed.data.mode,
        languageFilter: parsed.data.languageFilter,
        questions,
      },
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
    console.error("Quiz generate route error:", error);
    return NextResponse.json(
      { error: "Unable to generate quiz right now." },
      { status: 500 }
    );
  }
}
