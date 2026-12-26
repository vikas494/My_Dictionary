"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, GitMerge, Save, Sparkles, X } from "lucide-react";
import { authFetch } from "@/lib/client-auth";
import {
  LANGUAGES,
  LANGUAGE_META,
  type Language,
  type LookupSource,
  type WordEntry,
} from "@/lib/types";

interface ConflictState {
  existingWordId: string;
  existingWord: WordEntry;
  message: string;
}

export function EditWordModal({
  entry,
  onClose,
  onSaved,
  onMerged,
}: {
  entry: WordEntry;
  onClose: () => void;
  onSaved: (updated: WordEntry, source: LookupSource, previousLanguage: Language) => void;
  onMerged: (mergedWord: WordEntry, removedId: string) => void;
}) {
  const [mounted, setMounted] = useState(false);
  const [word, setWord] = useState(entry.word);
  const [language, setLanguage] = useState<Language>(entry.language);
  const [contextSentence, setContextSentence] = useState(
    entry.context_sentence ?? ""
  );
  const [savingMode, setSavingMode] = useState<"quick" | "ai" | "merge" | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<ConflictState | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !savingMode) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, savingMode]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  async function submitSave(refetchAi: boolean) {
    const cleanWord = word.trim().replace(/\s+/g, " ");
    const cleanContext = contextSentence.trim().replace(/\s+/g, " ");

    if (!cleanWord) {
      setError("Word cannot be empty.");
      return;
    }

    setSavingMode(refetchAi ? "ai" : "quick");
    setError(null);
    setConflict(null);

    try {
      const res = await authFetch(`/api/words/${encodeURIComponent(entry.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          word: cleanWord,
          language,
          contextSentence: cleanContext.length > 0 ? cleanContext : null,
          refetchAi,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        word?: WordEntry;
        source?: LookupSource;
        conflict?: boolean;
        existingWordId?: string;
        existingWord?: WordEntry;
        error?: string;
      };

      if (res.status === 409 && data.conflict && data.existingWordId && data.existingWord) {
        setConflict({
          existingWordId: data.existingWordId,
          existingWord: data.existingWord,
          message:
            data.error ??
            `"${data.existingWord.word}" is already saved in this dictionary.`,
        });
        return;
      }

      if (!res.ok || !data.word) {
        setError(data.error ?? "Unable to save changes right now.");
        return;
      }

      onSaved(data.word, data.source ?? (refetchAi ? "ai" : "cache"), entry.language);
      onClose();
    } catch {
      setError("Network error while saving changes. Please try again.");
    } finally {
      setSavingMode(null);
    }
  }

  async function handleMerge() {
    if (!conflict) return;
    setSavingMode("merge");
    setError(null);
    try {
      const res = await authFetch("/api/words/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceId: entry.id,
          targetId: conflict.existingWordId,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        mergedWord?: WordEntry;
        removedId?: string;
        error?: string;
      };
      if (!res.ok || !data.mergedWord) {
        setError(data.error ?? "Unable to merge entries right now.");
        return;
      }
      onMerged(data.mergedWord, data.removedId ?? entry.id);
      onClose();
    } catch {
      setError("Network error while merging words.");
    } finally {
      setSavingMode(null);
    }
  }

  if (!mounted) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-word-modal-title"
      className="fixed inset-0 z-[9998] flex items-end justify-center p-0 sm:items-center sm:p-4"
    >
      {/* Backdrop */}
      <div
        aria-hidden="true"
        onClick={() => {
          if (!savingMode) onClose();
        }}
        className="absolute inset-0 bg-black/50 backdrop-blur-[3px]"
      />

      {/* Sheet / Modal */}
      <div className="relative z-10 w-full max-w-lg rounded-t-3xl border border-hairline bg-[#ffffff] p-5 shadow-2xl dark:bg-[#18181b] sm:rounded-3xl sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] animate-fade-up">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2
              id="edit-word-modal-title"
              className="font-editorial text-2xl font-medium text-ink"
            >
              Edit Word
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Fix spelling, reassign dictionary, or adjust context.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(savingMode)}
            aria-label="Close edit dialog"
            className="btn-glass flex h-10 w-10 items-center justify-center rounded-xl text-ink-secondary hover:text-ink disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            void submitSave(false);
          }}
          className="mt-5 space-y-4"
        >
          {/* Word Input */}
          <div>
            <label
              htmlFor="edit-lexicon-word"
              className="mb-1.5 block text-[11px] font-semibold tracking-wider text-ink-muted uppercase"
            >
              Word
            </label>
            <input
              id="edit-lexicon-word"
              name="edit-lexicon-word"
              type="text"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              data-form-type="other"
              data-lpignore="true"
              data-1p-ignore="true"
              value={word}
              onChange={(e) => {
                setWord(e.target.value);
                setConflict(null);
                setError(null);
              }}
              className="h-12 w-full rounded-2xl border border-hairline bg-[var(--bg)] px-4 text-[16px] text-ink placeholder:text-ink-muted focus:border-[var(--accent)] focus:ring-3 focus:ring-[var(--ring)] focus:outline-none"
            />
          </div>

          {/* Language Pills */}
          <div>
            <span className="mb-1.5 block text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
              Dictionary / Language
            </span>
            <div className="grid grid-cols-3 gap-2">
              {LANGUAGES.map((lang) => {
                const active = language === lang;
                return (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => {
                      setLanguage(lang);
                      setConflict(null);
                      setError(null);
                    }}
                    className={`min-h-[42px] rounded-xl border px-3 text-xs font-semibold transition active:scale-[0.97] ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-hairline bg-[var(--bg)] text-ink-secondary hover:border-[var(--border-strong)] hover:text-ink"
                    }`}
                  >
                    {LANGUAGE_META[lang].shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Context Sentence (optional) */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label
                htmlFor="edit-lexicon-context"
                className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase"
              >
                Context Sentence{" "}
                <span className="font-normal normal-case">(optional)</span>
              </label>
              {contextSentence ? (
                <button
                  type="button"
                  onClick={() => {
                    setContextSentence("");
                    setConflict(null);
                  }}
                  className="text-[11px] font-medium text-ink-muted hover:text-ink"
                >
                  Clear
                </button>
              ) : null}
            </div>
            <textarea
              id="edit-lexicon-context"
              name="edit-lexicon-context"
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
                setConflict(null);
                setError(null);
              }}
              placeholder="Leave empty for a normal Word entry"
              className="w-full resize-none rounded-2xl border border-hairline bg-[var(--bg)] px-4 py-2.5 text-sm leading-relaxed text-ink placeholder:text-ink-muted focus:border-[var(--accent)] focus:ring-3 focus:ring-[var(--ring)] focus:outline-none"
            />
          </div>

          {/* Conflict / Merge Notice */}
          {conflict ? (
            <div
              role="alert"
              className="rounded-2xl border border-amber-300/80 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-200"
            >
              <p className="font-semibold">Already in your dictionary</p>
              <p className="mt-1 leading-relaxed">{conflict.message}</p>
              <button
                type="button"
                onClick={() => void handleMerge()}
                disabled={Boolean(savingMode)}
                className="btn-premium mt-3 inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold"
              >
                <GitMerge className="h-3.5 w-3.5" />
                <span>
                  {savingMode === "merge"
                    ? "Merging..."
                    : `Merge & remove "${entry.word}"`}
                </span>
              </button>
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          {/* Two Smart Save Options */}
          <div className="grid gap-2.5 pt-1 sm:grid-cols-2">
            <button
              type="submit"
              disabled={Boolean(savingMode) || !word.trim()}
              className="btn-glass inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl px-4 text-xs font-semibold text-ink disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>
                {savingMode === "quick" ? "Saving..." : "Save Changes (₹0)"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void submitSave(true)}
              disabled={Boolean(savingMode) || !word.trim()}
              className="btn-premium inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl px-4 text-xs font-semibold"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-300 dark:text-amber-600" />
              <span>
                {savingMode === "ai"
                  ? "Re-fetching AI..."
                  : "Save & Re-fetch AI"}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
