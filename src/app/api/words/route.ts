import { NextResponse, type NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { wordsQuerySchema } from "@/lib/validation";
import { getWordRepository } from "@/lib/word-repository";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  const sp = request.nextUrl.searchParams;
  const parsed = wordsQuerySchema.safeParse({
    language: sp.get("language") ?? "all",
    sort: sp.get("sort") ?? "az",
    q: sp.get("q") ?? "",
    limit: sp.get("limit") ?? 200,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid query parameters." },
      { status: 400 }
    );
  }

  try {
    const repo = getWordRepository();
    const [wordsList, counts] = await Promise.all([
      repo.listWords({
        language: parsed.data.language,
        sort: parsed.data.sort,
        query: parsed.data.q,
        limit: parsed.data.limit,
      }),
      repo.countByLanguage(),
    ]);

    return NextResponse.json(
      { words: wordsList, counts },
      {
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (error) {
    console.error("List words error:", error);
    return NextResponse.json(
      { error: "Unable to load saved words right now." },
      { status: 500 }
    );
  }
}
