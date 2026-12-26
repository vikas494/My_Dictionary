"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Clock,
  MessageSquareQuote,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { BottomTabBar, type HomeTab } from "@/components/BottomTabBar";
import { LanguageBadge } from "@/components/LanguageBadge";
import { useLexiconCache } from "@/components/LexiconCacheProvider";
import { SelectableWordItem } from "@/components/SelectableWordItem";
import { SelectionToolbar } from "@/components/SelectionToolbar";
import { WordCard } from "@/components/WordCard";
import { WordCardSkeleton } from "@/components/WordCardSkeleton";
import {
  buildDropdownOptions,
  WordSuggestionsDropdown,
  type DropdownOption,
} from "@/components/WordSuggestionsDropdown";
import { isCloseTypo } from "@/lib/fuzzy";
import { authFetch } from "@/lib/client-auth";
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

// Only block swipes starting on buttons/links/selects — inputs & textareas DO allow horizontal swipe!
function isHardBlockedSwipeOrigin(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest("button, a, select, [data-no-swipe]"));
}

function hasActiveTextSelection(target: EventTarget | null): boolean {
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement
  ) {
    return (
      document.activeElement === target &&
      target.value.length > 0 &&
      target.selectionStart !== null &&
      target.selectionEnd !== null &&
      target.selectionStart !== target.selectionEnd
    );
  }
  return false;
}

interface SuggestCacheValue {
  suggestions: WordSuggestion[];
  autocompleteSuggestions: string[];
  spellingSuggestions: string[];
}

export function HomeWorkspace() {
  const {
    counts,
    recentWords: cachedRecent,
    recentLoading,
    dbWarning,
    getDictionaryWords,
    refreshRecent,
    upsertWord,
    removeWords,
    startBackgroundPrefetch,
  } = useLexiconCache();

  const recentWords = useMemo(() => cachedRecent ?? [], [cachedRecent]);

  // Two homepage tabs: "word" & "context"
  const [activeTab, setActiveTab] = useState<HomeTab>("word");

  // Word tab state
  const [query, setQuery] = useState("");
  // Context tab state
  const [contextSentence, setContextSentence] = useState("");
  const [contextWord, setContextWord] = useState("");

  const [language, setLanguage] = useState<LanguageFilter>("auto");

  // Shared live suggestions (instant local RAM + fast Datamuse/Google Suggest)
  const [suggestions, setSuggestions] = useState<WordSuggestion[]>([]);
  const [autocompleteSuggestions, setAutocompleteSuggestions] = useState<
    string[]
  >([]);
  const [spellingSuggestions, setSpellingSuggestions] = useState<string[]>([]);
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

  // Long-press multi-select state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [selectionMode, setSelectionMode] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  // Smooth horizontal swipe drag state (unified touch + mouse!)
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const swipeContainerRef = useRef<HTMLDivElement>(null);
  const swipeStateRef = useRef<{
    active: boolean;
    source: "touch" | "mouse" | null;
    target: EventTarget | null;
    startX: number;
    startY: number;
    startTime: number;
    axis: "none" | "horizontal" | "vertical";
    lastDx: number;
  }>({
    active: false,
    source: null,
    target: null,
    startX: 0,
    startY: 0,
    startTime: 0,
    axis: "none",
    lastDx: 0,
  });

  const inputRef = useRef<HTMLInputElement>(null);
  const contextWordInputRef = useRef<HTMLInputElement>(null);
  const wordSearchBoxRef = useRef<HTMLFormElement>(null);
  const contextWordBoxRef = useRef<HTMLDivElement>(null);
  const suggestAbortRef = useRef<AbortController | null>(null);
  const clientSuggestCacheRef = useRef<Map<string, SuggestCacheValue>>(
    new Map()
  );
  const pushedHistoryRef = useRef(false);
  const savedScrollYRef = useRef(0);
  const wordOriginTabRef = useRef<HomeTab>("word");

  // True Back navigation: sync phone/browser hardware Back with Home Word/Context tabs
  useEffect(() => {
    function handlePopState(e: PopStateEvent) {
      const state = e.state as {
        lexiconView?: string;
        originTab?: HomeTab;
      } | null;
      if (!state || state.lexiconView !== "word") {
        pushedHistoryRef.current = false;
        setSelectedWord(null);
        setLookupSource(undefined);
        setError(null);
        setActiveTab(state?.originTab ?? wordOriginTabRef.current);
        const y = savedScrollYRef.current;
        requestAnimationFrame(() => window.scrollTo(0, y));
      }
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const openWordWithHistory = useCallback(
    (entry: WordEntry, source: LookupSource, originTab: HomeTab) => {
      savedScrollYRef.current = window.scrollY;
      wordOriginTabRef.current = originTab;
      if (!pushedHistoryRef.current) {
        const url = `/?word=${encodeURIComponent(entry.id)}&tab=${originTab}`;
        window.history.pushState(
          {
            lexiconView: "word",
            wordId: entry.id,
            originTab,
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
    []
  );

  const handleBackFromWord = useCallback(() => {
    if (pushedHistoryRef.current) {
      window.history.back();
    } else {
      setSelectedWord(null);
      setLookupSource(undefined);
      setError(null);
      setActiveTab(wordOriginTabRef.current);
    }
  }, []);

  // Hydrate immediately from RAM cache + kick off quiet idle prefetch for all 3 dictionaries
  useEffect(() => {
    void refreshRecent();
    startBackgroundPrefetch();
  }, [refreshRecent, startBackgroundPrefetch]);

  const activeWordInput = activeTab === "word" ? query : contextWord;
  const normalizedActiveInput = activeWordInput
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();

  // Flatten all cached saved words for 0ms instant in-memory prefix/fuzzy filtering
  const allCachedSavedWords = useMemo(() => {
    const map = new Map<string, WordEntry>();
    for (const w of recentWords) map.set(w.id, w);
    for (const lang of ["english", "hindi_urdu", "sanskrit"] as const) {
      const list = getDictionaryWords(lang);
      if (list) {
        for (const w of list) map.set(w.id, w);
      }
    }
    return Array.from(map.values());
  }, [getDictionaryWords, recentWords]);

  const hasExactMatchInSuggestions = useMemo(
    () =>
      suggestions.some(
        (s) =>
          s.normalized_word === normalizedActiveInput &&
          (language === "auto" || s.language === language) &&
          !s.context_sentence
      ),
    [suggestions, normalizedActiveInput, language]
  );

  const showAiAction =
    activeTab === "word" &&
    normalizedActiveInput.length > 0 &&
    !hasExactMatchInSuggestions;

  const dropdownOptions = useMemo(
    () =>
      buildDropdownOptions({
        query: activeWordInput,
        suggestions,
        autocompleteSuggestions,
        spellingSuggestions,
        showAiAction,
        maxItems: 7,
      }),
    [
      activeWordInput,
      suggestions,
      autocompleteSuggestions,
      spellingSuggestions,
      showAiAction,
    ]
  );

  const clearSuggestionsState = useCallback(() => {
    suggestAbortRef.current?.abort();
    setDropdownOpen(false);
    setActiveIndex(-1);
    setSuggestions([]);
    setAutocompleteSuggestions([]);
    setSpellingSuggestions([]);
    setSuggestLoading(false);
  }, []);

  const blurActiveField = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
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

  const switchTab = useCallback(
    (tab: HomeTab) => {
      setActiveTab(tab);
      clearSuggestionsState();
      setError(null);
      setDragOffsetPx(0);
      setIsDragging(false);
    },
    [clearSuggestionsState]
  );

  // Global keyboard shortcuts: `/` focuses active word search, `Esc` closes dropdown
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
        if (activeTab === "word") {
          inputRef.current?.focus();
        } else {
          contextWordInputRef.current?.focus();
        }
      } else if (e.key === "Escape") {
        clearSuggestionsState();
        blurActiveField();
      }
    }
    window.addEventListener("keydown", handleGlobalKey);
    return () => window.removeEventListener("keydown", handleGlobalKey);
  }, [activeTab, blurActiveField, clearSuggestionsState]);

  // Close dropdown when clicking outside active input or the top-level suggestion portal
  useEffect(() => {
    function handlePointerDownOutside(e: PointerEvent) {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest("[data-suggestions-portal='true']")) return;
      if (wordSearchBoxRef.current?.contains(target)) return;
      if (contextWordBoxRef.current?.contains(target)) return;
      setDropdownOpen(false);
      setActiveIndex(-1);
    }
    document.addEventListener("pointerdown", handlePointerDownOutside);
    return () =>
      document.removeEventListener("pointerdown", handlePointerDownOutside);
  }, []);

  // Ultra-fast Google-like live suggestions:
  // 1) 0ms instant in-memory Saved word matches (prefix + fuzzy)
  // 2) Client Map cache check (0ms on backspace / retyping)
  // 3) 130ms debounced /api/suggest call (Datamuse + Google Suggest + Neon DB in parallel, AbortController canceled!)
  useEffect(() => {
    const trimmed = activeWordInput.trim();
    const normalized = trimmed.replace(/\s+/g, " ").toLowerCase();
    suggestAbortRef.current?.abort();

    if (!normalized || normalized.length < 2) {
      setSuggestions([]);
      setAutocompleteSuggestions([]);
      setSpellingSuggestions([]);
      setSuggestLoading(false);
      setActiveIndex(-1);
      return;
    }

    // Step 1: 0ms instant saved word matches from client RAM cache
    const localSaved: WordSuggestion[] = allCachedSavedWords
      .filter(
        (item) =>
          (language === "auto" || item.language === language) &&
          (item.normalized_word.includes(normalized) ||
            (normalized.length >= 3 &&
              isCloseTypo(normalized, item.normalized_word).match))
      )
      .sort((a, b) => {
        const rank = (w: string) =>
          w === normalized ? 0 : w.startsWith(normalized) ? 1 : w.includes(normalized) ? 2 : 3;
        return rank(a.normalized_word) - rank(b.normalized_word);
      })
      .slice(0, 4)
      .map((item) => ({
        id: item.id,
        word: item.word,
        normalized_word: item.normalized_word,
        language: item.language,
        core_meaning: item.core_meaning,
        search_count: item.search_count,
        context_sentence: item.context_sentence,
        matchType:
          item.normalized_word === normalized
            ? "exact"
            : item.normalized_word.startsWith(normalized)
              ? "prefix"
              : item.normalized_word.includes(normalized)
                ? "contains"
                : "fuzzy",
      }));

    if (localSaved.length > 0) {
      setSuggestions(localSaved);
    }

    // Step 2: Check client Map cache (0ms on backspace/retype!)
    const cacheKey = `${language}:${normalized}`;
    const cached = clientSuggestCacheRef.current.get(cacheKey);
    if (cached) {
      setSuggestions(cached.suggestions);
      setAutocompleteSuggestions(cached.autocompleteSuggestions);
      setSpellingSuggestions(cached.spellingSuggestions);
      setSuggestLoading(false);
      setActiveIndex(-1);
      return;
    }

    // Step 3: Fast 130ms debounced network request (Datamuse + Google Suggest + Neon DB)
    const timer = setTimeout(async () => {
      const controller = new AbortController();
      suggestAbortRef.current = controller;
      setSuggestLoading(true);

      try {
        const params = new URLSearchParams({
          q: trimmed,
          language,
          limit: "7",
          spelling: "true",
        });
        const res = await authFetch(`/api/suggest?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          suggestions?: WordSuggestion[];
          autocompleteSuggestions?: string[];
          spellingSuggestions?: string[];
        };
        const value: SuggestCacheValue = {
          suggestions: data.suggestions ?? [],
          autocompleteSuggestions: data.autocompleteSuggestions ?? [],
          spellingSuggestions: data.spellingSuggestions ?? [],
        };
        // Bounded client cache (200 entries)
        if (clientSuggestCacheRef.current.size >= 200) {
          const oldest = clientSuggestCacheRef.current.keys().next().value;
          if (oldest !== undefined) {
            clientSuggestCacheRef.current.delete(oldest);
          }
        }
        clientSuggestCacheRef.current.set(cacheKey, value);

        setSuggestions(value.suggestions);
        setAutocompleteSuggestions(value.autocompleteSuggestions);
        setSpellingSuggestions(value.spellingSuggestions);
        setActiveIndex(-1);
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          // Keep instant local matches cleanly
        }
      } finally {
        setSuggestLoading(false);
      }
    }, 130);

    return () => {
      clearTimeout(timer);
      suggestAbortRef.current?.abort();
    };
  }, [activeWordInput, allCachedSavedWords, language]);

  const executeLookup = useCallback(
    async (
      term: string,
      opts?: {
        lang?: LanguageFilter;
        forceRefresh?: boolean;
        contextSentence?: string | null;
        clearInputsOnSuccess?: boolean;
      }
    ) => {
      const clean = term.trim().replace(/\s+/g, " ");
      if (!clean) return;

      const cleanContext = opts?.contextSentence?.trim() || null;
      const effectiveLang = opts?.lang ?? language;
      const isRefresh = Boolean(opts?.forceRefresh);
      const shouldClear = opts?.clearInputsOnSuccess ?? false;

      clearSuggestionsState();
      blurActiveField();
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
            language: effectiveLang,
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
          setError(data.error ?? "Unable to look up that word right now.");
          return;
        }

        // Auto-clear fields ONLY after a valid successful lookup!
        if (shouldClear) {
          if (cleanContext) {
            setContextSentence("");
            setContextWord("");
          } else {
            setQuery("");
          }
          clientSuggestCacheRef.current.clear();
        }

        openWordWithHistory(
          data.word,
          data.source ?? "ai",
          cleanContext ? "context" : activeTab
        );
        upsertWord(data.word);
      } catch {
        setError("Network error while looking up word. Please try again.");
      } finally {
        setSearching(false);
        setRefreshing(false);
        setSearchingTerm("");
      }
    },
    [activeTab, blurActiveField, clearSuggestionsState, language, openWordWithHistory, upsertWord]
  );

  const executeContextSubmit = useCallback(() => {
    const cleanSentence = contextSentence.trim().replace(/\s+/g, " ");
    const cleanWord = contextWord.trim().replace(/\s+/g, " ");
    if (!cleanSentence) {
      setError("Please enter the sentence in the Context box first.");
      return;
    }
    if (!cleanWord) {
      setError("Please enter the specific word you want to understand.");
      contextWordInputRef.current?.focus();
      return;
    }
    void executeLookup(cleanWord, {
      contextSentence: cleanSentence,
      clearInputsOnSuccess: true,
    });
  }, [contextSentence, contextWord, executeLookup]);

  const openSavedWordInstant = useCallback(
    async (id: string, fallbackEntry?: WordEntry) => {
      clearSuggestionsState();
      blurActiveField();
      setError(null);

      // Clear inputs cleanly when opening a saved word
      setQuery("");
      setContextSentence("");
      setContextWord("");

      if (fallbackEntry) {
        openWordWithHistory(fallbackEntry, "cache", activeTab);
        void authFetch("/api/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            word: fallbackEntry.word,
            language: fallbackEntry.language,
            mode: fallbackEntry.context_sentence ? "context" : "word",
            ...(fallbackEntry.context_sentence
              ? { contextSentence: fallbackEntry.context_sentence }
              : {}),
          }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data: { word?: WordEntry } | null) => {
            if (data?.word) upsertWord(data.word);
          })
          .catch(() => {});
        return;
      }

      setSearching(true);
      try {
        const res = await authFetch(`/api/words/${encodeURIComponent(id)}`);
        const data = (await res.json().catch(() => ({}))) as {
          word?: WordEntry;
          error?: string;
        };
        if (!res.ok || !data.word) {
          setError(data.error ?? "Unable to open saved word.");
          return;
        }
        openWordWithHistory(data.word, "cache", activeTab);
        upsertWord(data.word);
      } catch {
        setError("Unable to open saved word right now.");
      } finally {
        setSearching(false);
      }
    },
    [activeTab, blurActiveField, clearSuggestionsState, openWordWithHistory, upsertWord]
  );

  const handleSelectDropdownOption = useCallback(
    (option: DropdownOption) => {
      if (option.kind === "saved" && option.suggestion) {
        if (activeTab === "context" && contextSentence.trim()) {
          void executeLookup(option.suggestion.word, {
            contextSentence: contextSentence.trim(),
            clearInputsOnSuccess: true,
          });
        } else {
          void openSavedWordInstant(option.suggestion.id);
        }
        return;
      }

      if (option.kind === "autocomplete" || option.kind === "spelling") {
        // Strictly opt-in: user explicitly tapped a suggestion.
        if (activeTab === "context") {
          const cleanCtx = contextSentence.trim();
          if (cleanCtx) {
            void executeLookup(option.word, {
              contextSentence: cleanCtx,
              clearInputsOnSuccess: true,
            });
          } else {
            setContextWord(option.word);
            clearSuggestionsState();
            contextWordInputRef.current?.focus();
          }
        } else {
          void executeLookup(option.word, { clearInputsOnSuccess: true });
        }
        return;
      }

      // Direct AI lookup of the exact raw typed query (no auto-correct!)
      void executeLookup(query, { clearInputsOnSuccess: true });
    },
    [
      activeTab,
      clearSuggestionsState,
      contextSentence,
      executeLookup,
      openSavedWordInstant,
      query,
    ]
  );

  const handleDeleteWord = useCallback(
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
      clientSuggestCacheRef.current.clear();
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
    clientSuggestCacheRef.current.clear();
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
        void refreshRecent(true);
      }
    } catch {
      setError("Network error while deleting selected words.");
      void refreshRecent(true);
    } finally {
      setBulkDeleting(false);
    }
  }, [bulkDeleting, exitSelection, refreshRecent, removeWords, selectedIds]);

  function handleInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!dropdownOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      if (dropdownOptions.length > 0) setDropdownOpen(true);
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (dropdownOptions.length > 0) {
        setActiveIndex((prev) => (prev + 1) % dropdownOptions.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (dropdownOptions.length > 0) {
        setActiveIndex(
          (prev) => (prev - 1 + dropdownOptions.length) % dropdownOptions.length
        );
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (dropdownOpen && activeIndex >= 0) {
        const picked = dropdownOptions[activeIndex];
        if (picked) {
          handleSelectDropdownOption(picked);
          return;
        }
      }
      // CRITICAL NO-AUTOCORRECT: submit the EXACT raw typed query!
      if (activeTab === "context") {
        executeContextSubmit();
      } else {
        void executeLookup(query, { clearInputsOnSuccess: true });
      }
    }
  }

  // Smart horizontal swipe engine — works even when starting directly on <input> or <textarea>!
  const beginSwipe = useCallback(
    (
      source: "touch" | "mouse",
      x: number,
      y: number,
      target: EventTarget | null
    ) => {
      if (selectedWord || searching || selectionMode) return;
      if (isHardBlockedSwipeOrigin(target)) return;

      swipeStateRef.current = {
        active: true,
        source,
        target,
        startX: x,
        startY: y,
        startTime: Date.now(),
        axis: "none",
        lastDx: 0,
      };
    },
    [searching, selectedWord, selectionMode]
  );

  const moveSwipe = useCallback(
    (source: "touch" | "mouse", x: number, y: number) => {
      const state = swipeStateRef.current;
      if (!state.active || state.source !== source) return;

      const dx = x - state.startX;
      const dy = y - state.startY;

      if (state.axis === "none") {
        if (Math.hypot(dx, dy) < 10) return;

        // Vertical scroll always wins
        if (Math.abs(dy) >= Math.abs(dx)) {
          state.axis = "vertical";
          state.active = false;
          setIsDragging(false);
          setDragOffsetPx(0);
          return;
        }

        const startedOnField =
          state.target instanceof HTMLInputElement ||
          state.target instanceof HTMLTextAreaElement;

        if (startedOnField) {
          if (hasActiveTextSelection(state.target)) {
            state.axis = "vertical";
            state.active = false;
            return;
          }
          if (!(Math.abs(dx) > Math.abs(dy) * 1.4 && Math.abs(dx) > 18)) {
            return;
          }
          blurActiveField();
        }

        state.axis = "horizontal";
        setIsDragging(true);
        setDropdownOpen(false);
      }

      if (state.axis === "horizontal") {
        state.lastDx = dx;
        const isPushingPastEdge =
          (activeTab === "word" && dx > 0) ||
          (activeTab === "context" && dx < 0);
        setDragOffsetPx(isPushingPastEdge ? dx * 0.22 : dx);
      }
    },
    [activeTab, blurActiveField]
  );

  const endSwipe = useCallback(
    (source: "touch" | "mouse") => {
      const state = swipeStateRef.current;
      if (!state.active || state.source !== source) return;

      const dx = state.lastDx;
      const elapsed = Math.max(1, Date.now() - state.startTime);
      const velocity = Math.abs(dx) / elapsed;
      const width = swipeContainerRef.current?.offsetWidth || 360;
      const threshold = width * 0.18;

      state.active = false;
      state.source = null;
      state.target = null;

      if (state.axis === "horizontal") {
        const shouldSwitch =
          Math.abs(dx) > threshold || (velocity > 0.35 && Math.abs(dx) > 36);
        if (shouldSwitch) {
          if (dx < 0 && activeTab === "word") {
            setActiveTab("context");
            clearSuggestionsState();
            setError(null);
          } else if (dx > 0 && activeTab === "context") {
            setActiveTab("word");
            clearSuggestionsState();
            setError(null);
          }
        }
      }

      state.axis = "none";
      state.lastDx = 0;
      setIsDragging(false);
      setDragOffsetPx(0);
    },
    [activeTab, clearSuggestionsState]
  );

  const baseTranslatePercent = activeTab === "word" ? 0 : -50;
  const activeAnchorEl =
    activeTab === "word"
      ? wordSearchBoxRef.current
      : contextWordBoxRef.current;

  return (
    <AppShell counts={counts}>
      <div className="pb-24 sm:pb-22">
        {dbWarning ? (
          <div
            role="alert"
            className="mb-5 flex items-start gap-2.5 rounded-xl border border-amber-300/70 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{dbWarning}</span>
          </div>
        ) : null}

        {/* Active Result or Skeleton */}
        {searching ? (
          <WordCardSkeleton word={searchingTerm} />
        ) : selectedWord ? (
          <WordCard
            entry={selectedWord}
            source={lookupSource}
            refreshing={refreshing}
            onBack={handleBackFromWord}
            backLabel={wordOriginTabRef.current === "context" ? "Context" : "Home"}
            onSelectRelated={(word) =>
              void executeLookup(word, {
                lang: selectedWord.language,
                clearInputsOnSuccess: true,
              })
            }
            onRefresh={(entry) =>
              void executeLookup(entry.word, {
                lang: entry.language,
                forceRefresh: true,
                contextSentence: entry.context_sentence,
              })
            }
            onWordUpdated={(updated, updatedSource, prevLang) => {
              setSelectedWord(updated);
              setLookupSource(updatedSource);
              clientSuggestCacheRef.current.clear();
              upsertWord(updated, prevLang);
            }}
            onWordMerged={(mergedWord, removedId) => {
              clientSuggestCacheRef.current.clear();
              removeWords([removedId]);
              upsertWord(mergedWord);
              setSelectedWord(mergedWord);
              setLookupSource("cache");
            }}
            onDelete={handleDeleteWord}
          />
        ) : (
          /* Smooth Left/Right Swipeable Tab Viewport (works even starting on inputs/textareas!) */
          <div
            ref={swipeContainerRef}
            onTouchStart={(e) => {
              const touch = e.touches[0];
              if (touch) {
                beginSwipe("touch", touch.clientX, touch.clientY, e.target);
              }
            }}
            onTouchMove={(e) => {
              const touch = e.touches[0];
              if (touch) {
                moveSwipe("touch", touch.clientX, touch.clientY);
              }
            }}
            onTouchEnd={() => endSwipe("touch")}
            onTouchCancel={() => endSwipe("touch")}
            onPointerDown={(e) => {
              if (e.pointerType !== "mouse" || e.button !== 0) return;
              beginSwipe("mouse", e.clientX, e.clientY, e.target);
            }}
            onPointerMove={(e) => {
              if (e.pointerType !== "mouse") return;
              moveSwipe("mouse", e.clientX, e.clientY);
            }}
            onPointerUp={(e) => {
              if (e.pointerType !== "mouse") return;
              endSwipe("mouse");
            }}
            onPointerCancel={(e) => {
              if (e.pointerType !== "mouse") return;
              endSwipe("mouse");
            }}
            className="overflow-x-clip touch-pan-y"
          >
            <div
              className="flex w-[200%] will-change-transform"
              style={{
                transform: `translate3d(calc(${baseTranslatePercent}% + ${dragOffsetPx}px), 0, 0)`,
                transition: isDragging
                  ? "none"
                  : "transform 340ms cubic-bezier(0.22, 1, 0.36, 1)",
              }}
            >
              {/* TAB 1: WORD */}
              <div className="w-1/2 shrink-0 px-0.5">
                <section className="mb-7 pt-2 sm:pt-6">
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

                  {/* Upgraded Word Search Bar (Autofill-hardened) */}
                  <div className="relative mx-auto max-w-2xl">
                    <form
                      ref={wordSearchBoxRef}
                      autoComplete="off"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void executeLookup(query, {
                          clearInputsOnSuccess: true,
                        });
                      }}
                      className="search-shell flex flex-col gap-2 rounded-3xl p-2 sm:flex-row sm:items-center sm:p-2.5"
                    >
                      <div className="relative flex flex-1 items-center">
                        <Search
                          className="pointer-events-none ml-3 h-5 w-5 shrink-0 text-ink-muted"
                          strokeWidth={1.85}
                        />
                        <input
                          ref={inputRef}
                          id="lexicon-query"
                          name="lexicon-query"
                          type="search"
                          role="combobox"
                          aria-expanded={
                            activeTab === "word" &&
                            dropdownOpen &&
                            dropdownOptions.length > 0
                          }
                          aria-controls="word-suggestions-listbox"
                          aria-autocomplete="list"
                          aria-label="Search dictionary word"
                          autoComplete="off"
                          autoCorrect="off"
                          autoCapitalize="none"
                          spellCheck={false}
                          enterKeyHint="search"
                          data-form-type="other"
                          data-lpignore="true"
                          data-1p-ignore="true"
                          value={query}
                          onFocus={() => {
                            if (query.trim().length >= 2) setDropdownOpen(true);
                          }}
                          onChange={(e) => {
                            setQuery(e.target.value);
                            setDropdownOpen(e.target.value.trim().length >= 2);
                            setError(null);
                          }}
                          onKeyDown={handleInputKeyDown}
                          placeholder="Type ephemeral, sukoon, dharma..."
                          className="h-12 w-full bg-transparent pr-10 pl-3 text-[16px] text-ink placeholder:text-ink-muted/85 focus:outline-none"
                        />
                        {query ? (
                          <button
                            type="button"
                            onClick={() => {
                              setQuery("");
                              clearSuggestionsState();
                              setError(null);
                              inputRef.current?.focus();
                            }}
                            aria-label="Clear search"
                            className="btn-glass absolute right-1 flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted hover:text-ink"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        ) : (
                          <kbd className="pointer-events-none absolute right-2 hidden rounded-lg border border-hairline bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-ink-muted shadow-xs sm:inline-block">
                            /
                          </kbd>
                        )}
                      </div>

                      <div className="flex items-center justify-end border-t border-hairline pt-2 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-2">
                        <button
                          type="submit"
                          disabled={!query.trim() || searching}
                          className="btn-premium group inline-flex h-11 w-full shrink-0 items-center justify-center gap-2 rounded-2xl px-5 text-sm font-semibold tracking-wide sm:w-auto"
                        >
                          <Sparkles className="h-3.5 w-3.5 text-amber-300 transition-transform duration-300 group-hover:scale-125 group-hover:rotate-12 dark:text-amber-600" />
                          <span>Search</span>
                          <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                        </button>
                      </div>
                    </form>

                    {/* Sleek Segmented Pill Language Selector */}
                    <div
                      role="group"
                      aria-label="Language filter"
                      className="mt-3 flex flex-wrap items-center justify-center gap-1.5"
                    >
                      {FILTER_OPTIONS.map((opt) => {
                        const active = language === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => setLanguage(opt.value)}
                            className={`min-h-[34px] rounded-full border px-3.5 text-xs font-medium transition-all duration-200 active:scale-[0.95] ${
                              active
                                ? "border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)] shadow-xs"
                                : "border-hairline bg-[var(--bg-elevated)]/75 text-ink-secondary hover:border-[var(--border-strong)] hover:text-ink"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>

                    {activeTab === "word" && error ? (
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
              </div>

              {/* TAB 2: CONTEXT */}
              <div className="w-1/2 shrink-0 px-0.5">
                <section className="mb-7 pt-2 sm:pt-6">
                  <div className="mb-7 text-center">
                    <div className="hero-badge mx-auto mb-4 inline-flex items-center gap-2 rounded-full px-3.5 py-1 text-[11px] font-medium tracking-wide text-ink-secondary">
                      <MessageSquareQuote className="h-3 w-3 text-indigo-500" />
                      <span>Sentence-Aware Lookup</span>
                    </div>
                    <h1 className="font-editorial text-4xl font-medium tracking-tight text-ink sm:text-[54px] sm:leading-[1.08]">
                      Read in context<span className="wordmark-dot">.</span>
                    </h1>
                    <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-ink-secondary sm:text-[15px]">
                      Paste a sentence and pick the word — AI decodes its exact
                      colloquial, poetic, or regional meaning.
                    </p>
                  </div>

                  {/* Two-Field Context Search Card (Autofill-hardened) */}
                  <div className="relative mx-auto max-w-2xl">
                    <form
                      autoComplete="off"
                      onSubmit={(e) => {
                        e.preventDefault();
                        executeContextSubmit();
                      }}
                      className="search-shell space-y-3.5 rounded-3xl p-4 sm:p-5"
                    >
                      <div>
                        <label
                          htmlFor="lexicon-context-sentence"
                          className="mb-1.5 block text-[11px] font-semibold tracking-wider text-ink-muted uppercase"
                        >
                          Context
                        </label>
                        <textarea
                          id="lexicon-context-sentence"
                          name="lexicon-context-sentence"
                          rows={2}
                          autoComplete="off"
                          autoCorrect="off"
                          autoCapitalize="none"
                          spellCheck={false}
                          data-form-type="other"
                          data-lpignore="true"
                          data-1p-ignore="true"
                          value={contextSentence}
                          onChange={(e) => {
                            setContextSentence(e.target.value);
                            setError(null);
                          }}
                          placeholder="e.g., mar mar ke bukani banadunga"
                          className="w-full resize-none rounded-2xl border border-hairline bg-[var(--bg)] px-4 py-3 text-[15px] leading-relaxed text-ink placeholder:text-ink-muted/85 shadow-[inset_0_1px_2px_rgba(0,0,0,0.03)] focus:border-[var(--accent)] focus:ring-3 focus:ring-[var(--ring)] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="lexicon-context-word"
                          className="mb-1.5 block text-[11px] font-semibold tracking-wider text-ink-muted uppercase"
                        >
                          Word
                        </label>
                        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                          <div
                            ref={contextWordBoxRef}
                            className="relative flex-1"
                          >
                            <input
                              ref={contextWordInputRef}
                              id="lexicon-context-word"
                              name="lexicon-context-word"
                              type="search"
                              role="combobox"
                              aria-expanded={
                                activeTab === "context" &&
                                dropdownOpen &&
                                dropdownOptions.length > 0
                              }
                              aria-controls="context-word-suggestions-listbox"
                              aria-autocomplete="list"
                              autoComplete="off"
                              autoCorrect="off"
                              autoCapitalize="none"
                              spellCheck={false}
                              enterKeyHint="search"
                              data-form-type="other"
                              data-lpignore="true"
                              data-1p-ignore="true"
                              value={contextWord}
                              onFocus={() => {
                                if (contextWord.trim().length >= 2) {
                                  setDropdownOpen(true);
                                }
                              }}
                              onChange={(e) => {
                                setContextWord(e.target.value);
                                setDropdownOpen(
                                  e.target.value.trim().length >= 2
                                );
                                setError(null);
                              }}
                              onKeyDown={handleInputKeyDown}
                              placeholder="e.g., bukani"
                              className="h-12 w-full rounded-2xl border border-hairline bg-[var(--bg)] pr-10 pl-4 text-[16px] text-ink placeholder:text-ink-muted/85 shadow-[inset_0_1px_2px_rgba(0,0,0,0.03)] focus:border-[var(--accent)] focus:ring-3 focus:ring-[var(--ring)] focus:outline-none"
                            />
                            {contextWord ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setContextWord("");
                                  clearSuggestionsState();
                                  contextWordInputRef.current?.focus();
                                }}
                                aria-label="Clear context word"
                                className="btn-glass absolute top-1/2 right-1.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-xl text-ink-muted hover:text-ink"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            ) : null}
                          </div>

                          <button
                            type="submit"
                            disabled={
                              !contextSentence.trim() ||
                              !contextWord.trim() ||
                              searching
                            }
                            className="btn-premium group inline-flex h-12 w-full shrink-0 items-center justify-center gap-2 rounded-2xl px-5 text-sm font-semibold tracking-wide sm:w-auto"
                          >
                            <Sparkles className="h-3.5 w-3.5 text-amber-300 transition-transform duration-300 group-hover:scale-125 group-hover:rotate-12 dark:text-amber-600" />
                            <span>Search</span>
                            <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                          </button>
                        </div>
                      </div>
                    </form>

                    {/* Sleek Segmented Pill Language Selector */}
                    <div
                      role="group"
                      aria-label="Context language filter"
                      className="mt-3 flex flex-wrap items-center justify-center gap-1.5"
                    >
                      {FILTER_OPTIONS.map((opt) => {
                        const active = language === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => setLanguage(opt.value)}
                            className={`min-h-[34px] rounded-full border px-3.5 text-xs font-medium transition-all duration-200 active:scale-[0.95] ${
                              active
                                ? "border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)] shadow-xs"
                                : "border-hairline bg-[var(--bg-elevated)]/75 text-ink-secondary hover:border-[var(--border-strong)] hover:text-ink"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>

                    {activeTab === "context" && error ? (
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
              </div>
            </div>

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
                    prefetch={true}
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
            <section
              className={`mx-auto mt-10 max-w-2xl ${selectionMode ? "pb-20" : ""}`}
            >
              <div className="mb-3.5 flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-xs font-semibold tracking-wider text-ink-muted uppercase">
                  <Clock className="h-3.5 w-3.5" />
                  Recent Searches
                </h2>
                {recentWords.length > 0 ? (
                  <span className="text-xs text-ink-muted">
                    {selectionMode
                      ? "Tap cards to select"
                      : "Hold to select · Swipe tabs"}
                  </span>
                ) : null}
              </div>

              {cachedRecent === null && recentLoading ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="skeleton-line h-[86px] rounded-2xl" />
                  <div className="skeleton-line h-[86px] rounded-2xl" />
                </div>
              ) : recentWords.length > 0 ? (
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
                            <span className="font-editorial text-xl font-medium text-ink transition group-hover:text-[var(--accent)] truncate">
                              {item.word}
                            </span>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {item.context_sentence ? (
                                <span className="rounded-full border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[9px] font-semibold tracking-wide text-indigo-700 uppercase dark:border-indigo-900/50 dark:bg-indigo-950/40 dark:text-indigo-300">
                                  Context
                                </span>
                              ) : null}
                              <LanguageBadge language={item.language} compact />
                            </div>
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
                            clearInputsOnSuccess: true,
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
          </div>
        )}

        {/* Top-level Portal Suggestions Dropdown — ALWAYS floats above Recent Words & Bottom Bar */}
        {!searching &&
        !selectedWord &&
        !isDragging &&
        dropdownOpen &&
        activeWordInput.trim().length >= 2 ? (
          <WordSuggestionsDropdown
            id={
              activeTab === "word"
                ? "word-suggestions-listbox"
                : "context-word-suggestions-listbox"
            }
            anchorEl={activeAnchorEl}
            options={dropdownOptions}
            activeIndex={activeIndex}
            loading={suggestLoading}
            language={language}
            onHoverIndex={setActiveIndex}
            onSelectOption={handleSelectDropdownOption}
          />
        ) : null}

        {selectionMode ? (
          <SelectionToolbar
            selectedCount={selectedIds.size}
            totalCount={recentWords.length}
            deleting={bulkDeleting}
            bottomOffsetClass="bottom-24 sm:bottom-20"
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
      </div>

      {/* YouTube-style fixed Bottom Tab Bar (Word & Context) */}
      <BottomTabBar
        activeTab={activeTab}
        onSelectTab={(tab) => {
          if (selectedWord) {
            setSelectedWord(null);
            setLookupSource(undefined);
            if (pushedHistoryRef.current) {
              pushedHistoryRef.current = false;
              window.history.replaceState({ originTab: tab }, "", "/");
            }
          }
          switchTab(tab);
        }}
      />
    </AppShell>
  );
}
