import type { LanguageFilter } from "@/lib/types";
import { damerauLevenshtein, getLocalSpellingSuggestions, isCloseTypo } from "@/lib/fuzzy";
import {
  containsNonRomanScript,
  normalizeWord,
  SAFE_WORD_REGEX,
} from "@/lib/validation";

const CACHE_MAX_ENTRIES = 1000;
const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const UPSTREAM_TIMEOUT_MS = 650;

export interface SmartSuggestionItem {
  word: string;
  kind: "autocomplete" | "spelling";
}

interface CacheEntry {
  items: SmartSuggestionItem[];
  expiresAt: number;
}

// Fast in-memory LRU cache keyed by `${language}:${normalizedQuery}`
const suggestCache = new Map<string, CacheEntry>();

// Noise tokens stripped from Google Suggest web queries so only clean dictionary terms remain.
const WEB_NOISE_REGEX =
  /\b(meaning|in hindi|in english|in urdu|in sanskrit|in marathi|in tamil|in telugu|in bengali|in gujarati|in punjabi|in kannada|in malayalam|lyrics|pdf|download|wikipedia|wiki|song|movie|video|status|quotes|shayari|photo|photos|image|images|wallpaper|hd|free|online|near me|definition|synonyms?|antonyms?|pronunciation|translate|translation|app|reddit|youtube|instagram|facebook|twitter|whatsapp|google|amazon|flipkart|price|login|news|today|quiz|game|story|essay|poem|speech|name|names|ringtone|mp3|full form)\b/i;

function getCached(key: string): SmartSuggestionItem[] | null {
  const entry = suggestCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    suggestCache.delete(key);
    return null;
  }
  suggestCache.delete(key);
  suggestCache.set(key, entry);
  return entry.items;
}

function setCached(key: string, items: SmartSuggestionItem[]): void {
  if (suggestCache.size >= CACHE_MAX_ENTRIES) {
    const oldest = suggestCache.keys().next().value;
    if (oldest !== undefined) {
      suggestCache.delete(oldest);
    }
  }
  suggestCache.set(key, {
    items,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

export function clearSpellingSuggestionCache(): void {
  suggestCache.clear();
}

export function cleanSuggestionTerm(raw: string): string | null {
  const normalized = normalizeWord(raw);
  if (!normalized || normalized.length < 2 || normalized.length > 36) {
    return null;
  }
  if (!SAFE_WORD_REGEX.test(normalized) || containsNonRomanScript(normalized)) {
    return null;
  }
  if (WEB_NOISE_REGEX.test(normalized)) {
    return null;
  }
  // Keep strictly single words or clean 2-word dictionary terms.
  const wordCount = normalized.split(" ").filter(Boolean).length;
  if (wordCount < 1 || wordCount > 2) {
    return null;
  }
  return normalized;
}

async function fetchDatamuseAutocomplete(query: string): Promise<string[]> {
  const url = `https://api.datamuse.com/sug?s=${encodeURIComponent(query)}&max=6`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    headers: { Accept: "application/json" },
  });
  if (!res.ok) return [];
  const data = (await res.json()) as Array<{ word?: unknown }>;
  if (!Array.isArray(data)) return [];
  return data
    .map((item) => (typeof item?.word === "string" ? item.word : ""))
    .filter(Boolean);
}

async function fetchDatamuseSpelling(query: string): Promise<string[]> {
  const [spRes, slRes] = await Promise.allSettled([
    fetch(`https://api.datamuse.com/words?sp=${encodeURIComponent(query)}&max=5`, {
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      headers: { Accept: "application/json" },
    }).then((r) => (r.ok ? r.json() : [])),
    fetch(`https://api.datamuse.com/words?sl=${encodeURIComponent(query)}&max=5`, {
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      headers: { Accept: "application/json" },
    }).then((r) => (r.ok ? r.json() : [])),
  ]);

  const out: string[] = [];
  for (const res of [spRes, slRes]) {
    if (res.status === "fulfilled" && Array.isArray(res.value)) {
      for (const item of res.value as Array<{ word?: unknown }>) {
        if (typeof item?.word === "string" && item.word.trim()) {
          out.push(item.word);
        }
      }
    }
  }
  return out;
}

async function fetchGoogleSuggest(query: string): Promise<string[]> {
  const url = `https://suggestqueries.google.com/complete/search?client=firefox&q=${encodeURIComponent(query)}`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    headers: {
      Accept: "application/json",
      "User-Agent": "Mozilla/5.0 (compatible; LexiconApp/1.0)",
    },
  });
  if (!res.ok) return [];
  const data = (await res.json()) as unknown;
  if (!Array.isArray(data) || !Array.isArray(data[1])) return [];
  return data[1].filter((item): item is string => typeof item === "string");
}

function classifySuggestion(
  query: string,
  candidate: string
): "autocomplete" | "spelling" {
  if (candidate.startsWith(query)) {
    return "autocomplete";
  }
  const typo = isCloseTypo(query, candidate);
  if (typo.match) {
    return "spelling";
  }
  return "autocomplete";
}

/**
 * Fast multi-source suggestion pipeline (<150ms typical, ₹0 cost):
 * - Datamuse prefix autocomplete + spelling correction (English & Auto)
 * - Google Suggest filtered to clean Roman-script dictionary terms (All 3 languages)
 * - Local fuzzy Romanized lexicon fallback (0ms offline-safe)
 * - Strict LRU cache (1000 entries, 15m TTL)
 */
export async function getFastWebSuggestions(
  rawQuery: string,
  language: LanguageFilter,
  limit = 6
): Promise<SmartSuggestionItem[]> {
  const normalized = normalizeWord(rawQuery);
  if (normalized.length < 2 || normalized.length > 40) {
    return [];
  }

  const cacheKey = `${language}:${normalized}`;
  const cached = getCached(cacheKey);
  if (cached) {
    return cached.slice(0, limit);
  }

  const shouldUseDatamuse = language === "english" || language === "auto";

  const [dmAutoRes, dmSpellRes, googleRes] = await Promise.allSettled([
    shouldUseDatamuse ? fetchDatamuseAutocomplete(normalized) : Promise.resolve([]),
    shouldUseDatamuse ? fetchDatamuseSpelling(normalized) : Promise.resolve([]),
    fetchGoogleSuggest(normalized),
  ]);

  const rawAutocomplete: string[] = [];
  const rawSpelling: string[] = [];

  if (dmAutoRes.status === "fulfilled") {
    rawAutocomplete.push(...dmAutoRes.value);
  }
  if (googleRes.status === "fulfilled") {
    rawAutocomplete.push(...googleRes.value);
  }
  if (dmSpellRes.status === "fulfilled") {
    rawSpelling.push(...dmSpellRes.value);
  }

  // Always include instant local Romanized fuzzy lexicon (especially helpful for Hindi/Urdu & Sanskrit typos).
  const localFuzzy = getLocalSpellingSuggestions(normalized, language, 5);
  rawSpelling.push(...localFuzzy);

  const seen = new Set<string>([normalized]);
  const autocompleteItems: SmartSuggestionItem[] = [];
  const spellingItems: SmartSuggestionItem[] = [];

  for (const raw of rawAutocomplete) {
    const clean = cleanSuggestionTerm(raw);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    const kind = classifySuggestion(normalized, clean);
    if (kind === "autocomplete") {
      autocompleteItems.push({ word: clean, kind: "autocomplete" });
    } else {
      spellingItems.push({ word: clean, kind: "spelling" });
    }
  }

  for (const raw of rawSpelling) {
    const clean = cleanSuggestionTerm(raw);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    const kind = clean.startsWith(normalized) ? "autocomplete" : "spelling";
    if (kind === "autocomplete") {
      autocompleteItems.push({ word: clean, kind: "autocomplete" });
    } else {
      spellingItems.push({ word: clean, kind: "spelling" });
    }
  }

  // Rank autocomplete: prefer clean single-word prefix matches first
  autocompleteItems.sort((a, b) => {
    const aSingle = a.word.includes(" ") ? 1 : 0;
    const bSingle = b.word.includes(" ") ? 1 : 0;
    if (aSingle !== bSingle) return aSingle - bSingle;
    const aPrefix = a.word.startsWith(normalized) ? 0 : 1;
    const bPrefix = b.word.startsWith(normalized) ? 0 : 1;
    if (aPrefix !== bPrefix) return aPrefix - bPrefix;
    return damerauLevenshtein(normalized, a.word) - damerauLevenshtein(normalized, b.word);
  });

  // Rank spelling fixes: closest edit distance single words first (e.g. "homw" -> "home", "dhrma" -> "dharma")
  spellingItems.sort((a, b) => {
    const aSingle = a.word.includes(" ") ? 1 : 0;
    const bSingle = b.word.includes(" ") ? 1 : 0;
    if (aSingle !== bSingle) return aSingle - bSingle;
    return damerauLevenshtein(normalized, a.word) - damerauLevenshtein(normalized, b.word);
  });

  // Rank: clean prefix autocomplete first, then close spelling corrections.
  const hasCloseSpelling =
    spellingItems[0] && isCloseTypo(normalized, spellingItems[0].word).distance <= 1;

  const combined = hasCloseSpelling
    ? [...spellingItems.slice(0, 3), ...autocompleteItems.slice(0, 4)].slice(0, 7)
    : [...autocompleteItems.slice(0, 4), ...spellingItems.slice(0, 3)].slice(0, 7);

  // Only cache when we received at least one real result (so transient timeouts retry next time).
  if (combined.length > 0) {
    setCached(cacheKey, combined);
  }

  return combined.slice(0, limit);
}

// Keep alias exported for backwards compatibility with any existing imports.
export async function getAiSpellingSuggestions(
  rawQuery: string,
  language: LanguageFilter,
  limit = 5
): Promise<string[]> {
  const items = await getFastWebSuggestions(rawQuery, language, limit);
  return items.map((i) => i.word);
}
