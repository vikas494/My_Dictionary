export type Language = "english" | "hindi_urdu" | "sanskrit";
export type LanguageFilter = "auto" | Language;
export type SortOption = "az" | "za" | "recent";
export type LookupSource = "cache" | "ai";

export interface PartOfSpeech {
  pos: string;
  usage_note: string;
}

export interface ContextualMeaning {
  context: string;
  meaning: string;
}

export interface ExampleSentence {
  sentence: string;
  translation?: string;
}

export interface WordEntry {
  id: string;
  word: string;
  normalized_word: string;
  language: Language;
  context_sentence: string | null;
  normalized_context: string;
  pronunciation_phonetic: string;
  pronunciation_syllables: string;
  pronunciation_ipa: string;
  core_meaning: string;
  parts_of_speech: PartOfSpeech[];
  contextual_meanings: ContextualMeaning[];
  synonyms: string[];
  antonyms: string[];
  examples: ExampleSentence[];
  suggested_correction?: string | null;
  search_count: number;
  created_at: string;
  last_searched_at: string;
}

export interface WordSuggestion {
  id: string;
  word: string;
  normalized_word: string;
  language: Language;
  core_meaning: string;
  search_count: number;
  context_sentence?: string | null;
  matchType?: "exact" | "prefix" | "contains" | "fuzzy";
}

export interface NewWordInput {
  word: string;
  normalized_word: string;
  language: Language;
  context_sentence: string | null;
  normalized_context: string;
  pronunciation_phonetic: string;
  pronunciation_syllables: string;
  pronunciation_ipa: string;
  core_meaning: string;
  parts_of_speech: PartOfSpeech[];
  contextual_meanings: ContextualMeaning[];
  synonyms: string[];
  antonyms: string[];
  examples: ExampleSentence[];
  suggested_correction?: string | null;
}

export interface SearchResponsePayload {
  source: LookupSource;
  word: WordEntry;
}

export interface LanguageMeta {
  id: Language;
  slug: string;
  label: string;
  shortLabel: string;
  description: string;
  speechLang: string;
  sampleWords: string[];
}

export const LANGUAGES: Language[] = ["english", "hindi_urdu", "sanskrit"];

export const LANGUAGE_META: Record<Language, LanguageMeta> = {
  english: {
    id: "english",
    slug: "english",
    label: "English",
    shortLabel: "English",
    description: "Nuanced meanings, etymology-free clarity, and idiomatic usage.",
    speechLang: "en-US",
    sampleWords: ["ephemeral", "serendipity", "mellifluous", "resilient"],
  },
  hindi_urdu: {
    id: "hindi_urdu",
    slug: "hindi-urdu",
    label: "Hindi / Urdu",
    shortLabel: "Hindi/Urdu",
    description: "Romanized Hindustani, shayari, and everyday conversational depth.",
    speechLang: "hi-IN",
    sampleWords: ["sukoon", "khwahish", "mehfil", "raabta"],
  },
  sanskrit: {
    id: "sanskrit",
    slug: "sanskrit",
    label: "Sanskrit",
    shortLabel: "Sanskrit",
    description: "Classical and philosophical concepts transliterated in English script.",
    speechLang: "hi-IN",
    sampleWords: ["dharma", "titiksha", "ananda", "sankalpa"],
  },
};

export function languageFromSlug(slug: string): Language | null {
  switch (slug.toLowerCase()) {
    case "english":
      return "english";
    case "hindi-urdu":
    case "hindi_urdu":
    case "hindi":
    case "urdu":
      return "hindi_urdu";
    case "sanskrit":
      return "sanskrit";
    default:
      return null;
  }
}

export function slugFromLanguage(language: Language): string {
  return LANGUAGE_META[language].slug;
}
