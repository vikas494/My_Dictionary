import { z } from "zod";
import type { Language } from "@/lib/types";

// Strict English/Latin script pattern allowed for user lookup terms.
export const SAFE_WORD_REGEX = /^[a-zA-Z0-9\s\-']+$/;

// Safe English/Latin script pattern for natural Context sentences.
export const SAFE_CONTEXT_REGEX = /^[a-zA-Z0-9\s.,?!'"()\-:;]+$/;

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

export function normalizeContext(raw: string): string {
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

export const contextSentenceSchema = z
  .string()
  .transform((val) => stripControlChars(val).trim().replace(/\s+/g, " "))
  .refine((val) => val.length >= 3 && val.length <= 500, {
    message: "Context sentence must be between 3 and 500 characters.",
  })
  .refine((val) => SAFE_CONTEXT_REGEX.test(val), {
    message:
      "Please write the context sentence in English (Roman) script with standard punctuation only.",
  })
  .refine((val) => /[a-zA-Z]/.test(val), {
    message: "Context sentence must contain letters.",
  })
  .refine((val) => !hasSuspiciousInjectionPattern(val), {
    message:
      "Context sentence contains disallowed instruction patterns. Enter a natural sentence instead.",
  });

export const searchRequestSchema = z
  .object({
    word: wordTermSchema,
    language: languageFilterSchema.default("auto"),
    forceRefresh: z.boolean().optional().default(false),
    mode: z.enum(["word", "context"]).optional().default("word"),
    contextSentence: z.string().nullish(),
  })
  .superRefine((data, ctx) => {
    const rawContext = (data.contextSentence ?? "").trim();
    if (data.mode === "context" && rawContext.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["contextSentence"],
        message: "Please enter the sentence where this word appears.",
      });
      return;
    }
    if (rawContext.length > 0) {
      const checked = contextSentenceSchema.safeParse(rawContext);
      if (!checked.success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["contextSentence"],
          message:
            checked.error.issues[0]?.message ?? "Invalid context sentence.",
        });
      }
    }
  })
  .transform((data) => {
    const rawContext = (data.contextSentence ?? "").trim();
    const cleanedContext =
      rawContext.length > 0
        ? stripControlChars(rawContext).trim().replace(/\s+/g, " ")
        : null;
    return {
      word: data.word,
      language: data.language,
      forceRefresh: data.forceRefresh,
      mode: cleanedContext ? ("context" as const) : ("word" as const),
      contextSentence: cleanedContext,
    };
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
  spelling: z
    .enum(["true", "false", "1", "0"])
    .optional()
    .default("false")
    .transform((val) => val === "true" || val === "1"),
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

export const updateWordSchema = z
  .object({
    word: wordTermSchema,
    language: languageSchema,
    contextSentence: z.string().nullish(),
    refetchAi: z.boolean().optional().default(false),
  })
  .superRefine((data, ctx) => {
    const rawContext = (data.contextSentence ?? "").trim();
    if (rawContext.length > 0) {
      const checked = contextSentenceSchema.safeParse(rawContext);
      if (!checked.success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["contextSentence"],
          message:
            checked.error.issues[0]?.message ?? "Invalid context sentence.",
        });
      }
    }
  })
  .transform((data) => {
    const rawContext = (data.contextSentence ?? "").trim();
    const cleanedContext =
      rawContext.length > 0
        ? stripControlChars(rawContext).trim().replace(/\s+/g, " ")
        : null;
    return {
      word: data.word,
      language: data.language,
      contextSentence: cleanedContext,
      refetchAi: data.refetchAi,
    };
  });

export const mergeWordsSchema = z
  .object({
    sourceId: z.string().uuid("Invalid source word identifier."),
    targetId: z.string().uuid("Invalid target word identifier."),
  })
  .refine((data) => data.sourceId !== data.targetId, {
    message: "Source and target words must be different.",
  });

export const loginRequestSchema = z.object({
  password: z
    .string()
    .min(1, "Password is required.")
    .max(256, "Password is too long."),
});

function coerceLanguage(value: unknown): Language | null {
  if (typeof value !== "string") return null;
  const cleaned = value.trim().toLowerCase().replace(/[\s\-/]+/g, "_");
  if (cleaned === "english" || cleaned === "en") return "english";
  if (
    cleaned === "hindi_urdu" ||
    cleaned === "hindi" ||
    cleaned === "urdu" ||
    cleaned === "hindustani"
  ) {
    return "hindi_urdu";
  }
  if (cleaned === "sanskrit" || cleaned === "sa") return "sanskrit";
  return null;
}

const resilientText = (maxLen: number) =>
  z
    .string()
    .nullish()
    .transform((v) => (v ?? "").trim().slice(0, maxLen));

const optionalResilientText = (maxLen: number) =>
  z
    .string()
    .nullish()
    .transform((v) => {
      const trimmed = (v ?? "").trim().slice(0, maxLen);
      return trimmed.length > 0 ? trimmed : undefined;
    });

export const aiWordSuccessSchema = z.object({
  error: z.string().nullish(),
  reason: z.string().nullish(),
  word: z.string().trim().min(1).transform((v) => v.slice(0, 80)),
  language: z.preprocess(coerceLanguage, languageSchema),
  pronunciation_phonetic: resilientText(160),
  pronunciation_syllables: resilientText(160),
  pronunciation_ipa: resilientText(160),
  core_meaning: z.string().trim().min(1).transform((v) => v.slice(0, 1600)),
  parts_of_speech: z
    .array(
      z.object({
        pos: z.string().trim().transform((v) => v.slice(0, 60)),
        usage_note: z.string().trim().transform((v) => v.slice(0, 500)),
      })
    )
    .default([])
    .transform((items) =>
      items.filter((i) => i.pos.length > 0 && i.usage_note.length > 0).slice(0, 8)
    ),
  contextual_meanings: z
    .array(
      z.object({
        context: z.string().trim().transform((v) => v.slice(0, 120)),
        meaning: z.string().trim().transform((v) => v.slice(0, 600)),
      })
    )
    .default([])
    .transform((items) =>
      items.filter((i) => i.context.length > 0 && i.meaning.length > 0).slice(0, 8)
    ),
  synonyms: z
    .array(z.string().nullish())
    .default([])
    .transform((items) =>
      items
        .map((s) => (s ?? "").trim().slice(0, 60))
        .filter((s) => s.length > 0)
        .slice(0, 12)
    ),
  antonyms: z
    .array(z.string().nullish())
    .default([])
    .transform((items) =>
      items
        .map((s) => (s ?? "").trim().slice(0, 60))
        .filter((s) => s.length > 0)
        .slice(0, 12)
    ),
  examples: z
    .array(
      z.object({
        sentence: z.string().trim().transform((v) => v.slice(0, 500)),
        translation: optionalResilientText(500),
      })
    )
    .default([])
    .transform((items) => items.filter((i) => i.sentence.length > 0).slice(0, 4)),
  suggested_correction: optionalResilientText(80),
});

export const aiWordErrorSchema = z.object({
  error: z.literal("INVALID_WORD"),
  reason: optionalResilientText(240),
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
