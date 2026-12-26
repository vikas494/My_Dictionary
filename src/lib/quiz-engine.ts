import type {
  MasteryTier,
  QuizQuestionType,
  QuizTrend,
  WordMasteryState,
  WordWithMastery,
} from "@/lib/quiz-types";

const DAY_MS = 24 * 60 * 60 * 1000;

export function tierFromScore(score: number): MasteryTier {
  if (score >= 75) return "mastered";
  if (score >= 40) return "learning";
  return "needs_practice";
}

export function tierLabel(tier: MasteryTier): string {
  if (tier === "mastered") return "Mastered";
  if (tier === "learning") return "Learning";
  return "Needs Practice";
}

/**
 * Adaptive word selection (0 AI cost):
 * - ~60% due (`next_review_at <= now`) or lowest `mastery_score`
 * - ~25% untested / recently added words
 * - ~15% high-mastery words (interleaved for long-term retention)
 */
export function selectAdaptiveWords(
  candidates: WordWithMastery[],
  targetCount: number,
  now = new Date()
): WordWithMastery[] {
  if (candidates.length <= targetCount) {
    return [...candidates];
  }

  const nowMs = now.getTime();
  const dueOrWeak: WordWithMastery[] = [];
  const untested: WordWithMastery[] = [];
  const highMastery: WordWithMastery[] = [];

  for (const item of candidates) {
    const m = item.mastery;
    if (!m || m.times_tested === 0) {
      untested.push(item);
      continue;
    }
    const due = Date.parse(m.next_review_at) <= nowMs;
    if (due || m.mastery_score < 70) {
      dueOrWeak.push(item);
    } else if (m.mastery_score >= 75) {
      highMastery.push(item);
    } else {
      dueOrWeak.push(item);
    }
  }

  // Sort due/weak: overdue first, then lowest mastery score.
  dueOrWeak.sort((a, b) => {
    const aDue = a.mastery ? Date.parse(a.mastery.next_review_at) : 0;
    const bDue = b.mastery ? Date.parse(b.mastery.next_review_at) : 0;
    const aIsDue = aDue <= nowMs ? 0 : 1;
    const bIsDue = bDue <= nowMs ? 0 : 1;
    if (aIsDue !== bIsDue) return aIsDue - bIsDue;
    const aScore = a.mastery?.mastery_score ?? 0;
    const bScore = b.mastery?.mastery_score ?? 0;
    return aScore - bScore || aDue - bDue;
  });

  // Sort untested: most recently added first so fresh vocabulary gets reinforced quickly.
  untested.sort(
    (a, b) => Date.parse(b.word.created_at) - Date.parse(a.word.created_at)
  );

  // Sort high mastery: oldest tested first for interleaved retrieval practice.
  highMastery.sort((a, b) => {
    const aLast = a.mastery?.last_tested_at
      ? Date.parse(a.mastery.last_tested_at)
      : 0;
    const bLast = b.mastery?.last_tested_at
      ? Date.parse(b.mastery.last_tested_at)
      : 0;
    return aLast - bLast;
  });

  const dueQuota = Math.max(1, Math.round(targetCount * 0.6));
  const untestedQuota = Math.max(1, Math.round(targetCount * 0.25));
  const highQuota = Math.max(0, targetCount - dueQuota - untestedQuota);

  const selected: WordWithMastery[] = [];
  const usedIds = new Set<string>();

  const take = (pool: WordWithMastery[], limit: number) => {
    let taken = 0;
    for (const item of pool) {
      if (taken >= limit || selected.length >= targetCount) break;
      if (usedIds.has(item.word.id)) continue;
      usedIds.add(item.word.id);
      selected.push(item);
      taken += 1;
    }
  };

  take(dueOrWeak, dueQuota);
  take(untested, untestedQuota);
  take(highMastery, highQuota);

  // Fill any remaining slots across all buckets gracefully.
  if (selected.length < targetCount) {
    take(dueOrWeak, targetCount);
    take(untested, targetCount);
    take(highMastery, targetCount);
  }

  return selected;
}

/**
 * SM-2 inspired spaced repetition mastery update:
 * - If score >= 7 (correct): expand interval (1 -> 3 -> 7 -> 14 -> 30 scaled by ease),
 *   boost mastery_score (capped at 100), increment streak, clear questionType from weak_areas.
 * - If score < 7 (needs practice): reset streak=0, interval=1 day, lower mastery_score (floor 0),
 *   add questionType to weak_areas.
 */
export function computeNextMastery(
  wordId: string,
  current: WordMasteryState | null,
  score: number,
  questionType: QuizQuestionType,
  now = new Date()
): WordMasteryState {
  const clampedScore = Math.max(0, Math.min(10, Math.round(score)));
  const isCorrect = clampedScore >= 7;

  const prevScore = current?.mastery_score ?? 0;
  const prevEase = current?.ease_factor ?? 2.5;
  const prevInterval = current?.interval_days ?? 0;
  const prevStreak = current?.streak ?? 0;
  const prevTested = current?.times_tested ?? 0;
  const prevCorrect = current?.times_correct ?? 0;
  const prevWeak = new Set<string>(current?.weak_areas ?? []);

  let nextScore: number;
  let nextEase: number;
  let nextInterval: number;
  let nextStreak: number;

  if (isCorrect) {
    nextStreak = prevStreak + 1;
    const scoreGain = clampedScore >= 9 ? 22 : clampedScore === 8 ? 18 : 14;
    nextScore = Math.min(100, prevScore + scoreGain);
    nextEase = Math.min(3.0, Number((prevEase + (clampedScore >= 9 ? 0.1 : 0.04)).toFixed(2)));

    if (prevInterval === 0 || nextStreak === 1) {
      nextInterval = 1;
    } else if (nextStreak === 2) {
      nextInterval = 3;
    } else if (nextStreak === 3) {
      nextInterval = 7;
    } else if (nextStreak === 4) {
      nextInterval = 14;
    } else {
      nextInterval = Math.min(90, Math.max(30, Math.round(prevInterval * nextEase)));
    }

    prevWeak.delete(questionType);
  } else {
    nextStreak = 0;
    const penalty = clampedScore <= 3 ? 16 : clampedScore <= 5 ? 12 : 8;
    nextScore = Math.max(0, prevScore - penalty);
    nextEase = Math.max(1.3, Number((prevEase - 0.15).toFixed(2)));
    nextInterval = 1;
    prevWeak.add(questionType);
  }

  return {
    word_id: wordId,
    mastery_score: nextScore,
    ease_factor: nextEase,
    interval_days: nextInterval,
    streak: nextStreak,
    times_tested: prevTested + 1,
    times_correct: prevCorrect + (isCorrect ? 1 : 0),
    weak_areas: Array.from(prevWeak).slice(0, 5),
    last_tested_at: now.toISOString(),
    next_review_at: new Date(now.getTime() + nextInterval * DAY_MS).toISOString(),
  };
}

/**
 * Compares the average of the recent 5 quiz scores against the previous 5.
 */
export function computeScoreTrend(scoresNewestFirst: number[]): QuizTrend {
  if (scoresNewestFirst.length === 0) {
    return { deltaPercent: null, direction: "new", label: "Take your first quiz" };
  }
  if (scoresNewestFirst.length < 2) {
    return { deltaPercent: null, direction: "new", label: "First benchmark set" };
  }

  const recent = scoresNewestFirst.slice(0, 5);
  const previous = scoresNewestFirst.slice(5, 10);

  if (previous.length === 0) {
    const first = scoresNewestFirst[scoresNewestFirst.length - 1] ?? 0;
    const latest = scoresNewestFirst[0] ?? 0;
    const diff = Math.round(latest - first);
    if (diff > 2) return { deltaPercent: diff, direction: "improving", label: `+${diff}% improving` };
    if (diff < -2) return { deltaPercent: diff, direction: "dipping", label: `${diff}% vs start` };
    return { deltaPercent: diff, direction: "steady", label: "Steady progress" };
  }

  const recentAvg = recent.reduce((a, b) => a + b, 0) / recent.length;
  const prevAvg = previous.reduce((a, b) => a + b, 0) / previous.length;
  const diff = Math.round(recentAvg - prevAvg);

  if (diff > 2) {
    return { deltaPercent: diff, direction: "improving", label: `+${diff}% improving` };
  }
  if (diff < -2) {
    return { deltaPercent: diff, direction: "dipping", label: `${diff}% vs prev 5` };
  }
  return { deltaPercent: diff, direction: "steady", label: "Steady mastery" };
}
