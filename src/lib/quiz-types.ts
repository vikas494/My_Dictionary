import type { Language, WordEntry } from "@/lib/types";

export type QuizMode = "voice" | "written";
export type QuizLanguageFilter = "all" | Language;
export type QuizQuestionType =
  | "meaning"
  | "example_creation"
  | "context_scenario"
  | "grammar_usage"
  | "synonym_antonym";
export type MasteryTier = "mastered" | "learning" | "needs_practice";

export interface WordMasteryState {
  word_id: string;
  mastery_score: number;
  ease_factor: number;
  interval_days: number;
  streak: number;
  times_tested: number;
  times_correct: number;
  weak_areas: string[];
  last_tested_at: string | null;
  next_review_at: string;
}

export interface WordWithMastery {
  word: WordEntry;
  mastery: WordMasteryState | null;
}

export interface QuizQuestion {
  wordId: string;
  word: string;
  language: Language;
  questionType: QuizQuestionType;
  questionText: string;
  spokenPrompt: string;
  hint: string;
  idealAnswer: string;
  rubric: string;
  contextSentence?: string | null;
  previousMasteryScore: number;
}

export interface QuizEvaluationInput {
  wordId: string;
  word: string;
  language: Language;
  questionType: QuizQuestionType;
  questionText: string;
  idealAnswer: string;
  rubric: string;
  userAnswer: string;
}

export interface QuizEvaluationResult {
  wordId: string;
  score: number; // 0 to 10
  isCorrect: boolean; // score >= 7
  feedback: string;
  spokenFeedback: string;
  idealExample: string;
}

export interface QuizAttemptInput {
  wordId: string;
  word: string;
  questionType: QuizQuestionType;
  questionText: string;
  userAnswer: string;
  score: number;
  isCorrect: boolean;
  aiFeedback: string;
  idealExample?: string;
}

export interface MasteryUpdateSummary {
  wordId: string;
  word: string;
  previousScore: number;
  newScore: number;
  previousTier: MasteryTier;
  newTier: MasteryTier;
  nextReviewDays: number;
  streak: number;
}

export interface QuizSessionSummary {
  id: string;
  mode: QuizMode;
  language_filter: QuizLanguageFilter;
  total_questions: number;
  correct_count: number;
  score_percent: number;
  duration_sec: number;
  summary_note: string | null;
  details_pruned: boolean;
  language_scores: Partial<Record<Language, number>> | null;
  created_at: string;
}

export type VoiceCommand = "repeat" | "hint" | "skip" | "stop" | null;

export interface AudioEvaluationResult extends QuizEvaluationResult {
  transcript: string;
  command: VoiceCommand;
}

export interface QuizSessionDetailAttempt {
  id: string;
  word_id: string;
  word: string;
  language: Language;
  question_type: QuizQuestionType;
  question_text: string;
  user_answer: string;
  score: number;
  is_correct: boolean;
  ai_feedback: string;
  ideal_example: string;
  created_at: string;
}

export interface QuizSessionDetailPayload {
  session: QuizSessionSummary;
  attempts: QuizSessionDetailAttempt[];
}

export interface QuizTrend {
  deltaPercent: number | null;
  direction: "improving" | "steady" | "dipping" | "new";
  label: string;
}

export interface QuizScopeStats {
  totalQuizzes: number;
  averageScore: number;
  trend: QuizTrend;
  scoreSeries: Array<{
    id: string;
    date: string;
    score_percent: number;
    mode: QuizMode;
  }>;
  masteryBreakdown: {
    mastered: number;
    learning: number;
    needsPractice: number;
    dueToday: number;
    totalWords: number;
  };
  weakWords: Array<{
    word_id: string;
    word: string;
    language: Language;
    mastery_score: number;
    weak_areas: string[];
  }>;
  strongestAreas: string[];
  recentSessions: QuizSessionSummary[];
}

export interface LanguageSnapshotItem {
  language: Language;
  averageScore: number | null;
  masteryPercent: number;
  totalWords: number;
  mastered: number;
  dueToday: number;
  quizzesCount: number;
}

export interface QuizStatsPayload extends QuizScopeStats {
  scopes: Record<QuizLanguageFilter, QuizScopeStats>;
  languageSnapshot: LanguageSnapshotItem[];
}

export interface SessionLanguageBreakdown {
  language: Language;
  correctCount: number;
  totalQuestions: number;
  scorePercent: number;
}

export interface QuizCompleteResponse {
  session: QuizSessionSummary;
  deltaVsAverage: number | null;
  comparisonNote: string;
  spokenSummary: string;
  masteryUpdates: MasteryUpdateSummary[];
  perLanguageBreakdown: SessionLanguageBreakdown[];
}

export const QUESTION_TYPE_LABELS: Record<QuizQuestionType, string> = {
  meaning: "Meaning",
  example_creation: "Example",
  context_scenario: "Context",
  grammar_usage: "Grammar",
  synonym_antonym: "Synonyms / Antonyms",
};
