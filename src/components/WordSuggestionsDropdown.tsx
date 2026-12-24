"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Search, Sparkles, SpellCheck } from "lucide-react";
import { LanguageBadge } from "@/components/LanguageBadge";
import {
  LANGUAGE_META,
  type LanguageFilter,
  type WordSuggestion,
} from "@/lib/types";

export interface DropdownOption {
  kind: "saved" | "autocomplete" | "spelling" | "ai";
  id: string;
  word: string;
  suggestion?: WordSuggestion;
}

export function buildDropdownOptions(params: {
  query: string;
  suggestions: WordSuggestion[];
  autocompleteSuggestions?: string[];
  spellingSuggestions: string[];
  showAiAction: boolean;
  maxItems?: number;
}): DropdownOption[] {
  const maxItems = params.maxItems ?? 7;
  const options: DropdownOption[] = [];
  const seenWords = new Set<string>();

  // 1. Exact/prefix/fuzzy Saved DB matches first
  for (const s of params.suggestions) {
    if (options.length >= maxItems) break;
    options.push({
      kind: "saved",
      id: `saved-${s.id}`,
      word: s.word,
      suggestion: s,
    });
    seenWords.add(s.normalized_word);
  }

  // 2. Fast prefix / Google-like autocomplete suggestions
  for (const w of params.autocompleteSuggestions ?? []) {
    if (options.length >= maxItems) break;
    const key = w.trim().toLowerCase();
    if (seenWords.has(key)) continue;
    seenWords.add(key);
    options.push({
      kind: "autocomplete",
      id: `auto-${key}`,
      word: w,
    });
  }

  // 3. Close spelling corrections ("Did you mean?")
  for (const w of params.spellingSuggestions) {
    if (options.length >= maxItems) break;
    const key = w.trim().toLowerCase();
    if (seenWords.has(key)) continue;
    seenWords.add(key);
    options.push({
      kind: "spelling",
      id: `spell-${key}`,
      word: w,
    });
  }

  // Always offer explicit exact-query AI lookup at bottom when no exact DB match
  if (params.showAiAction && params.query.trim().length > 0) {
    options.push({
      kind: "ai",
      id: "ai-exact",
      word: params.query.trim(),
    });
  }

  return options;
}

export function WordSuggestionsDropdown({
  id,
  anchorEl,
  options,
  activeIndex,
  loading,
  language,
  onHoverIndex,
  onSelectOption,
}: {
  id: string;
  anchorEl: HTMLElement | null;
  options: DropdownOption[];
  activeIndex: number;
  loading: boolean;
  language: LanguageFilter;
  onHoverIndex: (index: number) => void;
  onSelectOption: (option: DropdownOption) => void;
}) {
  const [mounted, setMounted] = useState(false);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!anchorEl) return;

    const updatePosition = () => {
      const rect = anchorEl.getBoundingClientRect();
      const viewportH = window.innerHeight;
      const spaceBelow = viewportH - rect.bottom - 16;
      const maxHeight = Math.max(160, Math.min(360, spaceBelow));

      setPosition({
        top: rect.bottom + 8,
        left: rect.left,
        width: rect.width,
        maxHeight,
      });
    };

    updatePosition();
    window.addEventListener("scroll", updatePosition, true);
    window.addEventListener("resize", updatePosition);

    // Re-sync smoothly if container animates during tab settle
    const timer = setTimeout(updatePosition, 350);

    return () => {
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
      clearTimeout(timer);
    };
  }, [anchorEl, options.length]);

  if (!mounted || !anchorEl || !position) {
    return null;
  }

  const dropdownContent = (
    <div
      id={id}
      role="listbox"
      aria-label="Word suggestions"
      data-suggestions-portal="true"
      style={{
        position: "fixed",
        top: `${position.top}px`,
        left: `${position.left}px`,
        width: `${position.width}px`,
        maxHeight: `${position.maxHeight}px`,
      }}
      className="z-[9999] overflow-y-auto rounded-2xl border border-[#d8d1c4] bg-[#ffffff] shadow-[0_18px_48px_rgba(28,25,23,0.18),0_4px_12px_rgba(28,25,23,0.08)] dark:border-[#343339] dark:bg-[#18181b] dark:shadow-[0_22px_54px_rgba(0,0,0,0.72)]"
    >
      {loading && options.length === 0 ? (
        <div className="px-4 py-3 text-xs text-ink-muted">
          Searching suggestions...
        </div>
      ) : null}

      {options.map((opt, idx) => {
        const active = idx === activeIndex;

        // Prevent input onBlur from closing the portal before tap/click completes!
        const preventBlur = (e: React.SyntheticEvent) => {
          e.preventDefault();
        };

        if (opt.kind === "saved" && opt.suggestion) {
          const item = opt.suggestion;
          return (
            <button
              key={opt.id}
              type="button"
              role="option"
              aria-selected={active}
              onPointerDown={preventBlur}
              onMouseDown={preventBlur}
              onMouseEnter={() => onHoverIndex(idx)}
              onClick={() => onSelectOption(opt)}
              className={`flex min-h-[54px] w-full items-center justify-between gap-3 border-b border-hairline px-4 py-2.5 text-left transition last:border-b-0 ${
                active
                  ? "bg-[#f2efe9] dark:bg-[#242328]"
                  : "hover:bg-[#f6f3ee] dark:hover:bg-[#202024]"
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-editorial text-lg font-medium text-ink">
                    {item.word}
                  </span>
                  <LanguageBadge language={item.language} compact />
                  {item.context_sentence ? (
                    <span className="rounded-full border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[9px] font-semibold tracking-wide text-indigo-700 uppercase dark:border-indigo-900/50 dark:bg-indigo-950/40 dark:text-indigo-300">
                      Context
                    </span>
                  ) : null}
                </div>
                <p className="truncate text-xs text-ink-secondary">
                  {item.core_meaning}
                </p>
              </div>
              <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-emerald-700 uppercase dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
                {item.matchType === "fuzzy" ? "Saved · Close" : "Saved"}
              </span>
            </button>
          );
        }

        if (opt.kind === "autocomplete") {
          return (
            <button
              key={opt.id}
              type="button"
              role="option"
              aria-selected={active}
              onPointerDown={preventBlur}
              onMouseDown={preventBlur}
              onMouseEnter={() => onHoverIndex(idx)}
              onClick={() => onSelectOption(opt)}
              className={`flex min-h-[46px] w-full items-center justify-between gap-3 border-b border-hairline px-4 py-2 text-left transition last:border-b-0 ${
                active
                  ? "bg-[#f2efe9] dark:bg-[#242328]"
                  : "hover:bg-[#f6f3ee] dark:hover:bg-[#202024]"
              }`}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Search className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                <span className="truncate font-editorial text-[17px] font-medium text-ink">
                  {opt.word}
                </span>
              </span>
              <span className="shrink-0 text-[10px] font-medium tracking-wide text-ink-muted uppercase">
                Suggestion
              </span>
            </button>
          );
        }

        if (opt.kind === "spelling") {
          return (
            <button
              key={opt.id}
              type="button"
              role="option"
              aria-selected={active}
              onPointerDown={preventBlur}
              onMouseDown={preventBlur}
              onMouseEnter={() => onHoverIndex(idx)}
              onClick={() => onSelectOption(opt)}
              className={`flex min-h-[48px] w-full items-center justify-between gap-3 border-b border-hairline px-4 py-2 text-left transition last:border-b-0 ${
                active
                  ? "bg-[#eef2ff] dark:bg-[#1e1f3a]"
                  : "hover:bg-[#f5f6ff] dark:hover:bg-[#1c1d2e]"
              }`}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <SpellCheck className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                <span className="truncate font-editorial text-[17px] font-medium text-ink">
                  {opt.word}
                </span>
              </span>
              <span className="shrink-0 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-indigo-700 dark:border-indigo-800/60 dark:bg-indigo-950/40 dark:text-indigo-300">
                Did you mean?
              </span>
            </button>
          );
        }

        return (
          <button
            key={opt.id}
            type="button"
            role="option"
            aria-selected={active}
            onPointerDown={preventBlur}
            onMouseDown={preventBlur}
            onMouseEnter={() => onHoverIndex(idx)}
            onClick={() => onSelectOption(opt)}
            className={`flex min-h-[50px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition ${
              active
                ? "bg-[#eef2ff] dark:bg-[#1e1f3a]"
                : "hover:bg-[#f6f3ee] dark:hover:bg-[#202024]"
            }`}
          >
            <span className="flex min-w-0 items-center gap-2.5 text-sm font-medium text-ink">
              <Sparkles className="h-4 w-4 shrink-0 text-amber-600" />
              <span className="truncate">
                Look up{" "}
                <span className="font-editorial italic">
                  &ldquo;{opt.word}&rdquo;
                </span>{" "}
                exactly as typed
              </span>
            </span>
            <span className="shrink-0 text-xs text-ink-muted">
              {language === "auto"
                ? "Auto"
                : LANGUAGE_META[language].shortLabel}
            </span>
          </button>
        );
      })}
    </div>
  );

  return createPortal(dropdownContent, document.body);
}
