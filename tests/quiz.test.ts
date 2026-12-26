import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";
import { POST as quizCompletePost } from "@/app/api/quiz/complete/route";
import { POST as quizEvaluateAudioPost } from "@/app/api/quiz/evaluate-audio/route";
import { POST as quizEvaluatePost } from "@/app/api/quiz/evaluate/route";
import { POST as quizGeneratePost } from "@/app/api/quiz/generate/route";
import {
  DELETE as quizSessionDelete,
  GET as quizSessionGet,
} from "@/app/api/quiz/sessions/[id]/route";
import { DELETE as quizPruneAllDelete } from "@/app/api/quiz/sessions/prune-all/route";
import { GET as quizStatsGet } from "@/app/api/quiz/stats/route";
import { POST as quizTranscribePost } from "@/app/api/quiz/transcribe/route";
import { hashPassword } from "@/lib/auth";
import {
  computeNextMastery,
  computeScoreTrend,
  selectAdaptiveWords,
  tierFromScore,
} from "@/lib/quiz-engine";
import type { WordWithMastery } from "@/lib/quiz-types";
import type { WordEntry } from "@/lib/types";

function makeWordWithMastery(
  id: string,
  word: string,
  masteryScore: number,
  timesTested: number,
  nextReviewDaysOffset: number
): WordWithMastery {
  const now = new Date("2026-12-26T12:00:00.000Z");
  const entry: WordEntry = {
    id,
    word,
    normalized_word: word.toLowerCase(),
    language: "english",
    context_sentence: null,
    normalized_context: "",
    pronunciation_phonetic: word.toUpperCase(),
    pronunciation_syllables: word.toLowerCase(),
    pronunciation_ipa: `/${word.toLowerCase()}/`,
    core_meaning: `Meaning of ${word}`,
    parts_of_speech: [{ pos: "Noun", usage_note: "usage" }],
    contextual_meanings: [{ context: "General", meaning: "General meaning" }],
    synonyms: [],
    antonyms: [],
    examples: [{ sentence: `This is ${word}.` }],
    search_count: 1,
    created_at: now.toISOString(),
    last_searched_at: now.toISOString(),
  };

  return {
    word: entry,
    mastery:
      timesTested === 0
        ? null
        : {
            word_id: id,
            mastery_score: masteryScore,
            ease_factor: 2.5,
            interval_days: 1,
            streak: masteryScore >= 75 ? 3 : 0,
            times_tested: timesTested,
            times_correct: masteryScore >= 75 ? timesTested : 0,
            weak_areas: masteryScore < 40 ? ["meaning"] : [],
            last_tested_at: now.toISOString(),
            next_review_at: new Date(
              now.getTime() + nextReviewDaysOffset * 86_400_000
            ).toISOString(),
          },
  };
}

describe("Quiz SM-2 spaced repetition engine", () => {
  it("expands intervals (1 -> 3 -> 7 -> 14 -> 30+), boosts mastery, and clears weak areas on correct answers", () => {
    const t0 = new Date("2026-12-26T12:00:00.000Z");
    const firstFail = computeNextMastery("w1", null, 3, "context_scenario", t0);
    expect(firstFail.streak).toBe(0);
    expect(firstFail.interval_days).toBe(1);
    expect(firstFail.weak_areas).toContain("context_scenario");

    const pass1 = computeNextMastery("w1", firstFail, 8, "context_scenario", t0);
    expect(pass1.streak).toBe(1);
    expect(pass1.interval_days).toBe(1);
    expect(pass1.mastery_score).toBeGreaterThan(firstFail.mastery_score);
    expect(pass1.weak_areas).not.toContain("context_scenario");

    const pass2 = computeNextMastery("w1", pass1, 9, "meaning", t0);
    expect(pass2.interval_days).toBe(3);

    const pass3 = computeNextMastery("w1", pass2, 8, "meaning", t0);
    expect(pass3.interval_days).toBe(7);

    const pass4 = computeNextMastery("w1", pass3, 9, "meaning", t0);
    expect(pass4.interval_days).toBe(14);

    const pass5 = computeNextMastery("w1", pass4, 10, "meaning", t0);
    expect(pass5.interval_days).toBeGreaterThanOrEqual(30);
    expect(tierFromScore(pass5.mastery_score)).toBe("mastered");
  });

  it("resets streak and marks word due tomorrow on incorrect answer", () => {
    const t0 = new Date("2026-12-26T12:00:00.000Z");
    const mastered = makeWordWithMastery("w2", "ephemeral", 85, 4, 14).mastery!;
    const missed = computeNextMastery("w2", mastered, 4, "grammar_usage", t0);

    expect(missed.streak).toBe(0);
    expect(missed.interval_days).toBe(1);
    expect(missed.mastery_score).toBeLessThan(85);
    expect(missed.weak_areas).toContain("grammar_usage");
  });

  it("selects adaptive mix favoring due/weak words while interleaving untested and mastered", () => {
    const now = new Date("2026-12-26T12:00:00.000Z");
    const pool: WordWithMastery[] = [
      makeWordWithMastery("due-1", "a", 20, 2, -2),
      makeWordWithMastery("due-2", "b", 25, 2, -1),
      makeWordWithMastery("due-3", "c", 30, 1, 0),
      makeWordWithMastery("due-4", "d", 35, 1, -3),
      makeWordWithMastery("new-1", "e", 0, 0, 0),
      makeWordWithMastery("new-2", "f", 0, 0, 0),
      makeWordWithMastery("mast-1", "g", 90, 5, 14),
      makeWordWithMastery("mast-2", "h", 95, 6, 30),
    ];

    const selected = selectAdaptiveWords(pool, 5, now);
    expect(selected.length).toBe(5);
    const ids = selected.map((s) => s.word.id);
    expect(ids.filter((id) => id.startsWith("due-")).length).toBe(3); // 60%
    expect(ids.filter((id) => id.startsWith("new-")).length).toBe(1); // ~25%
    expect(ids.filter((id) => id.startsWith("mast-")).length).toBe(1); // ~15%
  });

  it("computes score trends comparing recent 5 quizzes vs previous 5", () => {
    expect(computeScoreTrend([]).direction).toBe("new");
    const improving = computeScoreTrend([90, 85, 80, 88, 82, 65, 60, 70, 62, 68]);
    expect(improving.direction).toBe("improving");
    expect(improving.deltaPercent).toBeGreaterThan(10);

    const dipping = computeScoreTrend([50, 55, 52, 48, 50, 80, 82, 85, 78, 80]);
    expect(dipping.direction).toBe("dipping");
  });
});

describe("Quiz API route auth guards", () => {
  beforeAll(() => {
    process.env.AUTH_SECRET = "super-secure-test-secret-over-32-characters!";
    process.env.APP_PASSWORD_HASH = hashPassword("quiz-test-password-123");
  });

  it("rejects unauthenticated requests across all 4 quiz endpoints with 401", async () => {
    const statsRes = await quizStatsGet(
      new NextRequest("http://localhost:3000/api/quiz/stats")
    );
    expect(statsRes.status).toBe(401);

    const genRes = await quizGeneratePost(
      new NextRequest("http://localhost:3000/api/quiz/generate", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ mode: "written", languageFilter: "all", questionCount: 5 }),
      })
    );
    expect(genRes.status).toBe(401);

    const evalRes = await quizEvaluatePost(
      new NextRequest("http://localhost:3000/api/quiz/evaluate", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ items: [] }),
      })
    );
    expect(evalRes.status).toBe(401);

    const compRes = await quizCompletePost(
      new NextRequest("http://localhost:3000/api/quiz/complete", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({}),
      })
    );
    expect(compRes.status).toBe(401);

    const evalAudioRes = await quizEvaluateAudioPost(
      new NextRequest("http://localhost:3000/api/quiz/evaluate-audio", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
      })
    );
    expect(evalAudioRes.status).toBe(401);

    const transcribeRes = await quizTranscribePost(
      new NextRequest("http://localhost:3000/api/quiz/transcribe", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
      })
    );
    expect(transcribeRes.status).toBe(401);

    const sampleId = "11111111-1111-4111-8111-111111111111";
    const sessionGetRes = await quizSessionGet(
      new NextRequest(`http://localhost:3000/api/quiz/sessions/${sampleId}`),
      { params: Promise.resolve({ id: sampleId }) }
    );
    expect(sessionGetRes.status).toBe(401);

    const sessionDelRes = await quizSessionDelete(
      new NextRequest(`http://localhost:3000/api/quiz/sessions/${sampleId}`, {
        method: "DELETE",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
      }),
      { params: Promise.resolve({ id: sampleId }) }
    );
    expect(sessionDelRes.status).toBe(401);

    const pruneAllRes = await quizPruneAllDelete(
      new NextRequest("http://localhost:3000/api/quiz/sessions/prune-all", {
        method: "DELETE",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
      })
    );
    expect(pruneAllRes.status).toBe(401);
  });

  it("uses MediaRecorder + Gemini audio instead of SpeechRecognition in both quiz modes", () => {
    const talkSrc = readFileSync(
      resolve(process.cwd(), "src/components/TalkQuizMode.tsx"),
      "utf8"
    );
    const writtenSrc = readFileSync(
      resolve(process.cwd(), "src/components/WrittenQuizMode.tsx"),
      "utf8"
    );

    expect(talkSrc).not.toMatch(/SpeechRecognition|webkitSpeechRecognition/);
    expect(writtenSrc).not.toMatch(/SpeechRecognition|webkitSpeechRecognition/);
    expect(talkSrc).toMatch(/MediaRecorder/);
    expect(writtenSrc).toMatch(/MediaRecorder/);
  });

  it("disables hardware echo cancellation and releases mic tracks before TTS playback for Media volume", () => {
    const audioSrc = readFileSync(
      resolve(process.cwd(), "src/lib/audio-recorder.ts"),
      "utf8"
    );
    const talkSrc = readFileSync(
      resolve(process.cwd(), "src/components/TalkQuizMode.tsx"),
      "utf8"
    );

    expect(audioSrc).toMatch(/echoCancellation:\s*false/);
    expect(audioSrc).toMatch(/noiseSuppression:\s*false/);
    expect(audioSrc).toMatch(/autoGainControl:\s*false/);
    expect(talkSrc).not.toMatch(/echoCancellation:\s*true/);
    expect(talkSrc).toMatch(/releaseMicAndVad\(\)/);
  });
});
