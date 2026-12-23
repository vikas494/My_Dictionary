import type {
  LanguageFilter,
  NewWordInput,
  SearchResponsePayload,
} from "@/lib/types";
import { normalizeContext, normalizeWord } from "@/lib/validation";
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
    languageHint: LanguageFilter,
    contextSentence?: string | null
  ) => Promise<NewWordInput>;
  rateLimiter?: SlidingWindowRateLimiter;
  rateLimitKey?: string;
}

/**
 * Database-first lookup pipeline (supports both standard Word and Context searches):
 * 1. Normalize term (and context sentence if provided) WITHOUT auto-correcting spelling.
 * 2. Check DB first:
 *    - Word mode: matches (normalized_word, language, normalized_context = "").
 *    - Context mode: matches (normalized_word, language, normalized_context).
 *    If found and !forceRefresh, touch metrics and return with ZERO AI calls.
 * 3. Only on cache miss or explicit forceRefresh, check AI quota limiter, call Gemini,
 *    store the structured result in DB, and return.
 */
export async function searchWordDbFirst(
  input: {
    word: string;
    language: LanguageFilter;
    forceRefresh?: boolean;
    contextSentence?: string | null;
  },
  deps: SearchDependencies = {}
): Promise<SearchResponsePayload> {
  const repository = deps.repository ?? getWordRepository();
  const aiLookup = deps.aiLookup ?? lookupWordWithGemini;
  const limiter = deps.rateLimiter ?? aiSearchRateLimiter;
  const limitKey = deps.rateLimitKey ?? "global-ai-search";

  const normalized = normalizeWord(input.word);
  const cleanContext = input.contextSentence?.trim() || null;
  const normalizedCtx = cleanContext ? normalizeContext(cleanContext) : "";

  if (!input.forceRefresh) {
    const cached = await repository.findExact(
      normalized,
      input.language,
      normalizedCtx
    );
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

  const generated = await aiLookup(input.word, input.language, cleanContext);

  // Preserve the user's exact raw normalized word & context so future lookups hit cache immediately.
  const toSave: NewWordInput = {
    ...generated,
    normalized_word: normalized,
    context_sentence: cleanContext,
    normalized_context: normalizedCtx,
  };

  const saved = await repository.upsertWord(toSave);
  return {
    source: "ai",
    word: saved,
  };
}
