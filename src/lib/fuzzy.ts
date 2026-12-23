import type { LanguageFilter } from "@/lib/types";

/**
 * Computes optimal string alignment (restricted Damerau-Levenshtein) distance.
 * Catches insertions, deletions, substitutions, and adjacent transpositions
 * (e.g., "dhrma" -> "dharma", "homw" -> "home", "sukon" -> "sukoon").
 */
export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0)
  );

  for (let i = 0; i <= m; i++) {
    dp[i]![0] = i;
  }
  for (let j = 0; j <= n; j++) {
    dp[0]![j] = j;
  }

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1]![j]! + 1, // deletion
        dp[i]![j - 1]! + 1, // insertion
        dp[i - 1]![j - 1]! + cost // substitution
      );
      if (
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        val = Math.min(val, dp[i - 2]![j - 2]! + 1); // transposition
      }
      dp[i]![j] = val;
    }
  }

  return dp[m]![n]!;
}

export function maxFuzzyDistance(length: number): number {
  if (length <= 2) return 0;
  if (length <= 4) return 1;
  if (length <= 7) return 2;
  return 3;
}

export function isCloseTypo(query: string, candidate: string): {
  match: boolean;
  distance: number;
  similarity: number;
} {
  const maxLen = Math.max(query.length, candidate.length);
  if (maxLen === 0) return { match: false, distance: 0, similarity: 0 };

  const maxDist = maxFuzzyDistance(query.length);
  if (Math.abs(query.length - candidate.length) > maxDist + 1) {
    return { match: false, distance: maxLen, similarity: 0 };
  }

  const distance = damerauLevenshtein(query, candidate);
  const similarity = 1 - distance / maxLen;
  const match = distance > 0 && distance <= maxDist && similarity >= 0.52;
  return { match, distance, similarity };
}

// Lightweight curated Romanized seed vocabulary for instant 0-API fuzzy matching
// across English, Hindi/Urdu, and Sanskrit before any AI spelling fallback runs.
const LOCAL_LEXICON: Record<"english" | "hindi_urdu" | "sanskrit", string[]> = {
  english: [
    "home", "homes", "house", "hope", "how", "fog", "mist", "haze", "smog",
    "calm", "peace", "serene", "serenity", "clarity", "ephemeral", "serendipity",
    "resilient", "mellifluous", "eloquent", "ubiquitous", "pragmatic", "ambiguous",
    "benevolent", "candid", "diligent", "empathy", "fortitude", "gratitude",
    "harmony", "integrity", "jubilant", "kindness", "luminous", "melancholy",
    "nostalgia", "optimism", "patience", "quintessential", "radiant", "solitude",
    "tranquil", "vivid", "wisdom", "zeal", "beautiful", "believe", "calendar",
    "definite", "embarrass", "fluorescent", "grateful", "guarantee", "hygiene",
    "independent", "judgment", "knowledge", "leisure", "maintenance", "necessary",
    "occasion", "persevere", "receive", "separate", "tomorrow", "weather",
    "whisper", "wonder", "journey", "memory", "shadow", "silence", "twilight",
  ],
  hindi_urdu: [
    "sukoon", "khwahish", "mehfil", "raabta", "mohabbat", "ishq", "dard",
    "yaadein", "safar", "manzil", "waqt", "zindagi", "duniya", "khushi",
    "gham", "umeed", "bharosa", "dosti", "wafaa", "jahaan", "roshni",
    "andhera", "shaam", "subah", "neend", "khwab", "aawaz", "khamoshi",
    "dhadkan", "ehsaas", "jazbaat", "itminaan", "chain", "qaraar", "aaram",
    "bechaini", "iztiraab", "aarzoo", "tamanna", "hasrat", "chahat", "arman",
    "shukriya", "meharbaan", "dilkash", "haseen", "nazuk", "muskaan", "intezaar",
    "fursat", "tabassum", "guftagu", "mukammal", "junoon", "sukhan", "alfaz",
    "taqdeer", "qismat", "naseeb", "ibtida", "intiha", "kashish", "ruhani",
    "bukani", "tamaasha", "shor", "fiza", "bahaar", "khizaan", "barish",
  ],
  sanskrit: [
    "dharma", "titiksha", "ananda", "sankalpa", "karma", "moksha", "ahimsa",
    "satya", "karuna", "maitri", "mudita", "upeksha", "shanti", "dhairya",
    "kshama", "viveka", "vairagya", "samadhi", "prana", "atman", "brahman",
    "vidya", "jnana", "bhakti", "shraddha", "santosha", "tapas", "swadhyaya",
    "pratibha", "prajna", "sadhana", "abhyasa", "samata", "sthitaprajna",
    "kalyana", "mangala", "shubha", "sundaram", "tejas", "ojas", "manas",
    "buddhi", "chitta", "ahamkara", "maya", "leela", "srishti", "sthiti",
    "pralaya", "nidra", "smriti", "shruti", "sutra", "mantra", "stotra",
    "namaskara", "pranam", "utsaha", "virya", "sahasa", "namrata", "vinaya",
  ],
};

export function getLocalSpellingSuggestions(
  query: string,
  language: LanguageFilter,
  limit = 5
): string[] {
  const normalized = query.trim().toLowerCase();
  if (normalized.length < 3) return [];

  const pools =
    language === "auto"
      ? [
          ...LOCAL_LEXICON.english,
          ...LOCAL_LEXICON.hindi_urdu,
          ...LOCAL_LEXICON.sanskrit,
        ]
      : LOCAL_LEXICON[language];

  const uniqueCandidates = Array.from(new Set(pools));
  const scored: { word: string; distance: number; similarity: number }[] = [];

  for (const candidate of uniqueCandidates) {
    if (candidate === normalized) continue;
    if (candidate.startsWith(normalized) && candidate.length - normalized.length <= 2) {
      scored.push({
        word: candidate,
        distance: candidate.length - normalized.length,
        similarity: 0.92,
      });
      continue;
    }
    const check = isCloseTypo(normalized, candidate);
    if (check.match) {
      scored.push({
        word: candidate,
        distance: check.distance,
        similarity: check.similarity,
      });
    }
  }

  scored.sort(
    (a, b) =>
      a.distance - b.distance ||
      b.similarity - a.similarity ||
      a.word.localeCompare(b.word)
  );

  return scored.slice(0, limit).map((s) => s.word);
}
