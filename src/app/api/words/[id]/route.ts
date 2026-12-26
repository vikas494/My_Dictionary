import { NextResponse, type NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { verifyCsrfOrigin } from "@/lib/csrf";
import {
  AiServiceError,
  InvalidWordError,
  lookupWordWithGemini,
} from "@/lib/gemini";
import { aiSearchRateLimiter } from "@/lib/rate-limit";
import {
  normalizeContext,
  normalizeWord,
  updateWordSchema,
  uuidParamSchema,
} from "@/lib/validation";
import { getWordRepository } from "@/lib/word-repository";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  const { id } = await context.params;
  const parsed = uuidParamSchema.safeParse(id);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid word identifier." },
      { status: 400 }
    );
  }

  try {
    const repo = getWordRepository();
    const word = await repo.getById(parsed.data);
    if (!word) {
      return NextResponse.json({ error: "Word not found." }, { status: 404 });
    }
    return NextResponse.json(
      { word },
      {
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (error) {
    console.error("Get word error:", error);
    return NextResponse.json(
      { error: "Unable to fetch word details." },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  const { id } = await context.params;
  const idParsed = uuidParamSchema.safeParse(id);
  if (!idParsed.success) {
    return NextResponse.json(
      { error: "Invalid word identifier." },
      { status: 400 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsed = updateWordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Please enter valid word details.",
      },
      { status: 400 }
    );
  }

  try {
    const repo = getWordRepository();
    const existing = await repo.getById(idParsed.data);
    if (!existing) {
      return NextResponse.json({ error: "Word not found." }, { status: 404 });
    }

    const normalizedTargetWord = normalizeWord(parsed.data.word);
    const cleanContext = parsed.data.contextSentence;
    const normalizedTargetContext = cleanContext
      ? normalizeContext(cleanContext)
      : "";

    // Check for duplicate (normalized_word, language, normalized_context) excluding current row.
    const conflict = await repo.findConflict(
      normalizedTargetWord,
      parsed.data.language,
      normalizedTargetContext,
      idParsed.data
    );

    if (conflict) {
      return NextResponse.json(
        {
          conflict: true,
          existingWordId: conflict.id,
          existingWord: conflict,
          error: `"${conflict.word}" already exists in this dictionary with the same context.`,
        },
        { status: 409 }
      );
    }

    let aiEntry = undefined;
    if (parsed.data.refetchAi) {
      const quota = aiSearchRateLimiter.consume("global-ai-search");
      if (!quota.allowed) {
        return NextResponse.json(
          {
            error: `AI lookup limit reached (20 new searches/min). Please retry in ${quota.retryAfterSeconds}s.`,
            retryAfterSeconds: quota.retryAfterSeconds,
          },
          {
            status: 429,
            headers: { "Retry-After": String(quota.retryAfterSeconds) },
          }
        );
      }

      aiEntry = await lookupWordWithGemini(
        parsed.data.word,
        parsed.data.language,
        cleanContext
      );
    }

    const updated = await repo.updateWord(idParsed.data, {
      word: parsed.data.word,
      normalized_word: normalizedTargetWord,
      language: parsed.data.language,
      context_sentence: cleanContext,
      normalized_context: normalizedTargetContext,
      suggested_correction: null,
      aiEntry,
    });

    if (!updated) {
      return NextResponse.json({ error: "Word not found." }, { status: 404 });
    }

    return NextResponse.json({
      source: parsed.data.refetchAi ? "ai" : "cache",
      word: updated,
    });
  } catch (error) {
    if (error instanceof InvalidWordError) {
      return NextResponse.json(
        { error: error.message, code: "INVALID_WORD" },
        { status: 422 }
      );
    }
    if (error instanceof AiServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode }
      );
    }
    console.error("Update word error:", error);
    return NextResponse.json(
      { error: "Unable to update word right now." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  const { id } = await context.params;
  const parsed = uuidParamSchema.safeParse(id);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid word identifier." },
      { status: 400 }
    );
  }

  try {
    const repo = getWordRepository();
    const deleted = await repo.deleteById(parsed.data);
    if (!deleted) {
      return NextResponse.json({ error: "Word not found." }, { status: 404 });
    }
    return NextResponse.json({ deleted: true, id: parsed.data });
  } catch (error) {
    console.error("Delete word error:", error);
    return NextResponse.json(
      { error: "Unable to delete word." },
      { status: 500 }
    );
  }
}
