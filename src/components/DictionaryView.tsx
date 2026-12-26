"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Download,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { LanguageBadge } from "@/components/LanguageBadge";
import { useLexiconCache } from "@/components/LexiconCacheProvider";
import { SelectableWordItem } from "@/components/SelectableWordItem";
import { SelectionToolbar } from "@/components/SelectionToolbar";
import { WordCard } from "@/components/WordCard";
import { WordCardSkeleton } from "@/components/WordCardSkeleton";
import { authFetch, downloadAuthenticatedFile } from "@/lib/client-auth";
import {
  LANGUAGE_META,
  type Language,
  type LookupSource,
  type SortOption,
  type WordEntry,
} from "@/lib/types";

const SORT_OPTIONS: { value: SortOption; label: string }[] = [
  { value: "az", label: "A–Z" },
  { value: "za", label: "Z–A" },
  { value: "recent", label: "Recent" },
];

export function DictionaryView({ language }: { language: Language }) {
  const meta = LANGUAGE_META[language];
  const {
    counts,
    dbWarning,
    getDictionaryWords,
    isDictionaryLoading,
    refreshDictionary,
    upsertWord,
    removeWords,
    startBackgroundPrefetch,
  } = useLexiconCache();

  const cachedWords = getDictionaryWords(language);
  const words = useMemo(() => cachedWords ?? [], [cachedWords]);
  const loading = isDictionaryLoading(language);

  const [filterQuery, setFilterQuery] = useState("");
  const [sort, setSort] = useState<SortOption>("az");

  const [selectedWord, setSelectedWord] = useState<WordEntry | null>(null);
  const [lookupSource, setLookupSource] = useState<LookupSource | undefined>(
    undefined
  );
  const [searching, setSearching] = useState(false);
  const [searchingTerm, setSearchingTerm] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [selectionMode, setSelectionMode] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const pushedHistoryRef = useRef(false);
  const savedScrollYRef = useRef(0);

  // Instant cache display + silent background revalidation & prefetch
  useEffect(() => {
    void refreshDictionary(language);
    startBackgroundPrefetch();
  }, [language, refreshDictionary, startBackgroundPrefetch]);

  // True Back navigation: sync phone/browser hardware Back with word detail view
  useEffect(() => {
    function handlePopState(e: PopStateEvent) {
      const state = e.state as { lexiconView?: string; scrollY?: number } | null;
      if (!state || state.lexiconView !== "word") {
        pushedHistoryRef.current = false;
        setSelectedWord(null);
        setLookupSource(undefined);
        setError(null);
        const y = savedScrollYRef.current;
        requestAnimationFrame(() => window.scrollTo(0, y));
      }
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const openWordWithHistory = useCallback(
    (entry: WordEntry, source: LookupSource) => {
      savedScrollYRef.current = window.scrollY;
      if (!pushedHistoryRef.current) {
        const url = `/dictionary/${meta.slug}?word=${encodeURIComponent(entry.id)}`;
        window.history.pushState(
          {
            lexiconView: "word",
            wordId: entry.id,
            origin: language,
            scrollY: window.scrollY,
          },
          "",
          url
        );
        pushedHistoryRef.current = true;
      }
      setSelectedWord(entry);
      setLookupSource(source);
    },
    [language, meta.slug]
  );

  const handleBackToDictionary = useCallback(() => {
    if (pushedHistoryRef.current) {
      window.history.back();
    } else {
      setSelectedWord(null);
      setLookupSource(undefined);
      setError(null);
    }
  }, []);

  const toggleSelected = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      if (next.size === 0) {
        setSelectionMode(false);
      }
      return next;
    });
  }, []);

  const enterSelectionWith = useCallback((id: string) => {
    setSelectionMode(true);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const exitSelection = useCallback(() => {
    setSelectionMode(false);
    setSelectedIds(new Set());
  }, []);

  const filteredAndSorted = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    const matched = q
      ? words.filter(
          (w) =>
            w.normalized_word.includes(q) ||
            w.core_meaning.toLowerCase().includes(q) ||
            w.synonyms.some((s) => s.toLowerCase().includes(q))
        )
      : [...words];

    matched.sort((a, b) => {
      if (sort === "za") {
        return b.normalized_word.localeCompare(a.normalized_word);
      }
      if (sort === "recent") {
        return (
          Date.parse(b.created_at) - Date.parse(a.created_at) ||
          Date.parse(b.last_searched_at) - Date.parse(a.last_searched_at)
        );
      }
      return a.normalized_word.localeCompare(b.normalized_word);
    });

    return matched;
  }, [words, filterQuery, sort]);

  const groupedEntries = useMemo(() => {
    if (sort === "recent") {
      return [{ letter: "Recently Added", items: filteredAndSorted }];
    }
    const map = new Map<string, WordEntry[]>();
    for (const entry of filteredAndSorted) {
      const first = (entry.word[0] ?? "#").toUpperCase();
      const letter = /[A-Z]/.test(first) ? first : "#";
      const list = map.get(letter) ?? [];
      list.push(entry);
      map.set(letter, list);
    }
    return Array.from(map.entries()).map(([letter, items]) => ({
      letter,
      items,
    }));
  }, [filteredAndSorted, sort]);

  const lookupWord = useCallback(
    async (
      term: string,
      opts?: {
        lang?: Language | "auto";
        forceRefresh?: boolean;
        contextSentence?: string | null;
      }
    ) => {
      const clean = term.trim().replace(/\s+/g, " ");
      if (!clean) return;
      const isRefresh = Boolean(opts?.forceRefresh);
      const cleanContext = opts?.contextSentence?.trim() || null;
      setError(null);
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setSearching(true);
        setSearchingTerm(clean);
      }

      try {
        const res = await authFetch("/api/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            word: clean,
            language: opts?.lang ?? language,
            forceRefresh: isRefresh,
            mode: cleanContext ? "context" : "word",
            ...(cleanContext ? { contextSentence: cleanContext } : {}),
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          source?: LookupSource;
          word?: WordEntry;
          error?: string;
        };
        if (!res.ok || !data.word) {
          setError(data.error ?? "Unable to look up word.");
          return;
        }
        openWordWithHistory(data.word, data.source ?? "ai");
        upsertWord(data.word);
      } catch {
        setError("Network error. Please try again.");
      } finally {
        setSearching(false);
        setRefreshing(false);
        setSearchingTerm("");
      }
    },
    [language, openWordWithHistory, upsertWord]
  );

  const handleDelete = useCallback(
    async (entry: WordEntry) => {
      const res = await authFetch(`/api/words/${encodeURIComponent(entry.id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        setError("Failed to delete word.");
        return;
      }
      setSelectedWord(null);
      setLookupSource(undefined);
      removeWords([entry.id]);
    },
    [removeWords]
  );

  const handleBulkDelete = useCallback(async () => {
    if (selectedIds.size === 0 || bulkDeleting) return;
    setBulkDeleting(true);
    setError(null);
    const ids = Array.from(selectedIds);
    // Optimistically remove from UI & cache immediately
    removeWords(ids);
    exitSelection();
    try {
      const res = await authFetch("/api/words/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? "Failed to delete selected words.");
        void refreshDictionary(language, true);
      }
    } catch {
      setError("Network error while deleting selected words.");
      void refreshDictionary(language, true);
    } finally {
      setBulkDeleting(false);
    }
  }, [bulkDeleting, exitSelection, language, refreshDictionary, removeWords, selectedIds]);

  return (
    <AppShell counts={counts}>
      {dbWarning ? (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2.5 rounded-xl border border-amber-300/70 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{dbWarning}</span>
        </div>
      ) : null}

      {searching ? (
        <WordCardSkeleton word={searchingTerm} />
      ) : selectedWord ? (
        <WordCard
          entry={selectedWord}
          source={lookupSource}
          refreshing={refreshing}
          onBack={handleBackToDictionary}
          backLabel={meta.label}
          onSelectRelated={(word) =>
            void lookupWord(word, { lang: selectedWord.language })
          }
          onRefresh={(entry) =>
            void lookupWord(entry.word, {
              lang: entry.language,
              forceRefresh: true,
              contextSentence: entry.context_sentence,
            })
          }
          onWordUpdated={(updated, updatedSource, prevLang) => {
            setSelectedWord(updated);
            setLookupSource(updatedSource);
            upsertWord(updated, prevLang);
          }}
          onWordMerged={(mergedWord, removedId) => {
            removeWords([removedId]);
            upsertWord(mergedWord);
            setSelectedWord(mergedWord);
            setLookupSource("cache");
          }}
          onDelete={handleDelete}
        />
      ) : (
        <div className="space-y-6 animate-fade-up">
          {/* Header */}
          <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="mb-2.5 flex items-center gap-2">
                <LanguageBadge language={language} />
                <span className="text-xs text-ink-muted">
                  {cachedWords === null && loading
                    ? "Loading..."
                    : `${words.length} saved ${words.length === 1 ? "entry" : "entries"}`}
                  {words.length > 0
                    ? selectionMode
                      ? " · Tap words to select"
                      : " · Hold to select"
                    : ""}
                </span>
              </div>
              <h1 className="font-editorial text-3xl font-medium tracking-tight text-ink sm:text-4xl">
                {meta.label} Dictionary
              </h1>
              <p className="mt-1.5 text-sm text-ink-secondary">
                {meta.description}
              </p>
            </div>

            {/* Export buttons */}
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  void downloadAuthenticatedFile(
                    `/api/export?language=${language}&format=csv`,
                    `lexicon-${language}.csv`
                  )
                }
                className="btn-glass group inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium text-ink"
              >
                <Download className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-y-0.5" />
                Export CSV
              </button>
              <button
                type="button"
                onClick={() =>
                  void downloadAuthenticatedFile(
                    `/api/export?language=${language}&format=json`,
                    `lexicon-${language}.json`
                  )
                }
                className="btn-glass group inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium text-ink-secondary hover:text-ink"
              >
                <Download className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-y-0.5" />
                JSON
              </button>
            </div>
          </header>

          {/* In-dictionary search & sort controls */}
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <form
              autoComplete="off"
              onSubmit={(e) => e.preventDefault()}
              className="search-shell relative flex-1 rounded-xl"
            >
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="search"
                id="lexicon-dictionary-filter"
                name="lexicon-dictionary-filter"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="search"
                data-form-type="other"
                data-lpignore="true"
                data-1p-ignore="true"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder={`Filter saved ${meta.shortLabel} words, meanings, or synonyms...`}
                aria-label={`Search within ${meta.label} dictionary`}
                className="h-12 w-full bg-transparent pr-10 pl-10 text-sm text-ink placeholder:text-ink-muted focus:outline-none"
              />
              {filterQuery ? (
                <button
                  type="button"
                  onClick={() => setFilterQuery("")}
                  aria-label="Clear filter"
                  className="btn-glass absolute top-1/2 right-1.5 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-ink-muted hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </form>

            <div
              role="group"
              aria-label="Sort order"
              className="surface-card inline-flex rounded-xl p-1"
            >
              {SORT_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setSort(opt.value)}
                  className={`inline-flex min-h-[38px] items-center justify-center rounded-lg px-3.5 text-xs font-semibold transition-all duration-200 ${
                    sort === opt.value
                      ? "btn-premium"
                      : "text-ink-secondary hover:bg-[var(--bg-subtle)] hover:text-ink"
                  }`}
                >
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
          </div>

          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          {/* Word list or instant first-visit skeleton */}
          {cachedWords === null && loading ? (
            <div className="space-y-3" aria-label="Loading dictionary words">
              <div className="skeleton-line h-5 w-8 rounded" />
              <div className="skeleton-line h-[74px] w-full rounded-2xl" />
              <div className="skeleton-line h-[74px] w-full rounded-2xl" />
              <div className="skeleton-line h-[74px] w-full rounded-2xl" />
            </div>
          ) : filteredAndSorted.length > 0 ? (
            <div className={`space-y-6 ${selectionMode ? "pb-20" : ""}`}>
              {groupedEntries.map((group) => (
                <section key={group.letter}>
                  <h2 className="mb-2.5 border-b border-hairline pb-1.5 font-editorial text-lg font-medium text-ink-secondary">
                    {group.letter}
                  </h2>
                  <div className="grid gap-2.5">
                    {group.items.map((item) => {
                      const isSelected = selectedIds.has(item.id);
                      return (
                        <SelectableWordItem
                          key={item.id}
                          selected={isSelected}
                          selectionMode={selectionMode}
                          onLongPress={() => enterSelectionWith(item.id)}
                          onPress={() => {
                            if (selectionMode) {
                              toggleSelected(item.id);
                            } else {
                              openWordWithHistory(item, "cache");
                            }
                          }}
                          className="card-interactive group flex min-h-[74px] w-full items-center gap-3 rounded-2xl px-4 py-3.5 text-left"
                        >
                          <div className="flex min-w-0 flex-1 flex-col items-start gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                            <div className="flex flex-wrap items-baseline gap-2.5">
                              <span className="font-editorial text-xl font-medium text-ink transition group-hover:text-[var(--accent)]">
                                {item.word}
                              </span>
                              {item.context_sentence ? (
                                <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-indigo-700 uppercase dark:border-indigo-900/50 dark:bg-indigo-950/40 dark:text-indigo-300">
                                  Context
                                </span>
                              ) : null}
                              <span className="text-xs text-ink-muted">
                                {item.pronunciation_phonetic}
                              </span>
                            </div>
                            <p className="line-clamp-1 text-sm text-ink-secondary sm:max-w-[55%] sm:text-right">
                              {item.core_meaning}
                            </p>
                          </div>
                        </SelectableWordItem>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <div className="surface-card rounded-2xl p-8 text-center">
              <p className="font-editorial text-2xl text-ink">
                {filterQuery
                  ? `No saved match for "${filterQuery}"`
                  : `No ${meta.shortLabel} words saved yet`}
              </p>
              <p className="mx-auto mt-2 max-w-sm text-sm text-ink-secondary">
                {filterQuery
                  ? "Search this word directly with AI and save it straight to this dictionary."
                  : "Explore a starter word below to populate your personal collection."}
              </p>

              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                {filterQuery.trim() ? (
                  <button
                    type="button"
                    onClick={() => void lookupWord(filterQuery)}
                    className="btn-premium group inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 text-sm font-semibold"
                  >
                    <Sparkles className="h-4 w-4 text-amber-300 transition-transform duration-300 group-hover:scale-125 dark:text-amber-600" />
                    <span>Look up &ldquo;{filterQuery.trim()}&rdquo; with AI</span>
                  </button>
                ) : (
                  meta.sampleWords.map((word) => (
                    <button
                      key={word}
                      type="button"
                      onClick={() => void lookupWord(word)}
                      className="chip-interactive inline-flex min-h-[40px] items-center rounded-full px-4 text-sm font-medium text-ink"
                    >
                      {word}
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {selectionMode ? (
            <SelectionToolbar
              selectedCount={selectedIds.size}
              totalCount={filteredAndSorted.length}
              deleting={bulkDeleting}
              onSelectAllToggle={() => {
                if (selectedIds.size === filteredAndSorted.length) {
                  setSelectedIds(new Set());
                } else {
                  setSelectedIds(new Set(filteredAndSorted.map((w) => w.id)));
                }
              }}
              onDelete={handleBulkDelete}
              onCancel={exitSelection}
            />
          ) : null}
        </div>
      )}
    </AppShell>
  );
}
