import type {
  LanguageFilter,
  NewWordInput,
  SearchResponsePayload,
} from "@/lib/types";
import { normalizeWord } from "@/lib/validation";
import { lookupWordWithGemini } from "@/lib/gemini";
import { aiSearchRateLimiter, type SlidingWindowRateLimiter } from "@/lib/rate-limit";
import { getWordRepository, type WordRepository } from "@/lib/word-repository";

export class RateLimitExceededError extends Error {
  public readonly retryAfterSeconds: number;

  constructor(message: string, retryAfterSeconds: number) {
    super(message);
    this.name = "RateLimitExceededError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface SearchDependencies {
  repository?: WordRepository;
  aiLookup?: (
    word: string,
    languageHint: LanguageFilter
  ) => Promise<NewWordInput>;
  rateLimiter?: SlidingWindowRateLimiter;
  rateLimitKey?: string;
}

/**
 * Database-first lookup pipeline:
 * 1. Normalize term (trim, collapse whitespace, lowercase).
 * 2. Check DB first; if found and !forceRefresh, touch metrics and return with ZERO AI calls.
 * 3. Only on cache miss or explicit forceRefresh, check AI quota limiter, call Gemini,
 *    store the structured result in DB, and return.
 */
export async function searchWordDbFirst(
  input: {
    word: string;
    language: LanguageFilter;
    forceRefresh?: boolean;
  },
  deps: SearchDependencies = {}
): Promise<SearchResponsePayload> {
  const repository = deps.repository ?? getWordRepository();
  const aiLookup = deps.aiLookup ?? lookupWordWithGemini;
  const limiter = deps.rateLimiter ?? aiSearchRateLimiter;
  const limitKey = deps.rateLimitKey ?? "global-ai-search";

  const normalized = normalizeWord(input.word);

  if (!input.forceRefresh) {
    const cached = await repository.findExact(normalized, input.language);
    if (cached) {
      const updated = (await repository.touchWord(cached.id)) ?? cached;
      return {
        source: "cache",
        word: updated,
      };
    }
  }

  const quota = limiter.consume(limitKey);
  if (!quota.allowed) {
    throw new RateLimitExceededError(
      `AI lookup limit reached (20 new searches/min). Please retry in ${quota.retryAfterSeconds}s.`,
      quota.retryAfterSeconds
    );
  }

  const generated = await aiLookup(input.word, input.language);

  // If the AI normalized the display word differently, keep the user's normalized term
  // so future lookups hit the cache immediately.
  const toSave: NewWordInput = {
    ...generated,
    normalized_word: normalized,
  };

  const saved = await repository.upsertWord(toSave);
  return {
    source: "ai",
    word: saved,
  };
}
