"use client";

import { Sparkles, SpellCheck } from "lucide-react";
import { LanguageBadge } from "@/components/LanguageBadge";
import {
  LANGUAGE_META,
  type LanguageFilter,
  type WordSuggestion,
} from "@/lib/types";

export interface DropdownOption {
  kind: "saved" | "spelling" | "ai";
  id: string;
  word: string;
  suggestion?: WordSuggestion;
}

export function buildDropdownOptions(params: {
  query: string;
  suggestions: WordSuggestion[];
  spellingSuggestions: string[];
  showAiAction: boolean;
}): DropdownOption[] {
  const options: DropdownOption[] = [];

  for (const s of params.suggestions) {
    options.push({
      kind: "saved",
      id: `saved-${s.id}`,
      word: s.word,
      suggestion: s,
    });
  }

  for (const w of params.spellingSuggestions) {
    options.push({
      kind: "spelling",
      id: `spell-${w}`,
      word: w,
    });
  }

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
  options,
  activeIndex,
  loading,
  spellingLoading,
  language,
  onHoverIndex,
  onSelectOption,
}: {
  id: string;
  options: DropdownOption[];
  activeIndex: number;
  loading: boolean;
  spellingLoading: boolean;
  language: LanguageFilter;
  onHoverIndex: (index: number) => void;
  onSelectOption: (option: DropdownOption) => void;
}) {
  return (
    <div
      id={id}
      role="listbox"
      aria-label="Word suggestions"
      className="surface-card absolute right-0 left-0 z-30 mt-2 max-h-[340px] overflow-y-auto rounded-2xl shadow-xl backdrop-blur-xl"
    >
      {loading && options.length === 0 ? (
        <div className="px-4 py-3 text-xs text-ink-muted">
          Checking saved words...
        </div>
      ) : null}

      {options.map((opt, idx) => {
        const active = idx === activeIndex;

        if (opt.kind === "saved" && opt.suggestion) {
          const item = opt.suggestion;
          return (
            <button
              key={opt.id}
              type="button"
              role="option"
              aria-selected={active}
              onMouseEnter={() => onHoverIndex(idx)}
              onClick={() => onSelectOption(opt)}
              className={`flex min-h-[54px] w-full items-center justify-between gap-3 border-b border-hairline px-4 py-2.5 text-left transition last:border-b-0 ${
                active
                  ? "bg-[var(--bg-subtle)]"
                  : "hover:bg-[var(--bg-subtle)]/70"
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

        if (opt.kind === "spelling") {
          return (
            <button
              key={opt.id}
              type="button"
              role="option"
              aria-selected={active}
              onMouseEnter={() => onHoverIndex(idx)}
              onClick={() => onSelectOption(opt)}
              className={`flex min-h-[48px] w-full items-center justify-between gap-3 border-b border-hairline px-4 py-2.5 text-left transition last:border-b-0 ${
                active
                  ? "bg-[var(--accent-soft)]"
                  : "hover:bg-[var(--bg-subtle)]/70"
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <SpellCheck className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                <span className="font-editorial text-lg font-medium text-ink truncate">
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
            onMouseEnter={() => onHoverIndex(idx)}
            onClick={() => onSelectOption(opt)}
            className={`flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition ${
              active
                ? "bg-[var(--accent-soft)]"
                : "hover:bg-[var(--bg-subtle)]/70"
            }`}
          >
            <span className="flex items-center gap-2.5 text-sm font-medium text-ink min-w-0">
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
                ? "Auto-detect"
                : LANGUAGE_META[language].shortLabel}
            </span>
          </button>
        );
      })}

      {spellingLoading ? (
        <div className="border-t border-hairline px-4 py-2 text-[11px] text-ink-muted">
          Checking spelling suggestions...
        </div>
      ) : null}
    </div>
  );
}
