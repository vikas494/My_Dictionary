import {
  pgEnum,
  pgTable,
  uuid,
  text,
  jsonb,
  integer,
  real,
  boolean,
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

export const wordMastery = pgTable(
  "word_mastery",
  {
    wordId: uuid("word_id")
      .primaryKey()
      .references(() => words.id, { onDelete: "cascade" }),
    masteryScore: integer("mastery_score").default(0).notNull(),
    easeFactor: real("ease_factor").default(2.5).notNull(),
    intervalDays: integer("interval_days").default(0).notNull(),
    streak: integer("streak").default(0).notNull(),
    timesTested: integer("times_tested").default(0).notNull(),
    timesCorrect: integer("times_correct").default(0).notNull(),
    weakAreas: jsonb("weak_areas").$type<string[]>().default([]).notNull(),
    lastTestedAt: timestamp("last_tested_at", { withTimezone: true }),
    nextReviewAt: timestamp("next_review_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("word_mastery_next_review_idx").on(table.nextReviewAt),
    index("word_mastery_score_idx").on(table.masteryScore),
  ]
);

export const quizSessions = pgTable(
  "quiz_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    mode: text("mode").notNull(),
    languageFilter: text("language_filter").notNull(),
    totalQuestions: integer("total_questions").notNull(),
    correctCount: integer("correct_count").notNull(),
    scorePercent: integer("score_percent").notNull(),
    durationSec: integer("duration_sec").notNull(),
    summaryNote: text("summary_note"),
    detailsPruned: boolean("details_pruned").default(false).notNull(),
    // Compact ~40-byte per-language score map preserved even after Q&A details are pruned.
    languageScores: jsonb("language_scores").$type<
      Partial<Record<"english" | "hindi_urdu" | "sanskrit", number>>
    >(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("quiz_sessions_created_at_idx").on(sql`${table.createdAt} DESC`),
  ]
);

export const quizAttempts = pgTable(
  "quiz_attempts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => quizSessions.id, { onDelete: "cascade" }),
    wordId: uuid("word_id")
      .notNull()
      .references(() => words.id, { onDelete: "cascade" }),
    questionType: text("question_type").notNull(),
    questionText: text("question_text").notNull(),
    userAnswer: text("user_answer").notNull(),
    score: integer("score").notNull(),
    isCorrect: boolean("is_correct").notNull(),
    aiFeedback: text("ai_feedback").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("quiz_attempts_session_idx").on(table.sessionId),
    index("quiz_attempts_word_idx").on(table.wordId),
  ]
);

export type WordMasteryRow = typeof wordMastery.$inferSelect;
export type QuizSessionRow = typeof quizSessions.$inferSelect;
export type QuizAttemptRow = typeof quizAttempts.$inferSelect;
