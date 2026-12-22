"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Clock,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { AppShell, type LanguageCounts } from "@/components/AppShell";
import { LanguageBadge } from "@/components/LanguageBadge";
import { SelectableWordItem } from "@/components/SelectableWordItem";
import { SelectionToolbar } from "@/components/SelectionToolbar";
import { WordCard } from "@/components/WordCard";
import { WordCardSkeleton } from "@/components/WordCardSkeleton";
import {
  LANGUAGE_META,
  type LanguageFilter,
  type LookupSource,
  type WordEntry,
  type WordSuggestion,
} from "@/lib/types";

const FILTER_OPTIONS: { value: LanguageFilter; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "english", label: "English" },
  { value: "hindi_urdu", label: "Hindi/Urdu" },
  { value: "sanskrit", label: "Sanskrit" },
];

const QUICK_STARTERS = [
  { word: "ephemeral", language: "english" as const },
  { word: "sukoon", language: "hindi_urdu" as const },
  { word: "khwahish", language: "hindi_urdu" as const },
  { word: "dharma", language: "sanskrit" as const },
  { word: "titiksha", language: "sanskrit" as const },
];

export function HomeWorkspace({
  initialRecentWords,
  initialCounts,
  dbWarning,
}: {
  initialRecentWords: WordEntry[];
  initialCounts: LanguageCounts;
  dbWarning?: string | null;
}) {
  const [recentWords, setRecentWords] =
    useState<WordEntry[]>(initialRecentWords);
  const [counts, setCounts] = useState<LanguageCounts>(initialCounts);

  const [query, setQuery] = useState("");
  const [language, setLanguage] = useState<LanguageFilter>("auto");

  const [suggestions, setSuggestions] = useState<WordSuggestion[]>([]);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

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

  const inputRef = useRef<HTMLInputElement>(null);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const suggestAbortRef = useRef<AbortController | null>(null);

  const normalizedQuery = query.trim().replace(/\s+/g, " ").toLowerCase();

  const hasExactMatchInSuggestions = useMemo(
    () =>
      suggestions.some(
        (s) =>
          s.normalized_word === normalizedQuery &&
          (language === "auto" || s.language === language)
      ),
    [suggestions, normalizedQuery, language]
  );

  // Build dropdown action items (saved suggestions + optional AI lookup action)
  const showAiAction = normalizedQuery.length > 0 && !hasExactMatchInSuggestions;
  const totalOptions = suggestions.length + (showAiAction ? 1 : 0);

  // Global keyboard shortcuts: `/` focuses search, `Esc` closes dropdown/clears
  useEffect(() => {
    function handleGlobalKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if (e.key === "/" && !isTyping) {
        e.preventDefault();
        inputRef.current?.focus();
      } else if (e.key === "Escape") {
        setDropdownOpen(false);
        setActiveIndex(-1);
        if (document.activeElement === inputRef.current) {
          inputRef.current?.blur();
        }
      }
    }
    window.addEventListener("keydown", handleGlobalKey);
    return () => window.removeEventListener("keydown", handleGlobalKey);
  }, []);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(e.target as Node)
      ) {
        setDropdownOpen(false);
        setActiveIndex(-1);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Debounced (200ms) live autocomplete querying the DB first
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setSuggestions([]);
      setSuggestLoading(false);
      setActiveIndex(-1);
      return;
    }

    const timer = setTimeout(async () => {
      suggestAbortRef.current?.abort();
      const controller = new AbortController();
      suggestAbortRef.current = controller;
      setSuggestLoading(true);

      try {
        const params = new URLSearchParams({
          q: trimmed,
          language,
          limit: "8",
        });
        const res = await fetch(`/api/suggest?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) {
          setSuggestions([]);
          return;
        }
        const data = (await res.json()) as { suggestions?: WordSuggestion[] };
        setSuggestions(data.suggestions ?? []);
        setActiveIndex(-1);
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setSuggestions([]);
        }
      } finally {
        setSuggestLoading(false);
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [query, language]);

  const refreshCountsAndRecent = useCallback(async () => {
    try {
      const res = await fetch("/api/words?language=all&sort=recent&limit=12");
      if (!res.ok) return;
      const data = (await res.json()) as {
        words?: WordEntry[];
        counts?: LanguageCounts;
      };
      if (data.words) setRecentWords(data.words);
      if (data.counts) setCounts(data.counts);
    } catch {
      // Non-blocking background sync
    }
  }, []);

  const executeLookup = useCallback(
    async (
      term: string,
      opts?: { lang?: LanguageFilter; forceRefresh?: boolean }
    ) => {
      const clean = term.trim().replace(/\s+/g, " ");
      if (!clean) return;

      const effectiveLang = opts?.lang ?? language;
      const isRefresh = Boolean(opts?.forceRefresh);

      setDropdownOpen(false);
      setActiveIndex(-1);
      setError(null);
      setQuery(clean);

      if (isRefresh) {
        setRefreshing(true);
      } else {
        setSearching(true);
        setSearchingTerm(clean);
      }

      try {
        const res = await fetch("/api/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            word: clean,
            language: effectiveLang,
            forceRefresh: isRefresh,
          }),
        });

        const data = (await res.json().catch(() => ({}))) as {
          source?: LookupSource;
          word?: WordEntry;
          error?: string;
        };

        if (!res.ok || !data.word) {
          setError(data.error ?? "Unable to look up that word right now.");
          return;
        }

        setSelectedWord(data.word);
        setLookupSource(data.source);

        // Optimistically update recent words list so UI responds instantly
        setRecentWords((prev) => {
          const rest = prev.filter((item) => item.id !== data.word!.id);
          return [data.word!, ...rest].slice(0, 12);
        });

        void refreshCountsAndRecent();
      } catch {
        setError("Network error while looking up word. Please try again.");
      } finally {
        setSearching(false);
        setRefreshing(false);
        setSearchingTerm("");
      }
    },
    [language, refreshCountsAndRecent]
  );

  const openSavedWordInstant = useCallback(
    async (id: string, fallbackEntry?: WordEntry) => {
      setDropdownOpen(false);
      setActiveIndex(-1);
      setError(null);

      if (fallbackEntry) {
        setSelectedWord(fallbackEntry);
        setLookupSource("cache");
        setQuery(fallbackEntry.word);
        // Touch search metrics silently in background (still 0 AI calls!)
        void fetch("/api/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            word: fallbackEntry.word,
            language: fallbackEntry.language,
          }),
        }).then(() => refreshCountsAndRecent());
        return;
      }

      setSearching(true);
      try {
        const res = await fetch(`/api/words/${encodeURIComponent(id)}`);
        const data = (await res.json().catch(() => ({}))) as {
          word?: WordEntry;
          error?: string;
        };
        if (!res.ok || !data.word) {
          setError(data.error ?? "Unable to open saved word.");
          return;
        }
        setSelectedWord(data.word);
        setLookupSource("cache");
        setQuery(data.word.word);
        void fetch("/api/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            word: data.word.word,
            language: data.word.language,
          }),
        }).then(() => refreshCountsAndRecent());
      } catch {
        setError("Unable to open saved word right now.");
      } finally {
        setSearching(false);
      }
    },
    [refreshCountsAndRecent]
  );

  const handleDeleteWord = useCallback(
    async (entry: WordEntry) => {
      const res = await fetch(`/api/words/${encodeURIComponent(entry.id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        setError("Failed to delete word.");
        return;
      }
      setSelectedWord(null);
      setLookupSource(undefined);
      setRecentWords((prev) => prev.filter((item) => item.id !== entry.id));
      void refreshCountsAndRecent();
    },
    [refreshCountsAndRecent]
  );

  const handleBulkDelete = useCallback(async () => {
    if (selectedIds.size === 0 || bulkDeleting) return;
    setBulkDeleting(true);
    setError(null);
    const ids = Array.from(selectedIds);
    try {
      const res = await fetch("/api/words/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? "Failed to delete selected words.");
        return;
      }
      const deletedSet = new Set(ids);
      setRecentWords((prev) => prev.filter((item) => !deletedSet.has(item.id)));
      exitSelection();
      void refreshCountsAndRecent();
    } catch {
      setError("Network error while deleting selected words.");
    } finally {
      setBulkDeleting(false);
    }
  }, [bulkDeleting, exitSelection, refreshCountsAndRecent, selectedIds]);

  function handleInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!dropdownOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      if (totalOptions > 0) setDropdownOpen(true);
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (totalOptions > 0) {
        setActiveIndex((prev) => (prev + 1) % totalOptions);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (totalOptions > 0) {
        setActiveIndex((prev) => (prev - 1 + totalOptions) % totalOptions);
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (dropdownOpen && activeIndex >= 0) {
        if (activeIndex < suggestions.length) {
          const picked = suggestions[activeIndex];
          if (picked) void openSavedWordInstant(picked.id);
          return;
        }
        if (showAiAction) {
          void executeLookup(query);
          return;
        }
      }
      void executeLookup(query);
    }
  }

  return (
    <AppShell counts={counts}>
      {dbWarning ? (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2.5 rounded-xl border border-amber-300/70 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{dbWarning}</span>
        </div>
      ) : null}

      {/* Editorial hero header (compacts subtly when viewing a word) */}
      <section className={selectedWord || searching ? "mb-5" : "mb-7 pt-2 sm:pt-6"}>
        {!selectedWord && !searching ? (
          <div className="mb-7 text-center">
            <div className="hero-badge mx-auto mb-4 inline-flex items-center gap-2 rounded-full px-3.5 py-1 text-[11px] font-medium tracking-wide text-ink-secondary">
              <Sparkles className="h-3 w-3 text-amber-500" />
              <span>English · Hindi/Urdu · Sanskrit</span>
            </div>
            <h1 className="font-editorial text-4xl font-medium tracking-tight text-ink sm:text-[54px] sm:leading-[1.08]">
              Discover a word<span className="wordmark-dot">.</span>
            </h1>
            <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-ink-secondary sm:text-[15px]">
              Search any word in Roman script — saved locally for instant,
              zero-cost future lookups.
            </p>
          </div>
        ) : null}

        {/* Prominent Glowing Search Bar with Live Suggestions */}
        <div ref={searchBoxRef} className="relative mx-auto max-w-2xl">
          <div className="search-shell flex flex-col gap-2 rounded-2xl p-2 sm:flex-row sm:items-center">
            <div className="relative flex flex-1 items-center">
              <Search
                className="pointer-events-none ml-3 h-5 w-5 shrink-0 text-ink-muted"
                strokeWidth={1.85}
              />
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-expanded={dropdownOpen && totalOptions > 0}
                aria-controls="word-suggestions-listbox"
                aria-autocomplete="list"
                aria-label="Search dictionary word"
                value={query}
                onFocus={() => {
                  if (query.trim()) setDropdownOpen(true);
                }}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setDropdownOpen(true);
                  setError(null);
                }}
                onKeyDown={handleInputKeyDown}
                placeholder="Type ephemeral, sukoon, dharma..."
                className="h-12 w-full bg-transparent pr-10 pl-3 text-[16px] text-ink placeholder:text-ink-muted focus:outline-none"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setSuggestions([]);
                    setDropdownOpen(false);
                    setError(null);
                    inputRef.current?.focus();
                  }}
                  aria-label="Clear search"
                  className="btn-glass absolute right-1 flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : (
                <kbd className="pointer-events-none absolute right-2 hidden rounded-md border border-hairline bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-ink-muted shadow-xs sm:inline-block">
                  /
                </kbd>
              )}
            </div>

            <div className="flex items-center gap-2 border-t border-hairline pt-2 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-2">
              <label htmlFor="lang-filter" className="sr-only">
                Language filter
              </label>
              <select
                id="lang-filter"
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageFilter)}
                className="btn-glass h-11 flex-1 cursor-pointer rounded-xl px-3 text-xs font-medium text-ink focus:outline-none sm:flex-none"
              >
                {FILTER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => void executeLookup(query)}
                disabled={!query.trim() || searching}
                className="btn-premium group inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold tracking-wide"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-300 transition-transform duration-300 group-hover:scale-125 group-hover:rotate-12 dark:text-amber-600" />
                <span>Search</span>
                <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
              </button>
            </div>
          </div>

          {/* Debounced Live Autocomplete Dropdown */}
          {dropdownOpen && query.trim().length > 0 ? (
            <div
              id="word-suggestions-listbox"
              role="listbox"
              aria-label="Word suggestions"
              className="surface-card absolute right-0 left-0 z-20 mt-2 overflow-hidden rounded-2xl shadow-lg"
            >
              {suggestLoading && suggestions.length === 0 ? (
                <div className="px-4 py-3 text-xs text-ink-muted">
                  Checking saved words...
                </div>
              ) : null}

              {suggestions.map((item, idx) => {
                const active = idx === activeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => void openSavedWordInstant(item.id)}
                    className={`flex min-h-[54px] w-full items-center justify-between gap-3 border-b border-hairline px-4 py-2.5 text-left transition last:border-b-0 ${
                      active ? "bg-[var(--bg-subtle)]" : "hover:bg-[var(--bg-subtle)]/70"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-editorial text-lg font-medium text-ink">
                          {item.word}
                        </span>
                        <LanguageBadge language={item.language} compact />
                      </div>
                      <p className="truncate text-xs text-ink-secondary">
                        {item.core_meaning}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-emerald-700 uppercase dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
                      Saved
                    </span>
                  </button>
                );
              })}

              {showAiAction ? (
                <button
                  type="button"
                  role="option"
                  aria-selected={activeIndex === suggestions.length}
                  onMouseEnter={() => setActiveIndex(suggestions.length)}
                  onClick={() => void executeLookup(query)}
                  className={`flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition ${
                    activeIndex === suggestions.length
                      ? "bg-[var(--accent-soft)]"
                      : "hover:bg-[var(--bg-subtle)]/70"
                  }`}
                >
                  <span className="flex items-center gap-2.5 text-sm font-medium text-ink">
                    <Sparkles className="h-4 w-4 text-amber-600" />
                    <span>
                      Look up{" "}
                      <span className="font-editorial italic">
                        &ldquo;{query.trim()}&rdquo;
                      </span>{" "}
                      with AI
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-ink-muted">
                    {language === "auto"
                      ? "Auto-detect"
                      : LANGUAGE_META[language].shortLabel}
                  </span>
                </button>
              ) : null}
            </div>
          ) : null}

          {/* Error banner */}
          {error ? (
            <div
              role="alert"
              className="mt-3 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}
        </div>
      </section>

      {/* Active Result or Skeleton */}
      {searching ? (
        <WordCardSkeleton word={searchingTerm} />
      ) : selectedWord ? (
        <WordCard
          entry={selectedWord}
          source={lookupSource}
          refreshing={refreshing}
          onBack={() => {
            setSelectedWord(null);
            setLookupSource(undefined);
            setError(null);
          }}
          backLabel="Back to Home"
          onSelectRelated={(word) =>
            void executeLookup(word, { lang: selectedWord.language })
          }
          onRefresh={(entry) =>
            void executeLookup(entry.word, {
              lang: entry.language,
              forceRefresh: true,
            })
          }
          onDelete={handleDeleteWord}
        />
      ) : (
        <>
          {/* Quick dictionary navigation cards */}
          <section className="mx-auto mt-7 grid max-w-2xl grid-cols-3 gap-2.5 sm:gap-3.5">
            {(["english", "hindi_urdu", "sanskrit"] as const).map((lang) => {
              const meta = LANGUAGE_META[lang];
              const accentGlow =
                lang === "english"
                  ? "rgba(99,102,241,0.12)"
                  : lang === "hindi_urdu"
                    ? "rgba(234,88,12,0.12)"
                    : "rgba(202,138,4,0.14)";
              return (
                <Link
                  key={lang}
                  href={`/dictionary/${meta.slug}`}
                  style={{
                    backgroundImage: `radial-gradient(120px circle at 100% 0%, ${accentGlow}, transparent 70%)`,
                  }}
                  className="card-interactive group flex flex-col justify-between rounded-2xl p-3.5 sm:p-4"
                >
                  <div className="flex items-center justify-between gap-1">
                    <LanguageBadge language={lang} compact />
                    <ArrowRight className="hidden h-3.5 w-3.5 text-ink-muted opacity-0 -translate-x-1 transition-all duration-200 group-hover:translate-x-0 group-hover:opacity-100 sm:block" />
                  </div>
                  <div className="mt-3.5">
                    <p className="font-editorial text-2xl font-medium text-ink transition-transform duration-200 group-hover:translate-x-0.5 sm:text-3xl">
                      {counts[lang]}
                    </p>
                    <p className="text-[11px] text-ink-muted">
                      {counts[lang] === 1 ? "word" : "words"}
                    </p>
                  </div>
                </Link>
              );
            })}
          </section>

          {/* Recent Searched Words */}
          <section className={`mx-auto mt-10 max-w-2xl ${selectionMode ? "pb-20" : ""}`}>
            <div className="mb-3.5 flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-xs font-semibold tracking-wider text-ink-muted uppercase">
                <Clock className="h-3.5 w-3.5" />
                Recent Searches
              </h2>
              {recentWords.length > 0 ? (
                <span className="text-xs text-ink-muted">
                  {selectionMode
                    ? "Tap cards to select"
                    : "Hold to select · Instant"}
                </span>
              ) : null}
            </div>

            {recentWords.length > 0 ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {recentWords.map((item) => {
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
                          void openSavedWordInstant(item.id, item);
                        }
                      }}
                      className="card-interactive group flex min-h-[86px] items-start gap-3 rounded-2xl p-4 text-left"
                    >
                      <div className="flex min-w-0 flex-1 flex-col justify-between">
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="font-editorial text-xl font-medium text-ink transition group-hover:text-[var(--accent)]">
                            {item.word}
                          </span>
                          <LanguageBadge language={item.language} compact />
                        </div>
                        <p className="mt-1.5 line-clamp-1 w-full text-xs text-ink-secondary">
                          {item.core_meaning}
                        </p>
                      </div>
                    </SelectableWordItem>
                  );
                })}
              </div>
            ) : (
              <div className="surface-card rounded-2xl p-6 text-center">
                <p className="font-editorial text-xl text-ink">
                  Your personal lexicon is ready.
                </p>
                <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-ink-secondary">
                  Look up your first word above and it will be saved here for
                  instant offline-style browsing.
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  {QUICK_STARTERS.map((starter) => (
                    <button
                      key={starter.word}
                      type="button"
                      onClick={() =>
                        void executeLookup(starter.word, {
                          lang: starter.language,
                        })
                      }
                      className="chip-interactive inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-xs font-medium text-ink"
                    >
                      <span>{starter.word}</span>
                      <span className="text-[10px] text-ink-muted">
                        {LANGUAGE_META[starter.language].shortLabel}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {selectionMode ? (
            <SelectionToolbar
              selectedCount={selectedIds.size}
              totalCount={recentWords.length}
              deleting={bulkDeleting}
              onSelectAllToggle={() => {
                if (selectedIds.size === recentWords.length) {
                  setSelectedIds(new Set());
                } else {
                  setSelectedIds(new Set(recentWords.map((w) => w.id)));
                }
              }}
              onDelete={handleBulkDelete}
              onCancel={exitSelection}
            />
          ) : null}
        </>
      )}
    </AppShell>
  );
}
