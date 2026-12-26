import { desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { quizAttempts, quizSessions, wordMastery, words } from "@/db/schema";
import {
  computeNextMastery,
  computeScoreTrend,
  tierFromScore,
  tierLabel,
} from "@/lib/quiz-engine";
import {
  QUESTION_TYPE_LABELS,
  type MasteryUpdateSummary,
  type QuizAttemptInput,
  type QuizCompleteResponse,
  type QuizLanguageFilter,
  type QuizMode,
  type QuizQuestionType,
  type QuizSessionSummary,
  type QuizStatsPayload,
  type WordMasteryState,
  type WordWithMastery,
} from "@/lib/quiz-types";
import type { WordEntry } from "@/lib/types";

function mapMasteryRow(
  row: typeof wordMastery.$inferSelect
): WordMasteryState {
  return {
    word_id: row.wordId,
    mastery_score: row.masteryScore,
    ease_factor: row.easeFactor,
    interval_days: row.intervalDays,
    streak: row.streak,
    times_tested: row.timesTested,
    times_correct: row.timesCorrect,
    weak_areas: row.weakAreas ?? [],
    last_tested_at: row.lastTestedAt ? row.lastTestedAt.toISOString() : null,
    next_review_at: row.nextReviewAt.toISOString(),
  };
}

function mapSessionRow(
  row: typeof quizSessions.$inferSelect
): QuizSessionSummary {
  return {
    id: row.id,
    mode: row.mode === "voice" ? "voice" : "written",
    language_filter: (["all", "english", "hindi_urdu", "sanskrit"].includes(
      row.languageFilter
    )
      ? row.languageFilter
      : "all") as QuizLanguageFilter,
    total_questions: row.totalQuestions,
    correct_count: row.correctCount,
    score_percent: row.scorePercent,
    duration_sec: row.durationSec,
    summary_note: row.summaryNote,
    created_at: row.createdAt.toISOString(),
  };
}

export async function getWordsWithMastery(
  languageFilter: QuizLanguageFilter
): Promise<WordWithMastery[]> {
  const db = getDb();
  const rows = await db
    .select({
      word: words,
      mastery: wordMastery,
    })
    .from(words)
    .leftJoin(wordMastery, eq(words.id, wordMastery.wordId))
    .where(
      languageFilter === "all" ? undefined : eq(words.language, languageFilter)
    )
    .orderBy(desc(words.lastSearchedAt));

  return rows.map((row) => {
    const w = row.word;
    const entry: WordEntry = {
      id: w.id,
      word: w.word,
      normalized_word: w.normalizedWord,
      language: w.language,
      context_sentence: w.contextSentence ?? null,
      normalized_context: w.normalizedContext ?? "",
      pronunciation_phonetic: w.pronunciationPhonetic,
      pronunciation_syllables: w.pronunciationSyllables ?? "",
      pronunciation_ipa: w.pronunciationIpa,
      core_meaning: w.coreMeaning,
      parts_of_speech: w.partsOfSpeech ?? [],
      contextual_meanings: w.contextualMeanings ?? [],
      synonyms: w.synonyms ?? [],
      antonyms: w.antonyms ?? [],
      examples: w.examples ?? [],
      suggested_correction: w.suggestedCorrection ?? null,
      search_count: w.searchCount,
      created_at: w.createdAt.toISOString(),
      last_searched_at: w.lastSearchedAt.toISOString(),
    };
    return {
      word: entry,
      mastery: row.mastery ? mapMasteryRow(row.mastery) : null,
    };
  });
}

export async function getQuizStats(): Promise<QuizStatsPayload> {
  const db = getDb();
  const nowMs = Date.now();

  const [sessionRows, wordRows, attemptTypeRows] = await Promise.all([
    db
      .select()
      .from(quizSessions)
      .orderBy(desc(quizSessions.createdAt))
      .limit(30),
    db
      .select({
        id: words.id,
        word: words.word,
        language: words.language,
        masteryScore: wordMastery.masteryScore,
        timesTested: wordMastery.timesTested,
        weakAreas: wordMastery.weakAreas,
        nextReviewAt: wordMastery.nextReviewAt,
      })
      .from(words)
      .leftJoin(wordMastery, eq(words.id, wordMastery.wordId)),
    db
      .select({
        questionType: quizAttempts.questionType,
        avgScore: sql<number>`avg(${quizAttempts.score})::float`,
        attempts: sql<number>`count(*)::int`,
      })
      .from(quizAttempts)
      .groupBy(quizAttempts.questionType),
  ]);

  const sessions = sessionRows.map(mapSessionRow);
  const totalQuizzes = sessions.length;
  const averageScore =
    totalQuizzes > 0
      ? Math.round(
          sessions.reduce((acc, s) => acc + s.score_percent, 0) / totalQuizzes
        )
      : 0;

  const trend = computeScoreTrend(sessions.map((s) => s.score_percent));

  // Chart series chronological (oldest -> newest, up to last 14 quizzes)
  const scoreSeries = [...sessions]
    .slice(0, 14)
    .reverse()
    .map((s) => ({
      id: s.id,
      date: s.created_at,
      score_percent: s.score_percent,
      mode: s.mode,
    }));

  let mastered = 0;
  let learning = 0;
  let needsPractice = 0;
  let dueToday = 0;

  const weakCandidates: QuizStatsPayload["weakWords"] = [];

  for (const row of wordRows) {
    const score = row.masteryScore ?? 0;
    const tested = row.timesTested ?? 0;
    const tier = tierFromScore(score);
    if (tier === "mastered") mastered += 1;
    else if (tier === "learning") learning += 1;
    else needsPractice += 1;

    const isDue =
      tested === 0 || !row.nextReviewAt || row.nextReviewAt.getTime() <= nowMs;
    if (isDue) dueToday += 1;

    if (tested > 0 && score < 75) {
      weakCandidates.push({
        word_id: row.id,
        word: row.word,
        language: row.language,
        mastery_score: score,
        weak_areas: row.weakAreas ?? [],
      });
    }
  }

  weakCandidates.sort((a, b) => a.mastery_score - b.mastery_score);

  const strongestAreas = attemptTypeRows
    .filter((r) => Number(r.attempts) >= 1 && Number(r.avgScore) >= 7)
    .sort((a, b) => Number(b.avgScore) - Number(a.avgScore))
    .slice(0, 3)
    .map((r) => {
      const label =
        QUESTION_TYPE_LABELS[r.questionType as QuizQuestionType] ??
        r.questionType;
      return `${label} (${Math.round(Number(r.avgScore) * 10)}%)`;
    });

  return {
    totalQuizzes,
    averageScore,
    trend,
    scoreSeries,
    masteryBreakdown: {
      mastered,
      learning,
      needsPractice,
      dueToday,
      totalWords: wordRows.length,
    },
    weakWords: weakCandidates.slice(0, 5),
    strongestAreas,
    recentSessions: sessions.slice(0, 8),
  };
}

export async function saveCompletedQuiz(input: {
  mode: QuizMode;
  languageFilter: QuizLanguageFilter;
  durationSec: number;
  attempts: QuizAttemptInput[];
}): Promise<QuizCompleteResponse> {
  const db = getDb();
  const now = new Date();

  const totalQuestions = input.attempts.length;
  const correctCount = input.attempts.filter((a) => a.isCorrect).length;
  const scorePercent =
    totalQuestions > 0
      ? Math.round(
          (input.attempts.reduce((sum, a) => sum + a.score, 0) /
            (totalQuestions * 10)) *
            100
        )
      : 0;

  // Fetch past session averages to compute improvement delta.
  const pastSessions = await db
    .select({ scorePercent: quizSessions.scorePercent })
    .from(quizSessions)
    .orderBy(desc(quizSessions.createdAt))
    .limit(10);

  const prevAvg =
    pastSessions.length > 0
      ? Math.round(
          pastSessions.reduce((s, r) => s + r.scorePercent, 0) /
            pastSessions.length
        )
      : null;

  const deltaVsAverage = prevAvg !== null ? scorePercent - prevAvg : null;
  const comparisonNote =
    deltaVsAverage === null
      ? "Baseline established — future quizzes will track your growth!"
      : deltaVsAverage > 0
        ? `+${deltaVsAverage}% above your recent average`
        : deltaVsAverage < 0
          ? `${deltaVsAverage}% vs your recent average — great practice session`
          : "Right on par with your recent average";

  const spokenSummary =
    deltaVsAverage === null
      ? `Quiz complete! You scored ${scorePercent} percent, getting ${correctCount} out of ${totalQuestions} right. Nice first benchmark.`
      : deltaVsAverage > 0
        ? `Quiz complete! You scored ${scorePercent} percent, which is ${deltaVsAverage} percent above your recent average. Awesome progress.`
        : `Quiz complete! You scored ${scorePercent} percent, getting ${correctCount} out of ${totalQuestions} right. We'll prioritize the tricky words next time.`;

  const insertedSessions = await db
    .insert(quizSessions)
    .values({
      mode: input.mode,
      languageFilter: input.languageFilter,
      totalQuestions,
      correctCount,
      scorePercent,
      durationSec: Math.max(0, Math.round(input.durationSec)),
      summaryNote: comparisonNote,
      createdAt: now,
    })
    .returning();

  const sessionRow = insertedSessions[0];
  if (!sessionRow) {
    throw new Error("Failed to save quiz session.");
  }

  // Insert all attempts.
  if (input.attempts.length > 0) {
    await db.insert(quizAttempts).values(
      input.attempts.map((a) => ({
        sessionId: sessionRow.id,
        wordId: a.wordId,
        questionType: a.questionType,
        questionText: a.questionText,
        userAnswer: a.userAnswer,
        score: Math.max(0, Math.min(10, Math.round(a.score))),
        isCorrect: a.isCorrect,
        aiFeedback: a.aiFeedback,
        createdAt: now,
      }))
    );
  }

  // Fetch existing mastery rows for all tested words in one query.
  const wordIds = Array.from(new Set(input.attempts.map((a) => a.wordId)));
  const existingMasteryRows =
    wordIds.length > 0
      ? await db
          .select()
          .from(wordMastery)
          .where(inArray(wordMastery.wordId, wordIds))
      : [];

  const existingByWordId = new Map<string, WordMasteryState>();
  for (const row of existingMasteryRows) {
    existingByWordId.set(row.wordId, mapMasteryRow(row));
  }

  const masteryUpdates: MasteryUpdateSummary[] = [];

  for (const attempt of input.attempts) {
    const prev = existingByWordId.get(attempt.wordId) ?? null;
    const prevScore = prev?.mastery_score ?? 0;
    const next = computeNextMastery(
      attempt.wordId,
      prev,
      attempt.score,
      attempt.questionType,
      now
    );

    await db
      .insert(wordMastery)
      .values({
        wordId: next.word_id,
        masteryScore: next.mastery_score,
        easeFactor: next.ease_factor,
        intervalDays: next.interval_days,
        streak: next.streak,
        timesTested: next.times_tested,
        timesCorrect: next.times_correct,
        weakAreas: next.weak_areas,
        lastTestedAt: now,
        nextReviewAt: new Date(next.next_review_at),
      })
      .onConflictDoUpdate({
        target: [wordMastery.wordId],
        set: {
          masteryScore: next.mastery_score,
          easeFactor: next.ease_factor,
          intervalDays: next.interval_days,
          streak: next.streak,
          timesTested: next.times_tested,
          timesCorrect: next.times_correct,
          weakAreas: next.weak_areas,
          lastTestedAt: now,
          nextReviewAt: new Date(next.next_review_at),
        },
      });

    existingByWordId.set(attempt.wordId, next);

    masteryUpdates.push({
      wordId: attempt.wordId,
      word: attempt.word,
      previousScore: prevScore,
      newScore: next.mastery_score,
      previousTier: tierFromScore(prevScore),
      newTier: tierFromScore(next.mastery_score),
      nextReviewDays: next.interval_days,
      streak: next.streak,
    });
  }

  // Build readable tier-up note if any word graduated!
  const promoted = masteryUpdates.find(
    (u) => u.newTier !== u.previousTier && u.newScore > u.previousScore
  );
  if (promoted) {
    const note = `${promoted.word}: ${tierLabel(promoted.previousTier)} → ${tierLabel(promoted.newTier)}!`;
    await db
      .update(quizSessions)
      .set({ summaryNote: `${comparisonNote} · ${note}` })
      .where(eq(quizSessions.id, sessionRow.id));
  }

  return {
    session: mapSessionRow(sessionRow),
    deltaVsAverage,
    comparisonNote,
    spokenSummary,
    masteryUpdates,
  };
}
