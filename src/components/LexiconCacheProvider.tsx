"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { LANGUAGES, type Language, type WordEntry } from "@/lib/types";
import { authFetch } from "@/lib/client-auth";
import type { QuizStatsPayload } from "@/lib/quiz-types";

export interface LanguageCounts {
  english: number;
  hindi_urdu: number;
  sanskrit: number;
  total: number;
}

const EMPTY_COUNTS: LanguageCounts = {
  english: 0,
  hindi_urdu: 0,
  sanskrit: 0,
  total: 0,
};

const STALE_MS = 30_000;

interface LexiconCacheContextValue {
  counts: LanguageCounts;
  recentWords: WordEntry[] | null;
  recentLoading: boolean;
  quizStats: QuizStatsPayload | null;
  quizStatsLoading: boolean;
  dbWarning: string | null;
  getDictionaryWords: (lang: Language) => WordEntry[] | null;
  isDictionaryLoading: (lang: Language) => boolean;
  refreshCounts: (force?: boolean) => Promise<void>;
  refreshRecent: (force?: boolean) => Promise<void>;
  refreshDictionary: (lang: Language, force?: boolean) => Promise<void>;
  refreshQuizStats: (force?: boolean) => Promise<void>;
  upsertWord: (entry: WordEntry, previousLanguage?: Language) => void;
  removeWords: (ids: string[]) => void;
  startBackgroundPrefetch: () => void;
}

const LexiconCacheContext = createContext<LexiconCacheContextValue | null>(null);

export function LexiconCacheProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [counts, setCounts] = useState<LanguageCounts>(EMPTY_COUNTS);
  const [recentWords, setRecentWords] = useState<WordEntry[] | null>(null);
  const [recentLoading, setRecentLoading] = useState(false);
  const [quizStats, setQuizStats] = useState<QuizStatsPayload | null>(null);
  const [quizStatsLoading, setQuizStatsLoading] = useState(false);
  const [dbWarning, setDbWarning] = useState<string | null>(null);
  const [byLanguage, setByLanguage] = useState<
    Partial<Record<Language, WordEntry[]>>
  >({});
  const [loadingLangs, setLoadingLangs] = useState<Partial<Record<Language, boolean>>>({});

  const countsFetchedAt = useRef(0);
  const recentFetchedAt = useRef(0);
  const quizFetchedAt = useRef(0);
  const langFetchedAt = useRef<Partial<Record<Language, number>>>({});
  const inFlight = useRef<Set<string>>(new Set());
  const prefetchedRef = useRef(false);

  const recomputeCountsFromLists = useCallback(
    (lists: Partial<Record<Language, WordEntry[]>>) => {
      const en = lists.english?.length;
      const hu = lists.hindi_urdu?.length;
      const sa = lists.sanskrit?.length;
      if (en !== undefined && hu !== undefined && sa !== undefined) {
        setCounts({
          english: en,
          hindi_urdu: hu,
          sanskrit: sa,
          total: en + hu + sa,
        });
      }
    },
    []
  );

  const refreshCounts = useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && now - countsFetchedAt.current < STALE_MS) return;
    if (inFlight.current.has("counts")) return;
    inFlight.current.add("counts");

    try {
      const res = await authFetch("/api/words/counts", { cache: "no-store" });
      if (res.status === 401) return;
      if (!res.ok) {
        setDbWarning(
          "Unable to connect to the database right now. Verify your DATABASE_URL."
        );
        return;
      }
      const data = (await res.json()) as { counts?: LanguageCounts };
      if (data.counts) {
        setCounts(data.counts);
        countsFetchedAt.current = Date.now();
        setDbWarning(null);
      }
    } catch {
      // Keep existing cached counts on transient errors
    } finally {
      inFlight.current.delete("counts");
    }
  }, []);

  const refreshRecent = useCallback(async (force = false) => {
    const now = Date.now();
    if (
      !force &&
      recentWords !== null &&
      now - recentFetchedAt.current < STALE_MS
    ) {
      return;
    }
    if (inFlight.current.has("recent")) return;
    inFlight.current.add("recent");
    if (recentWords === null) setRecentLoading(true);

    try {
      const res = await authFetch("/api/words?language=all&sort=recent&limit=12", {
        cache: "no-store",
      });
      if (res.status === 401) return;
      if (!res.ok) {
        setDbWarning(
          "Unable to connect to the database right now. Verify your DATABASE_URL."
        );
        return;
      }
      const data = (await res.json()) as {
        words?: WordEntry[];
        counts?: LanguageCounts;
      };
      if (data.words) {
        setRecentWords(data.words);
        recentFetchedAt.current = Date.now();
      }
      if (data.counts) {
        setCounts(data.counts);
        countsFetchedAt.current = Date.now();
      }
      setDbWarning(null);
    } catch {
      // Non-blocking
    } finally {
      inFlight.current.delete("recent");
      setRecentLoading(false);
    }
  }, [recentWords]);

  const refreshDictionary = useCallback(
    async (lang: Language, force = false) => {
      const now = Date.now();
      const key = `lang:${lang}`;
      const existing = byLanguage[lang];
      const fetchedAt = langFetchedAt.current[lang] ?? 0;

      if (!force && existing !== undefined && now - fetchedAt < STALE_MS) {
        return;
      }
      if (inFlight.current.has(key)) return;
      inFlight.current.add(key);

      if (existing === undefined) {
        setLoadingLangs((prev) => ({ ...prev, [lang]: true }));
      }

      try {
        const res = await authFetch(
          `/api/words?language=${lang}&sort=az&limit=500`,
          { cache: "no-store" }
        );
        if (res.status === 401) return;
        if (!res.ok) {
          setDbWarning(
            "Unable to connect to the database right now. Verify your DATABASE_URL."
          );
          return;
        }
        const data = (await res.json()) as {
          words?: WordEntry[];
          counts?: LanguageCounts;
        };
        if (data.words) {
          setByLanguage((prev) => ({ ...prev, [lang]: data.words }));
          langFetchedAt.current[lang] = Date.now();
        }
        if (data.counts) {
          setCounts(data.counts);
          countsFetchedAt.current = Date.now();
        }
        setDbWarning(null);
      } catch {
        // Non-blocking
      } finally {
        inFlight.current.delete(key);
        setLoadingLangs((prev) => ({ ...prev, [lang]: false }));
      }
    },
    [byLanguage]
  );

  const upsertWord = useCallback(
    (entry: WordEntry, previousLanguage?: Language) => {
      setRecentWords((prev) => {
        const base = prev ?? [];
        const rest = base.filter((item) => item.id !== entry.id);
        return [entry, ...rest].slice(0, 12);
      });

      setByLanguage((prev) => {
        const next: Partial<Record<Language, WordEntry[]>> = { ...prev };

        // If the word was moved to a different language dictionary, remove it from the old list.
        if (previousLanguage && previousLanguage !== entry.language) {
          const oldList = prev[previousLanguage];
          if (oldList) {
            next[previousLanguage] = oldList.filter((w) => w.id !== entry.id);
          }
        }

        const existingList = next[entry.language];
        if (!existingList) {
          langFetchedAt.current[entry.language] = 0;
        } else {
          const hadEntry = existingList.some((w) => w.id === entry.id);
          next[entry.language] = hadEntry
            ? existingList
                .map((w) => (w.id === entry.id ? entry : w))
                .sort((a, b) =>
                  a.normalized_word.localeCompare(b.normalized_word)
                )
            : [...existingList, entry].sort((a, b) =>
                a.normalized_word.localeCompare(b.normalized_word)
              );

          if (!hadEntry && (!previousLanguage || previousLanguage === entry.language)) {
            setCounts((c) => ({
              ...c,
              [entry.language]: c[entry.language] + 1,
              total: c.total + 1,
            }));
          }
        }

        if (previousLanguage && previousLanguage !== entry.language) {
          setCounts((c) => ({
            ...c,
            [previousLanguage]: Math.max(0, c[previousLanguage] - 1),
            [entry.language]: c[entry.language] + 1,
          }));
        }

        return next;
      });
    },
    []
  );

  const removeWords = useCallback(
    (ids: string[]) => {
      const target = new Set(ids);
      setRecentWords((prev) =>
        prev ? prev.filter((item) => !target.has(item.id)) : prev
      );
      setByLanguage((prev) => {
        const next: Partial<Record<Language, WordEntry[]>> = { ...prev };
        for (const lang of LANGUAGES) {
          const list = prev[lang];
          if (list) {
            next[lang] = list.filter((w) => !target.has(w.id));
          }
        }
        recomputeCountsFromLists(next);
        return next;
      });
      // Reconcile exact counts cleanly in background.
      countsFetchedAt.current = 0;
      void refreshCounts(true);
    },
    [recomputeCountsFromLists, refreshCounts]
  );

  const refreshQuizStats = useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && quizStats !== null && now - quizFetchedAt.current < STALE_MS) {
      return;
    }
    if (inFlight.current.has("quizStats")) return;
    inFlight.current.add("quizStats");
    if (quizStats === null) setQuizStatsLoading(true);

    try {
      const res = await authFetch("/api/quiz/stats", { cache: "no-store" });
      if (res.status === 401 || !res.ok) return;
      const data = (await res.json()) as QuizStatsPayload;
      setQuizStats(data);
      quizFetchedAt.current = Date.now();
    } catch {
      // Non-blocking
    } finally {
      inFlight.current.delete("quizStats");
      setQuizStatsLoading(false);
    }
  }, [quizStats]);

  const startBackgroundPrefetch = useCallback(() => {
    if (prefetchedRef.current) return;
    prefetchedRef.current = true;

    const run = () => {
      void refreshRecent();
      void refreshQuizStats();
      for (const lang of LANGUAGES) {
        void refreshDictionary(lang);
      }
    };

    if (typeof window !== "undefined" && "requestIdleCallback" in window) {
      (
        window as unknown as {
          requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => void;
        }
      ).requestIdleCallback(run, { timeout: 1200 });
    } else {
      setTimeout(run, 180);
    }
  }, [refreshDictionary, refreshQuizStats, refreshRecent]);

  // Reset fetch guard cleanly if tab regains focus after being stale.
  useEffect(() => {
    function handleVisibility() {
      if (document.visibilityState === "visible" && prefetchedRef.current) {
        void refreshCounts();
      }
    }
    document.addEventListener("visibilitychange", handleVisibility);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibility);
  }, [refreshCounts]);

  const getDictionaryWords = useCallback(
    (lang: Language) => byLanguage[lang] ?? null,
    [byLanguage]
  );

  const isDictionaryLoading = useCallback(
    (lang: Language) => Boolean(loadingLangs[lang]) && byLanguage[lang] === undefined,
    [byLanguage, loadingLangs]
  );

  return (
    <LexiconCacheContext.Provider
      value={{
        counts,
        recentWords,
        recentLoading,
        quizStats,
        quizStatsLoading,
        dbWarning,
        getDictionaryWords,
        isDictionaryLoading,
        refreshCounts,
        refreshRecent,
        refreshDictionary,
        refreshQuizStats,
        upsertWord,
        removeWords,
        startBackgroundPrefetch,
      }}
    >
      {children}
    </LexiconCacheContext.Provider>
  );
}

export function useLexiconCache(): LexiconCacheContextValue {
  const ctx = useContext(LexiconCacheContext);
  if (!ctx) {
    throw new Error("useLexiconCache must be used inside LexiconCacheProvider.");
  }
  return ctx;
}
