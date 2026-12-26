import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, ilike, inArray, ne, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { words, type WordRow } from "@/db/schema";
import type {
  Language,
  LanguageFilter,
  NewWordInput,
  SortOption,
  WordEntry,
  WordSuggestion,
} from "@/lib/types";
import { normalizeWord } from "@/lib/validation";
import { isCloseTypo } from "@/lib/fuzzy";

export interface WordRepository {
  findExact(
    normalizedWord: string,
    language: LanguageFilter,
    normalizedContext?: string
  ): Promise<WordEntry | null>;
  touchWord(id: string): Promise<WordEntry | null>;
  upsertWord(input: NewWordInput): Promise<WordEntry>;
  suggest(
    query: string,
    language: LanguageFilter,
    limit: number
  ): Promise<WordSuggestion[]>;
  listWords(options: {
    language: "all" | Language;
    sort: SortOption;
    query?: string;
    limit?: number;
  }): Promise<WordEntry[]>;
  getById(id: string): Promise<WordEntry | null>;
  findConflict(
    normalizedWord: string,
    language: Language,
    normalizedContext: string,
    excludeId: string
  ): Promise<WordEntry | null>;
  updateWord(
    id: string,
    patch: {
      word: string;
      normalized_word: string;
      language: Language;
      context_sentence: string | null;
      normalized_context: string;
      suggested_correction?: string | null;
      aiEntry?: NewWordInput;
    }
  ): Promise<WordEntry | null>;
  mergeWords(sourceId: string, targetId: string): Promise<WordEntry | null>;
  deleteById(id: string): Promise<boolean>;
  deleteManyByIds(ids: string[]): Promise<number>;
  countByLanguage(): Promise<Record<Language | "total", number>>;
}

function mapRowToEntry(row: WordRow): WordEntry {
  return {
    id: row.id,
    word: row.word,
    normalized_word: row.normalizedWord,
    language: row.language,
    context_sentence: row.contextSentence ?? null,
    normalized_context: row.normalizedContext ?? "",
    pronunciation_phonetic: row.pronunciationPhonetic,
    pronunciation_syllables: row.pronunciationSyllables ?? "",
    pronunciation_ipa: row.pronunciationIpa,
    core_meaning: row.coreMeaning,
    parts_of_speech: row.partsOfSpeech ?? [],
    contextual_meanings: row.contextualMeanings ?? [],
    synonyms: row.synonyms ?? [],
    antonyms: row.antonyms ?? [],
    examples: row.examples ?? [],
    suggested_correction: row.suggestedCorrection ?? null,
    search_count: row.searchCount,
    created_at:
      row.createdAt instanceof Date
        ? row.createdAt.toISOString()
        : String(row.createdAt),
    last_searched_at:
      row.lastSearchedAt instanceof Date
        ? row.lastSearchedAt.toISOString()
        : String(row.lastSearchedAt),
  };
}

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (match) => `\\${match}`);
}

export class DrizzleWordRepository implements WordRepository {
  async findExact(
    normalizedWord: string,
    language: LanguageFilter,
    normalizedContext = ""
  ): Promise<WordEntry | null> {
    const db = getDb();
    const condition =
      language === "auto"
        ? and(
            eq(words.normalizedWord, normalizedWord),
            eq(words.normalizedContext, normalizedContext)
          )
        : and(
            eq(words.normalizedWord, normalizedWord),
            eq(words.language, language),
            eq(words.normalizedContext, normalizedContext)
          );

    const rows = await db
      .select()
      .from(words)
      .where(condition)
      .orderBy(desc(words.lastSearchedAt), desc(words.searchCount))
      .limit(1);

    const row = rows[0];
    return row ? mapRowToEntry(row) : null;
  }

  async touchWord(id: string): Promise<WordEntry | null> {
    const db = getDb();
    const rows = await db
      .update(words)
      .set({
        searchCount: sql`${words.searchCount} + 1`,
        lastSearchedAt: new Date(),
      })
      .where(eq(words.id, id))
      .returning();

    const row = rows[0];
    return row ? mapRowToEntry(row) : null;
  }

  async upsertWord(input: NewWordInput): Promise<WordEntry> {
    const db = getDb();
    const now = new Date();
    const rows = await db
      .insert(words)
      .values({
        word: input.word,
        normalizedWord: input.normalized_word,
        language: input.language,
        contextSentence: input.context_sentence,
        normalizedContext: input.normalized_context,
        pronunciationPhonetic: input.pronunciation_phonetic,
        pronunciationSyllables: input.pronunciation_syllables,
        pronunciationIpa: input.pronunciation_ipa,
        coreMeaning: input.core_meaning,
        partsOfSpeech: input.parts_of_speech,
        contextualMeanings: input.contextual_meanings,
        synonyms: input.synonyms,
        antonyms: input.antonyms,
        examples: input.examples,
        suggestedCorrection: input.suggested_correction ?? null,
        searchCount: 1,
        createdAt: now,
        lastSearchedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          words.normalizedWord,
          words.language,
          words.normalizedContext,
        ],
        set: {
          word: input.word,
          contextSentence: input.context_sentence,
          pronunciationPhonetic: input.pronunciation_phonetic,
          pronunciationSyllables: input.pronunciation_syllables,
          pronunciationIpa: input.pronunciation_ipa,
          coreMeaning: input.core_meaning,
          partsOfSpeech: input.parts_of_speech,
          contextualMeanings: input.contextual_meanings,
          synonyms: input.synonyms,
          antonyms: input.antonyms,
          examples: input.examples,
          suggestedCorrection: input.suggested_correction ?? null,
          searchCount: sql`${words.searchCount} + 1`,
          lastSearchedAt: now,
        },
      })
      .returning();

    const row = rows[0];
    if (!row) {
      throw new Error("Failed to save word entry to database.");
    }
    return mapRowToEntry(row);
  }

  async suggest(
    query: string,
    language: LanguageFilter,
    limit: number
  ): Promise<WordSuggestion[]> {
    const normalized = normalizeWord(query);
    if (!normalized) {
      return [];
    }

    const db = getDb();
    const escaped = escapeLikePattern(normalized);
    const prefixPattern = `${escaped}%`;
    const containsPattern = `%${escaped}%`;

    const languageFilter =
      language === "auto" ? undefined : eq(words.language, language);
    const matchFilter = or(
      sql`${words.normalizedWord} LIKE ${prefixPattern} ESCAPE '\\'`,
      sql`${words.normalizedWord} LIKE ${containsPattern} ESCAPE '\\'`
    );

    const rows = await db
      .select({
        id: words.id,
        word: words.word,
        normalizedWord: words.normalizedWord,
        language: words.language,
        coreMeaning: words.coreMeaning,
        searchCount: words.searchCount,
        contextSentence: words.contextSentence,
      })
      .from(words)
      .where(languageFilter ? and(languageFilter, matchFilter) : matchFilter)
      .orderBy(
        sql`CASE WHEN ${words.normalizedWord} = ${normalized} THEN 0 WHEN ${words.normalizedWord} LIKE ${prefixPattern} ESCAPE '\\' THEN 1 ELSE 2 END`,
        desc(words.searchCount),
        asc(words.normalizedWord)
      )
      .limit(limit);

    const results: WordSuggestion[] = rows.map((row) => ({
      id: row.id,
      word: row.word,
      normalized_word: row.normalizedWord,
      language: row.language,
      core_meaning: row.coreMeaning,
      search_count: row.searchCount,
      context_sentence: row.contextSentence ?? null,
      matchType:
        row.normalizedWord === normalized
          ? "exact"
          : row.normalizedWord.startsWith(normalized)
            ? "prefix"
            : "contains",
    }));

    // Instant DB fuzzy match fallback (0 AI cost) for typos like "sukon" -> "sukoon", "dhrma" -> "dharma".
    if (results.length < limit && normalized.length >= 3) {
      const seenIds = new Set(results.map((r) => r.id));
      const pool = await db
        .select({
          id: words.id,
          word: words.word,
          normalizedWord: words.normalizedWord,
          language: words.language,
          coreMeaning: words.coreMeaning,
          searchCount: words.searchCount,
          contextSentence: words.contextSentence,
        })
        .from(words)
        .where(languageFilter)
        .orderBy(desc(words.searchCount), desc(words.lastSearchedAt))
        .limit(400);

      const fuzzyHits: { row: (typeof pool)[number]; distance: number; similarity: number }[] = [];
      for (const candidate of pool) {
        if (seenIds.has(candidate.id)) continue;
        const check = isCloseTypo(normalized, candidate.normalizedWord);
        if (check.match) {
          fuzzyHits.push({
            row: candidate,
            distance: check.distance,
            similarity: check.similarity,
          });
        }
      }

      fuzzyHits.sort(
        (a, b) =>
          a.distance - b.distance ||
          b.similarity - a.similarity ||
          b.row.searchCount - a.row.searchCount
      );

      for (const hit of fuzzyHits.slice(0, limit - results.length)) {
        results.push({
          id: hit.row.id,
          word: hit.row.word,
          normalized_word: hit.row.normalizedWord,
          language: hit.row.language,
          core_meaning: hit.row.coreMeaning,
          search_count: hit.row.searchCount,
          context_sentence: hit.row.contextSentence ?? null,
          matchType: "fuzzy",
        });
      }
    }

    return results;
  }

  async listWords(options: {
    language: "all" | Language;
    sort: SortOption;
    query?: string;
    limit?: number;
  }): Promise<WordEntry[]> {
    const db = getDb();
    const conditions = [];

    if (options.language !== "all") {
      conditions.push(eq(words.language, options.language));
    }

    const trimmedQuery = options.query ? normalizeWord(options.query) : "";
    if (trimmedQuery) {
      const escaped = escapeLikePattern(trimmedQuery);
      const pattern = `%${escaped}%`;
      conditions.push(
        or(
          sql`${words.normalizedWord} LIKE ${pattern} ESCAPE '\\'`,
          ilike(words.coreMeaning, pattern),
          sql`EXISTS (SELECT 1 FROM jsonb_array_elements_text(${words.synonyms}) AS syn WHERE LOWER(syn) LIKE ${pattern} ESCAPE '\\')`
        )
      );
    }

    const orderByClauses =
      options.sort === "za"
        ? [desc(words.normalizedWord), asc(words.word)]
        : options.sort === "recent"
          ? [desc(words.lastSearchedAt), desc(words.createdAt)]
          : [asc(words.normalizedWord), asc(words.word)];

    const rows = await db
      .select()
      .from(words)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(...orderByClauses)
      .limit(options.limit ?? 200);

    return rows.map(mapRowToEntry);
  }

  async getById(id: string): Promise<WordEntry | null> {
    const db = getDb();
    const rows = await db.select().from(words).where(eq(words.id, id)).limit(1);
    const row = rows[0];
    return row ? mapRowToEntry(row) : null;
  }

  async findConflict(
    normalizedWord: string,
    language: Language,
    normalizedContext: string,
    excludeId: string
  ): Promise<WordEntry | null> {
    const db = getDb();
    const rows = await db
      .select()
      .from(words)
      .where(
        and(
          eq(words.normalizedWord, normalizedWord),
          eq(words.language, language),
          eq(words.normalizedContext, normalizedContext),
          ne(words.id, excludeId)
        )
      )
      .limit(1);
    const row = rows[0];
    return row ? mapRowToEntry(row) : null;
  }

  async updateWord(
    id: string,
    patch: {
      word: string;
      normalized_word: string;
      language: Language;
      context_sentence: string | null;
      normalized_context: string;
      suggested_correction?: string | null;
      aiEntry?: NewWordInput;
    }
  ): Promise<WordEntry | null> {
    const db = getDb();
    const setPayload = patch.aiEntry
      ? {
          word: patch.word,
          normalizedWord: patch.normalized_word,
          language: patch.language,
          contextSentence: patch.context_sentence,
          normalizedContext: patch.normalized_context,
          pronunciationPhonetic: patch.aiEntry.pronunciation_phonetic,
          pronunciationSyllables: patch.aiEntry.pronunciation_syllables,
          pronunciationIpa: patch.aiEntry.pronunciation_ipa,
          coreMeaning: patch.aiEntry.core_meaning,
          partsOfSpeech: patch.aiEntry.parts_of_speech,
          contextualMeanings: patch.aiEntry.contextual_meanings,
          synonyms: patch.aiEntry.synonyms,
          antonyms: patch.aiEntry.antonyms,
          examples: patch.aiEntry.examples,
          suggestedCorrection: patch.suggested_correction ?? null,
          lastSearchedAt: new Date(),
        }
      : {
          word: patch.word,
          normalizedWord: patch.normalized_word,
          language: patch.language,
          contextSentence: patch.context_sentence,
          normalizedContext: patch.normalized_context,
          suggestedCorrection: patch.suggested_correction ?? null,
          lastSearchedAt: new Date(),
        };

    const rows = await db
      .update(words)
      .set(setPayload)
      .where(eq(words.id, id))
      .returning();

    const row = rows[0];
    return row ? mapRowToEntry(row) : null;
  }

  async mergeWords(sourceId: string, targetId: string): Promise<WordEntry | null> {
    const db = getDb();
    const targetRows = await db
      .select()
      .from(words)
      .where(eq(words.id, targetId))
      .limit(1);
    const target = targetRows[0];
    if (!target) return null;

    const deletedRows = await db
      .delete(words)
      .where(eq(words.id, sourceId))
      .returning({ searchCount: words.searchCount });

    const addedCount = deletedRows[0]?.searchCount ?? 1;
    const updatedRows = await db
      .update(words)
      .set({
        searchCount: sql`${words.searchCount} + ${addedCount}`,
        lastSearchedAt: new Date(),
      })
      .where(eq(words.id, targetId))
      .returning();

    const updated = updatedRows[0];
    return updated ? mapRowToEntry(updated) : null;
  }

  async deleteById(id: string): Promise<boolean> {
    const db = getDb();
    const rows = await db
      .delete(words)
      .where(eq(words.id, id))
      .returning({ id: words.id });
    return rows.length > 0;
  }

  async deleteManyByIds(ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const db = getDb();
    const rows = await db
      .delete(words)
      .where(inArray(words.id, ids))
      .returning({ id: words.id });
    return rows.length;
  }

  async countByLanguage(): Promise<Record<Language | "total", number>> {
    const db = getDb();
    const rows = await db
      .select({
        language: words.language,
        count: sql<number>`count(*)::int`,
      })
      .from(words)
      .groupBy(words.language);

    const counts: Record<Language | "total", number> = {
      english: 0,
      hindi_urdu: 0,
      sanskrit: 0,
      total: 0,
    };

    for (const row of rows) {
      counts[row.language] = Number(row.count);
      counts.total += Number(row.count);
    }

    return counts;
  }
}

/**
 * Isolated in-memory repository used solely for automated unit & integration tests.
 */
export class InMemoryWordRepository implements WordRepository {
  private readonly items: WordEntry[] = [];

  async findExact(
    normalizedWord: string,
    language: LanguageFilter,
    normalizedContext = ""
  ): Promise<WordEntry | null> {
    const matches = this.items.filter(
      (item) =>
        item.normalized_word === normalizedWord &&
        item.normalized_context === normalizedContext &&
        (language === "auto" || item.language === language)
    );
    if (matches.length === 0) return null;
    matches.sort(
      (a, b) =>
        Date.parse(b.last_searched_at) - Date.parse(a.last_searched_at) ||
        b.search_count - a.search_count
    );
    return matches[0] ? { ...matches[0] } : null;
  }

  async touchWord(id: string): Promise<WordEntry | null> {
    const item = this.items.find((entry) => entry.id === id);
    if (!item) return null;
    item.search_count += 1;
    item.last_searched_at = new Date().toISOString();
    return { ...item };
  }

  async upsertWord(input: NewWordInput): Promise<WordEntry> {
    const now = new Date().toISOString();
    const existing = this.items.find(
      (entry) =>
        entry.normalized_word === input.normalized_word &&
        entry.language === input.language &&
        entry.normalized_context === input.normalized_context
    );

    if (existing) {
      existing.word = input.word;
      existing.context_sentence = input.context_sentence;
      existing.pronunciation_phonetic = input.pronunciation_phonetic;
      existing.pronunciation_syllables = input.pronunciation_syllables;
      existing.pronunciation_ipa = input.pronunciation_ipa;
      existing.core_meaning = input.core_meaning;
      existing.parts_of_speech = input.parts_of_speech;
      existing.contextual_meanings = input.contextual_meanings;
      existing.synonyms = input.synonyms;
      existing.antonyms = input.antonyms;
      existing.examples = input.examples;
      existing.search_count += 1;
      existing.last_searched_at = now;
      return { ...existing };
    }

    const created: WordEntry = {
      id: randomUUID(),
      ...input,
      search_count: 1,
      created_at: now,
      last_searched_at: now,
    };
    this.items.push(created);
    return { ...created };
  }

  async suggest(
    query: string,
    language: LanguageFilter,
    limit: number
  ): Promise<WordSuggestion[]> {
    const normalized = normalizeWord(query);
    if (!normalized) return [];

    const direct = this.items
      .filter(
        (item) =>
          (language === "auto" || item.language === language) &&
          item.normalized_word.includes(normalized)
      )
      .sort((a, b) => {
        const rank = (word: string) =>
          word === normalized ? 0 : word.startsWith(normalized) ? 1 : 2;
        const diff = rank(a.normalized_word) - rank(b.normalized_word);
        if (diff !== 0) return diff;
        if (b.search_count !== a.search_count) {
          return b.search_count - a.search_count;
        }
        return a.normalized_word.localeCompare(b.normalized_word);
      })
      .slice(0, limit)
      .map((item): WordSuggestion => ({
        id: item.id,
        word: item.word,
        normalized_word: item.normalized_word,
        language: item.language,
        core_meaning: item.core_meaning,
        search_count: item.search_count,
        context_sentence: item.context_sentence,
        matchType:
          item.normalized_word === normalized
            ? "exact"
            : item.normalized_word.startsWith(normalized)
              ? "prefix"
              : "contains",
      }));

    if (direct.length < limit && normalized.length >= 3) {
      const seen = new Set(direct.map((d) => d.id));
      const fuzzy = this.items
        .filter(
          (item) =>
            !seen.has(item.id) &&
            (language === "auto" || item.language === language)
        )
        .map((item) => ({ item, check: isCloseTypo(normalized, item.normalized_word) }))
        .filter((x) => x.check.match)
        .sort(
          (a, b) =>
            a.check.distance - b.check.distance ||
            b.check.similarity - a.check.similarity
        )
        .slice(0, limit - direct.length)
        .map(({ item }): WordSuggestion => ({
          id: item.id,
          word: item.word,
          normalized_word: item.normalized_word,
          language: item.language,
          core_meaning: item.core_meaning,
          search_count: item.search_count,
          context_sentence: item.context_sentence,
          matchType: "fuzzy",
        }));
      return [...direct, ...fuzzy];
    }

    return direct;
  }

  async listWords(options: {
    language: "all" | Language;
    sort: SortOption;
    query?: string;
    limit?: number;
  }): Promise<WordEntry[]> {
    const trimmed = options.query ? normalizeWord(options.query) : "";
    const filtered = this.items.filter((item) => {
      if (options.language !== "all" && item.language !== options.language) {
        return false;
      }
      if (!trimmed) return true;
      return (
        item.normalized_word.includes(trimmed) ||
        item.core_meaning.toLowerCase().includes(trimmed) ||
        item.synonyms.some((s) => s.toLowerCase().includes(trimmed))
      );
    });

    filtered.sort((a, b) => {
      if (options.sort === "za") {
        return b.normalized_word.localeCompare(a.normalized_word);
      }
      if (options.sort === "recent") {
        return (
          Date.parse(b.last_searched_at) - Date.parse(a.last_searched_at) ||
          Date.parse(b.created_at) - Date.parse(a.created_at)
        );
      }
      return a.normalized_word.localeCompare(b.normalized_word);
    });

    return filtered.slice(0, options.limit ?? 200).map((item) => ({ ...item }));
  }

  async getById(id: string): Promise<WordEntry | null> {
    const found = this.items.find((entry) => entry.id === id);
    return found ? { ...found } : null;
  }

  async findConflict(
    normalizedWord: string,
    language: Language,
    normalizedContext: string,
    excludeId: string
  ): Promise<WordEntry | null> {
    const found = this.items.find(
      (item) =>
        item.id !== excludeId &&
        item.normalized_word === normalizedWord &&
        item.language === language &&
        item.normalized_context === normalizedContext
    );
    return found ? { ...found } : null;
  }

  async updateWord(
    id: string,
    patch: {
      word: string;
      normalized_word: string;
      language: Language;
      context_sentence: string | null;
      normalized_context: string;
      suggested_correction?: string | null;
      aiEntry?: NewWordInput;
    }
  ): Promise<WordEntry | null> {
    const item = this.items.find((entry) => entry.id === id);
    if (!item) return null;
    item.word = patch.word;
    item.normalized_word = patch.normalized_word;
    item.language = patch.language;
    item.context_sentence = patch.context_sentence;
    item.normalized_context = patch.normalized_context;
    item.suggested_correction = patch.suggested_correction ?? null;
    if (patch.aiEntry) {
      item.pronunciation_phonetic = patch.aiEntry.pronunciation_phonetic;
      item.pronunciation_syllables = patch.aiEntry.pronunciation_syllables;
      item.pronunciation_ipa = patch.aiEntry.pronunciation_ipa;
      item.core_meaning = patch.aiEntry.core_meaning;
      item.parts_of_speech = patch.aiEntry.parts_of_speech;
      item.contextual_meanings = patch.aiEntry.contextual_meanings;
      item.synonyms = patch.aiEntry.synonyms;
      item.antonyms = patch.aiEntry.antonyms;
      item.examples = patch.aiEntry.examples;
    }
    item.last_searched_at = new Date().toISOString();
    return { ...item };
  }

  async mergeWords(sourceId: string, targetId: string): Promise<WordEntry | null> {
    const target = this.items.find((entry) => entry.id === targetId);
    if (!target) return null;
    const srcIdx = this.items.findIndex((entry) => entry.id === sourceId);
    const addedCount = srcIdx >= 0 ? (this.items[srcIdx]?.search_count ?? 1) : 1;
    if (srcIdx >= 0) {
      this.items.splice(srcIdx, 1);
    }
    target.search_count += addedCount;
    target.last_searched_at = new Date().toISOString();
    return { ...target };
  }

  async deleteById(id: string): Promise<boolean> {
    const idx = this.items.findIndex((entry) => entry.id === id);
    if (idx === -1) return false;
    this.items.splice(idx, 1);
    return true;
  }

  async deleteManyByIds(ids: string[]): Promise<number> {
    const target = new Set(ids);
    let deleted = 0;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i];
      if (item && target.has(item.id)) {
        this.items.splice(i, 1);
        deleted += 1;
      }
    }
    return deleted;
  }

  async countByLanguage(): Promise<Record<Language | "total", number>> {
    const counts: Record<Language | "total", number> = {
      english: 0,
      hindi_urdu: 0,
      sanskrit: 0,
      total: 0,
    };
    for (const item of this.items) {
      counts[item.language] += 1;
      counts.total += 1;
    }
    return counts;
  }
}

let defaultRepository: WordRepository | null = null;

export function getWordRepository(): WordRepository {
  if (!defaultRepository) {
    defaultRepository = new DrizzleWordRepository();
  }
  return defaultRepository;
}
