import { NextResponse, type NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { verifyCsrfOrigin } from "@/lib/csrf";
import { mergeWordsSchema } from "@/lib/validation";
import { getWordRepository } from "@/lib/word-repository";

export const runtime = "nodejs";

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

  const parsed = mergeWordsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Invalid merge request parameters.",
      },
      { status: 400 }
    );
  }

  try {
    const repo = getWordRepository();
    const mergedWord = await repo.mergeWords(
      parsed.data.sourceId,
      parsed.data.targetId
    );
    if (!mergedWord) {
      return NextResponse.json(
        { error: "Target word was not found." },
        { status: 404 }
      );
    }

    return NextResponse.json({
      mergedWord,
      removedId: parsed.data.sourceId,
    });
  } catch (error) {
    console.error("Merge words error:", error);
    return NextResponse.json(
      { error: "Unable to merge words right now." },
      { status: 500 }
    );
  }
}
