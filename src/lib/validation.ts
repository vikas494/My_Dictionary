import { z } from "zod";
import type { Language } from "@/lib/types";

// Strict English/Latin script pattern allowed for user lookup terms.
export const SAFE_WORD_REGEX = /^[a-zA-Z0-9\s\-']+$/;

// Detects Devanagari, Arabic/Nastaliq, Urdu extensions, and other non-Latin scripts
// where the product requires strictly English/Romanized script.
const NON_ROMAN_SCRIPT_REGEX =
  /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF\u0900-\u097F\u0980-\u0DFF\u0E00-\u0E7F\u1100-\u11FF\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/;

// Fast pre-flight filter for obvious prompt-injection / code payloads.
// Carefully scoped to multi-word directives or syntax so valid single words
// like "select", "system", "ignore", or "override" still work normally.
const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /\bignore\s+(all\s+|any\s+|the\s+)?(previous|prior|above)\s+(instructions?|prompts?|rules?)/i,
  /\bdisregard\s+(all\s+|the\s+)?(previous|prior|above|system)/i,
  /\bforget\s+(all\s+|your\s+)?(previous|prior|above|instructions?|rules?)/i,
  /\b(system|developer)\s+prompt\b/i,
  /\byou\s+are\s+now\b/i,
  /\bact\s+as\s+(a|an)\b/i,
  /\breveal\s+(your|the)\s+(prompt|instructions?|secret|key)/i,
  /\bdrop\s+table\b/i,
  /\bselect\s+from\b/i,
  /\bunion\s+select\b/i,
  /\breturn\s+json\b/i,
  /\brespond\s+with\b/i,
];

export function stripControlChars(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]/g, " ");
}

export function normalizeWord(raw: string): string {
  return stripControlChars(raw).trim().replace(/\s+/g, " ").toLowerCase();
}

export function hasSuspiciousInjectionPattern(value: string): boolean {
  return PROMPT_INJECTION_PATTERNS.some((pattern) => pattern.test(value));
}

export function containsNonRomanScript(value: string): boolean {
  return NON_ROMAN_SCRIPT_REGEX.test(value);
}

export function assertValidWordTerm(raw: string): string {
  const cleaned = stripControlChars(raw).trim().replace(/\s+/g, " ");
  if (cleaned.length < 1 || cleaned.length > 60) {
    throw new Error("Word must be between 1 and 60 characters.");
  }
  if (!SAFE_WORD_REGEX.test(cleaned)) {
    throw new Error(
      "Use English script characters only (letters, numbers, spaces, hyphens, or apostrophes)."
    );
  }
  if (!/[a-zA-Z]/.test(cleaned)) {
    throw new Error("Please enter a valid word containing letters.");
  }
  if (hasSuspiciousInjectionPattern(cleaned)) {
    throw new Error("Please enter a single vocabulary word or short phrase.");
  }
  return cleaned;
}

export const languageSchema = z.enum(["english", "hindi_urdu", "sanskrit"]);
export const languageFilterSchema = z.enum([
  "auto",
  "english",
  "hindi_urdu",
  "sanskrit",
]);
export const sortOptionSchema = z.enum(["az", "za", "recent"]);

export const wordTermSchema = z
  .string()
  .transform((val) => stripControlChars(val).trim().replace(/\s+/g, " "))
  .refine((val) => val.length >= 1 && val.length <= 60, {
    message: "Word must be between 1 and 60 characters.",
  })
  .refine((val) => SAFE_WORD_REGEX.test(val), {
    message:
      "Please use English (Roman) script only: letters, spaces, hyphens, or apostrophes.",
  })
  .refine((val) => /[a-zA-Z]/.test(val), {
    message: "Please enter a word containing letters.",
  })
  .refine((val) => !hasSuspiciousInjectionPattern(val), {
    message:
      "That looks like a command rather than a word. Enter a vocabulary word or short phrase.",
  });

export const searchRequestSchema = z.object({
  word: wordTermSchema,
  language: languageFilterSchema.default("auto"),
  forceRefresh: z.boolean().optional().default(false),
});

export const suggestQuerySchema = z.object({
  q: z
    .string()
    .transform((val) => stripControlChars(val).trim().replace(/\s+/g, " "))
    .refine((val) => val.length <= 60, { message: "Query too long." })
    .refine((val) => val.length === 0 || SAFE_WORD_REGEX.test(val), {
      message: "Invalid characters in search query.",
    }),
  language: languageFilterSchema.default("auto"),
  limit: z.coerce.number().int().min(1).max(20).default(8),
});

export const wordsQuerySchema = z.object({
  language: z.enum(["all", "english", "hindi_urdu", "sanskrit"]).default("all"),
  sort: sortOptionSchema.default("az"),
  q: z
    .string()
    .optional()
    .default("")
    .transform((val) => stripControlChars(val).trim().replace(/\s+/g, " "))
    .refine((val) => val.length <= 60, { message: "Filter query too long." }),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

export const exportQuerySchema = z.object({
  language: z.enum(["all", "english", "hindi_urdu", "sanskrit"]).default("all"),
  format: z.enum(["csv", "json"]).default("csv"),
});

export const uuidParamSchema = z.string().uuid("Invalid word identifier.");

export const bulkDeleteSchema = z.object({
  ids: z
    .array(z.string().uuid("Invalid word identifier."))
    .min(1, "Select at least one word to delete.")
    .max(200, "Cannot delete more than 200 words at once.")
    .transform((ids) => Array.from(new Set(ids))),
});

export const loginRequestSchema = z.object({
  password: z
    .string()
    .min(1, "Password is required.")
    .max(256, "Password is too long."),
});

export const aiWordSuccessSchema = z.object({
  error: z.null().optional(),
  word: z.string().trim().min(1).max(80),
  language: languageSchema,
  pronunciation_phonetic: z.string().trim().min(1).max(160),
  pronunciation_syllables: z.string().trim().max(160).default(""),
  pronunciation_ipa: z.string().trim().min(1).max(160),
  core_meaning: z.string().trim().min(1).max(1200),
  parts_of_speech: z
    .array(
      z.object({
        pos: z.string().trim().min(1).max(60),
        usage_note: z.string().trim().min(1).max(400),
      })
    )
    .min(1)
    .max(8),
  contextual_meanings: z
    .array(
      z.object({
        context: z.string().trim().min(1).max(120),
        meaning: z.string().trim().min(1).max(500),
      })
    )
    .min(1)
    .max(8),
  synonyms: z.array(z.string().trim().min(1).max(60)).max(12),
  antonyms: z.array(z.string().trim().min(1).max(60)).max(12),
  examples: z
    .array(
      z.object({
        sentence: z.string().trim().min(1).max(400),
        translation: z.string().trim().max(400).optional(),
      })
    )
    .min(2)
    .max(4),
});

export const aiWordErrorSchema = z.object({
  error: z.literal("INVALID_WORD"),
  reason: z.string().trim().max(240).optional(),
});

export const aiWordPayloadSchema = z.union([
  aiWordErrorSchema,
  aiWordSuccessSchema,
]);

export function verifyEnglishScriptOnly(
  entry: z.infer<typeof aiWordSuccessSchema>
): boolean {
  const fieldsToCheck: string[] = [
    entry.word,
    entry.pronunciation_phonetic,
    entry.pronunciation_syllables,
    entry.core_meaning,
    ...entry.parts_of_speech.flatMap((p) => [p.pos, p.usage_note]),
    ...entry.contextual_meanings.flatMap((c) => [c.context, c.meaning]),
    ...entry.synonyms,
    ...entry.antonyms,
    ...entry.examples.flatMap((e) =>
      e.translation ? [e.sentence, e.translation] : [e.sentence]
    ),
  ];

  return fieldsToCheck.every((text) => !containsNonRomanScript(text));
}

export function sanitizeDisplayLanguageLabel(language: Language): string {
  switch (language) {
    case "english":
      return "English";
    case "hindi_urdu":
      return "Hindi / Urdu";
    case "sanskrit":
      return "Sanskrit";
  }
}
