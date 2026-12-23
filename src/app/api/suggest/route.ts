import { NextResponse, type NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getLocalSpellingSuggestions } from "@/lib/fuzzy";
import { getAiSpellingSuggestions } from "@/lib/spelling";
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
    limit: searchParams.get("limit") ?? 8,
    spelling: searchParams.get("spelling") ?? "false",
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid suggestion query." },
      { status: 400 }
    );
  }

  if (!parsed.data.q) {
    return NextResponse.json({ suggestions: [], spellingSuggestions: [] });
  }

  try {
    const repo = getWordRepository();
    const suggestions = await repo.suggest(
      parsed.data.q,
      parsed.data.language,
      parsed.data.limit
    );

    const normalizedQuery = normalizeWord(parsed.data.q);
    const hasExactDbMatch = suggestions.some(
      (s) => s.normalized_word === normalizedQuery
    );

    let spellingSuggestions: string[] = [];

    if (!hasExactDbMatch && normalizedQuery.length >= 3) {
      const savedWords = new Set(suggestions.map((s) => s.normalized_word));

      // Instant 0-API local fuzzy lexicon suggestions across English, Hindi/Urdu, and Sanskrit.
      const localMatches = getLocalSpellingSuggestions(
        normalizedQuery,
        parsed.data.language,
        5
      ).filter((w) => w !== normalizedQuery && !savedWords.has(w));

      spellingSuggestions = [...localMatches];

      // Optional LRU-cached lightweight AI spelling correction call (only when explicitly requested after debounce).
      if (parsed.data.spelling && spellingSuggestions.length < 5) {
        const aiMatches = await getAiSpellingSuggestions(
          normalizedQuery,
          parsed.data.language,
          5
        );
        const existing = new Set([normalizedQuery, ...savedWords, ...spellingSuggestions]);
        for (const word of aiMatches) {
          if (!existing.has(word) && spellingSuggestions.length < 5) {
            existing.add(word);
            spellingSuggestions.push(word);
          }
        }
      }
    }

    return NextResponse.json(
      { suggestions, spellingSuggestions },
      {
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (error) {
    console.error("Suggest error:", error);
    return NextResponse.json(
      { error: "Unable to query saved suggestions right now." },
      { status: 500 }
    );
  }
}
