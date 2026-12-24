import { NextResponse, type NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getFastWebSuggestions } from "@/lib/spelling";
import { normalizeWord, suggestQuerySchema } from "@/lib/validation";
import { getWordRepository } from "@/lib/word-repository";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  const searchParams = request.nextUrl.searchParams;
  const parsed = suggestQuerySchema.safeParse({
    q: searchParams.get("q") ?? "",
    language: searchParams.get("language") ?? "auto",
    limit: searchParams.get("limit") ?? 7,
    spelling: searchParams.get("spelling") ?? "true",
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid suggestion query." },
      { status: 400 }
    );
  }

  const normalizedQuery = normalizeWord(parsed.data.q);
  if (!normalizedQuery) {
    return NextResponse.json({
      suggestions: [],
      autocompleteSuggestions: [],
      spellingSuggestions: [],
    });
  }

  try {
    const repo = getWordRepository();

    // Run DB saved-word lookup and fast web autocomplete/spell-correction in parallel!
    const [dbSuggestions, webSuggestions] = await Promise.all([
      repo.suggest(normalizedQuery, parsed.data.language, Math.min(4, parsed.data.limit)),
      parsed.data.spelling && normalizedQuery.length >= 2
        ? getFastWebSuggestions(normalizedQuery, parsed.data.language, 6)
        : Promise.resolve([]),
    ]);

    const savedSet = new Set(dbSuggestions.map((s) => s.normalized_word));
    const autocompleteSuggestions: string[] = [];
    const spellingSuggestions: string[] = [];

    for (const item of webSuggestions) {
      if (item.word === normalizedQuery || savedSet.has(item.word)) continue;
      if (item.kind === "autocomplete") {
        autocompleteSuggestions.push(item.word);
      } else {
        spellingSuggestions.push(item.word);
      }
    }

    return NextResponse.json(
      {
        suggestions: dbSuggestions,
        autocompleteSuggestions: autocompleteSuggestions.slice(0, 4),
        spellingSuggestions: spellingSuggestions.slice(0, 4),
      },
      {
        headers: {
          "Cache-Control": "private, max-age=30",
        },
      }
    );
  } catch (error) {
    console.error("Suggest error:", error);
    return NextResponse.json(
      { error: "Unable to query suggestions right now." },
      { status: 500 }
    );
  }
}
