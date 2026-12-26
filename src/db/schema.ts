import {
  pgEnum,
  pgTable,
  uuid,
  text,
  jsonb,
  integer,
  timestamp,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type {
  ContextualMeaning,
  ExampleSentence,
  PartOfSpeech,
} from "@/lib/types";

export const languageEnum = pgEnum("language", [
  "english",
  "hindi_urdu",
  "sanskrit",
]);

export const words = pgTable(
  "words",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    word: text("word").notNull(),
    normalizedWord: text("normalized_word").notNull(),
    language: languageEnum("language").notNull(),
    contextSentence: text("context_sentence"),
    // Empty string represents NULL context so composite unique B-tree indexes deduplicate cleanly.
    normalizedContext: text("normalized_context").notNull().default(""),
    pronunciationPhonetic: text("pronunciation_phonetic").notNull(),
    pronunciationSyllables: text("pronunciation_syllables").notNull().default(""),
    pronunciationIpa: text("pronunciation_ipa").notNull(),
    coreMeaning: text("core_meaning").notNull(),
    partsOfSpeech: jsonb("parts_of_speech").$type<PartOfSpeech[]>().notNull(),
    contextualMeanings: jsonb("contextual_meanings")
      .$type<ContextualMeaning[]>()
      .notNull(),
    synonyms: jsonb("synonyms").$type<string[]>().notNull(),
    antonyms: jsonb("antonyms").$type<string[]>().notNull(),
    examples: jsonb("examples").$type<ExampleSentence[]>().notNull(),
    suggestedCorrection: text("suggested_correction"),
    searchCount: integer("search_count").default(1).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    lastSearchedAt: timestamp("last_searched_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("words_word_lang_ctx_uidx").on(
      table.normalizedWord,
      table.language,
      table.normalizedContext
    ),
    index("words_language_normalized_word_idx").on(
      table.language,
      table.normalizedWord
    ),
    index("words_last_searched_at_idx").on(sql`${table.lastSearchedAt} DESC`),
  ]
);

export type WordRow = typeof words.$inferSelect;
export type InsertWordRow = typeof words.$inferInsert;
