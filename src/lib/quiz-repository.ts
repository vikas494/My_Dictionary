import { desc, eq, inArray } from "drizzle-orm";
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
  type LanguageSnapshotItem,
  type MasteryUpdateSummary,
  type QuizAttemptInput,
  type QuizCompleteResponse,
  type QuizLanguageFilter,
  type QuizMode,
  type QuizQuestionType,
  type QuizScopeStats,
  type QuizSessionDetailAttempt,
  type QuizSessionDetailPayload,
  type QuizSessionSummary,
  type QuizStatsPayload,
  type SessionLanguageBreakdown,
  type WordMasteryState,
  type WordWithMastery,
} from "@/lib/quiz-types";
import { LANGUAGES, LANGUAGE_META, type Language, type WordEntry } from "@/lib/types";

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
    summary_note: row.summaryNote ?? null,
    details_pruned: Boolean(row.detailsPruned),
    language_scores: row.languageScores ?? null,
    created_at: row.createdAt.toISOString(),
  };
}

function mapWordRowWithMastery(row: {
  word: typeof words.$inferSelect;
  mastery: typeof wordMastery.$inferSelect | null;
}): WordWithMastery {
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
}

function scopeDisplayLabel(scope: QuizLanguageFilter): string {
  if (scope === "all") return "overall";
  return LANGUAGE_META[scope].label;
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

  return rows.map(mapWordRowWithMastery);
}

export async function getWordsWithMasteryByIds(
  wordIds: string[]
): Promise<WordWithMastery[]> {
  if (wordIds.length === 0) return [];
  const db = getDb();
  const uniqueIds = Array.from(new Set(wordIds));
  const rows = await db
    .select({
      word: words,
      mastery: wordMastery,
    })
    .from(words)
    .leftJoin(wordMastery, eq(words.id, wordMastery.wordId))
    .where(inArray(words.id, uniqueIds));

  const byId = new Map(rows.map((r) => [r.word.id, mapWordRowWithMastery(r)]));
  return uniqueIds
    .map((id) => byId.get(id))
    .filter((item): item is WordWithMastery => Boolean(item));
}

function buildScopeStats(params: {
  scope: QuizLanguageFilter;
  sessions: QuizSessionSummary[];
  wordRows: Array<{
    id: string;
    word: string;
    language: Language;
    masteryScore: number | null;
    timesTested: number | null;
    weakAreas: string[] | null;
    nextReviewAt: Date | null;
  }>;
  attemptRows: Array<{
    language: Language;
    questionType: string;
    score: number;
    sessionId: string;
    createdAt: Date;
    mode: string;
  }>;
  nowMs: number;
}): QuizScopeStats {
  const { scope, sessions, wordRows, attemptRows, nowMs } = params;

  const scopedWords =
    scope === "all"
      ? wordRows
      : wordRows.filter((row) => row.language === scope);

  const scopedSessions =
    scope === "all"
      ? sessions
      : sessions.filter((s) => s.language_filter === scope);

  const scopedAttempts =
    scope === "all"
      ? attemptRows
      : attemptRows.filter((a) => a.language === scope);

  let scorePoints: Array<{
    id: string;
    date: string;
    score_percent: number;
    mode: QuizMode;
  }>;

  if (scope === "all") {
    // Include ALL sessions (even pruned ones) so historical scores & graphs persist!
    scorePoints = [...scopedSessions].map((s) => ({
      id: s.id,
      date: s.created_at,
      score_percent: s.score_percent,
      mode: s.mode,
    }));
  } else {
    const dedicatedById = new Set(scopedSessions.map((s) => s.id));
    const mixedPoints = new Map<
      string,
      { id: string; date: string; score_percent: number; mode: QuizMode }
    >();

    // First pull compact language_scores from mixed "all" sessions (works even after pruning!).
    for (const s of sessions) {
      if (dedicatedById.has(s.id) || s.language_filter !== "all") continue;
      const savedLangScore = s.language_scores?.[scope];
      if (typeof savedLangScore === "number" && Number.isFinite(savedLangScore)) {
        mixedPoints.set(s.id, {
          id: `${s.id}-${scope}`,
          date: s.created_at,
          score_percent: Math.max(0, Math.min(100, Math.round(savedLangScore))),
          mode: s.mode,
        });
      }
    }

    // Backfill older unpruned mixed "all" sessions from quiz_attempts when language_scores wasn't stored yet.
    const derivedFromAttempts = new Map<
      string,
      { sum: number; count: number; date: string; mode: QuizMode }
    >();

    for (const a of scopedAttempts) {
      if (dedicatedById.has(a.sessionId) || mixedPoints.has(a.sessionId)) {
        continue;
      }
      const existing = derivedFromAttempts.get(a.sessionId) ?? {
        sum: 0,
        count: 0,
        date: a.createdAt.toISOString(),
        mode: a.mode === "voice" ? "voice" : "written",
      };
      existing.sum += a.score;
      existing.count += 1;
      derivedFromAttempts.set(a.sessionId, existing);
    }

    for (const [sid, agg] of derivedFromAttempts.entries()) {
      mixedPoints.set(sid, {
        id: `${sid}-${scope}`,
        date: agg.date,
        score_percent: Math.round((agg.sum / (agg.count * 10)) * 100),
        mode: agg.mode,
      });
    }

    scorePoints = [
      ...scopedSessions.map((s) => ({
        id: s.id,
        date: s.created_at,
        score_percent: s.score_percent,
        mode: s.mode,
      })),
      ...Array.from(mixedPoints.values()),
    ].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  }

  const totalQuizzes = scorePoints.length;
  const averageScore =
    scorePoints.length > 0
      ? Math.round(
          scorePoints.reduce((acc, s) => acc + s.score_percent, 0) /
            scorePoints.length
        )
      : 0;

  const trend = computeScoreTrend(scorePoints.map((p) => p.score_percent));
  const scoreSeries = [...scorePoints].slice(0, 14).reverse();

  let mastered = 0;
  let learning = 0;
  let needsPractice = 0;
  let dueToday = 0;
  const weakCandidates: QuizScopeStats["weakWords"] = [];

  for (const row of scopedWords) {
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

  const byQuestionType = new Map<string, { sum: number; count: number }>();
  for (const a of scopedAttempts) {
    const entry = byQuestionType.get(a.questionType) ?? { sum: 0, count: 0 };
    entry.sum += a.score;
    entry.count += 1;
    byQuestionType.set(a.questionType, entry);
  }

  const strongestAreas = Array.from(byQuestionType.entries())
    .filter(([, agg]) => agg.count >= 1 && agg.sum / agg.count >= 7)
    .sort((a, b) => b[1].sum / b[1].count - a[1].sum / a[1].count)
    .slice(0, 3)
    .map(([type, agg]) => {
      const label = QUESTION_TYPE_LABELS[type as QuizQuestionType] ?? type;
      return `${label} (${Math.round((agg.sum / agg.count) * 10)}%)`;
    });

  // Only show unpruned sessions inside Recent Quizzes list!
  const visibleRecentSessions = scopedSessions
    .filter((s) => !s.details_pruned)
    .slice(0, 8);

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
      totalWords: scopedWords.length,
    },
    weakWords: weakCandidates.slice(0, 5),
    strongestAreas,
    recentSessions: visibleRecentSessions,
  };
}

export async function getQuizStats(): Promise<QuizStatsPayload> {
  const db = getDb();
  const nowMs = Date.now();

  const [sessionRows, wordRows, attemptRows] = await Promise.all([
    db
      .select()
      .from(quizSessions)
      .orderBy(desc(quizSessions.createdAt))
      .limit(100),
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
        language: words.language,
        questionType: quizAttempts.questionType,
        score: quizAttempts.score,
        sessionId: quizAttempts.sessionId,
        createdAt: quizAttempts.createdAt,
        mode: quizSessions.mode,
      })
      .from(quizAttempts)
      .innerJoin(words, eq(quizAttempts.wordId, words.id))
      .innerJoin(quizSessions, eq(quizAttempts.sessionId, quizSessions.id))
      .orderBy(desc(quizAttempts.createdAt))
      .limit(400),
  ]);

  const sessions = sessionRows.map(mapSessionRow);

  const scopes: Record<QuizLanguageFilter, QuizScopeStats> = {
    all: buildScopeStats({ scope: "all", sessions, wordRows, attemptRows, nowMs }),
    english: buildScopeStats({
      scope: "english",
      sessions,
      wordRows,
      attemptRows,
      nowMs,
    }),
    hindi_urdu: buildScopeStats({
      scope: "hindi_urdu",
      sessions,
      wordRows,
      attemptRows,
      nowMs,
    }),
    sanskrit: buildScopeStats({
      scope: "sanskrit",
      sessions,
      wordRows,
      attemptRows,
      nowMs,
    }),
  };

  const languageSnapshot: LanguageSnapshotItem[] = LANGUAGES.map((lang) => {
    const s = scopes[lang];
    const masteryPercent =
      s.masteryBreakdown.totalWords > 0
        ? Math.round(
            (s.masteryBreakdown.mastered / s.masteryBreakdown.totalWords) * 100
          )
        : 0;
    return {
      language: lang,
      averageScore: s.scoreSeries.length > 0 ? s.averageScore : null,
      masteryPercent,
      totalWords: s.masteryBreakdown.totalWords,
      mastered: s.masteryBreakdown.mastered,
      dueToday: s.masteryBreakdown.dueToday,
      quizzesCount: s.totalQuizzes,
    };
  });

  return {
    ...scopes.all,
    scopes,
    languageSnapshot,
  };
}

export async function getSessionDetail(
  sessionId: string
): Promise<QuizSessionDetailPayload | null> {
  const db = getDb();
  const [sessionRow] = await db
    .select()
    .from(quizSessions)
    .where(eq(quizSessions.id, sessionId))
    .limit(1);

  if (!sessionRow) return null;

  const attemptRows = await db
    .select({
      attempt: quizAttempts,
      word: words.word,
      language: words.language,
      examples: words.examples,
      coreMeaning: words.coreMeaning,
    })
    .from(quizAttempts)
    .innerJoin(words, eq(quizAttempts.wordId, words.id))
    .where(eq(quizAttempts.sessionId, sessionId))
    .orderBy(quizAttempts.createdAt);

  const attempts: QuizSessionDetailAttempt[] = attemptRows.map((row) => ({
    id: row.attempt.id,
    word_id: row.attempt.wordId,
    word: row.word,
    language: row.language,
    question_type: (row.attempt.questionType in QUESTION_TYPE_LABELS
      ? row.attempt.questionType
      : "meaning") as QuizQuestionType,
    question_text: row.attempt.questionText,
    user_answer: row.attempt.userAnswer,
    score: row.attempt.score,
    is_correct: row.attempt.isCorrect,
    ai_feedback: row.attempt.aiFeedback,
    ideal_example: row.examples?.[0]?.sentence ?? row.coreMeaning,
    created_at: row.attempt.createdAt.toISOString(),
  }));

  return {
    session: mapSessionRow(sessionRow),
    attempts,
  };
}

/**
 * Deletes heavy Q&A rows in quiz_attempts for a single session while preserving
 * the lightweight quiz_sessions score row (and word_mastery) for graphs & averages.
 */
export async function pruneSessionDetails(sessionId: string): Promise<boolean> {
  const db = getDb();
  const [existing] = await db
    .select({
      id: quizSessions.id,
      languageFilter: quizSessions.languageFilter,
      languageScores: quizSessions.languageScores,
    })
    .from(quizSessions)
    .where(eq(quizSessions.id, sessionId))
    .limit(1);

  if (!existing) return false;

  // Backfill compact language_scores before hard-deleting attempts for legacy mixed quizzes!
  let languageScores = existing.languageScores ?? null;
  if (!languageScores && existing.languageFilter === "all") {
    const attemptRows = await db
      .select({
        language: words.language,
        score: quizAttempts.score,
      })
      .from(quizAttempts)
      .innerJoin(words, eq(quizAttempts.wordId, words.id))
      .where(eq(quizAttempts.sessionId, sessionId));

    const agg = new Map<Language, { sum: number; count: number }>();
    for (const r of attemptRows) {
      const cur = agg.get(r.language) ?? { sum: 0, count: 0 };
      cur.sum += r.score;
      cur.count += 1;
      agg.set(r.language, cur);
    }
    if (agg.size > 0) {
      languageScores = {};
      for (const [lang, val] of agg.entries()) {
        languageScores[lang] = Math.round((val.sum / (val.count * 10)) * 100);
      }
    }
  }

  await db.delete(quizAttempts).where(eq(quizAttempts.sessionId, sessionId));
  await db
    .update(quizSessions)
    .set({
      summaryNote: null,
      detailsPruned: true,
      languageScores,
    })
    .where(eq(quizSessions.id, sessionId));

  return true;
}

/**
 * Deletes Q&A details for ALL unpruned quiz sessions while preserving every
 * final score row, per-language score summary, progress graph, and word mastery.
 */
export async function pruneAllSessionDetails(): Promise<number> {
  const db = getDb();
  const unpruned = await db
    .select({
      id: quizSessions.id,
      languageFilter: quizSessions.languageFilter,
      languageScores: quizSessions.languageScores,
    })
    .from(quizSessions)
    .where(eq(quizSessions.detailsPruned, false));

  if (unpruned.length === 0) return 0;

  let prunedCount = 0;
  for (const row of unpruned) {
    const ok = await pruneSessionDetails(row.id);
    if (ok) prunedCount += 1;
  }
  return prunedCount;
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

  // Compare strictly against historical average of the MATCHING scope!
  const pastSessions = await db
    .select({ scorePercent: quizSessions.scorePercent })
    .from(quizSessions)
    .where(eq(quizSessions.languageFilter, input.languageFilter))
    .orderBy(desc(quizSessions.createdAt))
    .limit(10);

  const prevAvg =
    pastSessions.length > 0
      ? Math.round(
          pastSessions.reduce((s, r) => s + r.scorePercent, 0) /
            pastSessions.length
        )
      : null;

  const scopeLabel = scopeDisplayLabel(input.languageFilter);
  const deltaVsAverage = prevAvg !== null ? scorePercent - prevAvg : null;
  const comparisonNote =
    deltaVsAverage === null
      ? `First ${scopeLabel} benchmark saved — future quizzes will track your growth!`
      : deltaVsAverage > 0
        ? `+${deltaVsAverage}% vs your ${scopeLabel} average`
        : deltaVsAverage < 0
          ? `${deltaVsAverage}% vs your ${scopeLabel} average — great practice session`
          : `Right on par with your ${scopeLabel} average`;

  const spokenSummary =
    deltaVsAverage === null
      ? `Quiz complete! You scored ${scorePercent} percent, getting ${correctCount} out of ${totalQuestions} right. Nice first ${scopeLabel} benchmark.`
      : deltaVsAverage > 0
        ? `Quiz complete! You scored ${scorePercent} percent, which is ${deltaVsAverage} percent above your ${scopeLabel} average. Awesome progress.`
        : `Quiz complete! You scored ${scorePercent} percent, getting ${correctCount} out of ${totalQuestions} right. We'll prioritize the tricky words next time.`;

  const wordIds = Array.from(new Set(input.attempts.map((a) => a.wordId)));
  const [existingMasteryRows, testedWordRows] = await Promise.all([
    wordIds.length > 0
      ? db
          .select()
          .from(wordMastery)
          .where(inArray(wordMastery.wordId, wordIds))
      : Promise.resolve([]),
    wordIds.length > 0
      ? db
          .select({ id: words.id, language: words.language })
          .from(words)
          .where(inArray(words.id, wordIds))
      : Promise.resolve([]),
  ]);

  const languageByWordId = new Map<string, Language>();
  for (const row of testedWordRows) {
    languageByWordId.set(row.id, row.language);
  }

  const breakdownMap = new Map<
    Language,
    { correct: number; total: number; scoreSum: number }
  >();
  for (const a of input.attempts) {
    const lang = languageByWordId.get(a.wordId);
    if (!lang) continue;
    const agg = breakdownMap.get(lang) ?? { correct: 0, total: 0, scoreSum: 0 };
    agg.total += 1;
    agg.scoreSum += a.score;
    if (a.isCorrect) agg.correct += 1;
    breakdownMap.set(lang, agg);
  }

  const perLanguageBreakdown: SessionLanguageBreakdown[] = LANGUAGES.filter((l) =>
    breakdownMap.has(l)
  ).map((lang) => {
    const agg = breakdownMap.get(lang)!;
    return {
      language: lang,
      correctCount: agg.correct,
      totalQuestions: agg.total,
      scorePercent: Math.round((agg.scoreSum / (agg.total * 10)) * 100),
    };
  });

  const languageScores: Partial<Record<Language, number>> = {};
  for (const item of perLanguageBreakdown) {
    languageScores[item.language] = item.scorePercent;
  }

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
      detailsPruned: false,
      languageScores: Object.keys(languageScores).length > 0 ? languageScores : null,
      createdAt: now,
    })
    .returning();

  const sessionRow = insertedSessions[0];
  if (!sessionRow) {
    throw new Error("Failed to save quiz session.");
  }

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

  const promoted = masteryUpdates.find(
    (u) => u.newTier !== u.previousTier && u.newScore > u.previousScore
  );
  let finalSession = sessionRow;
  if (promoted) {
    const note = `${promoted.word}: ${tierLabel(promoted.previousTier)} → ${tierLabel(promoted.newTier)}!`;
    const [updated] = await db
      .update(quizSessions)
      .set({ summaryNote: `${comparisonNote} · ${note}` })
      .where(eq(quizSessions.id, sessionRow.id))
      .returning();
    if (updated) finalSession = updated;
  }

  return {
    session: mapSessionRow(finalSession),
    deltaVsAverage,
    comparisonNote,
    spokenSummary,
    masteryUpdates,
    perLanguageBreakdown,
  };
}
