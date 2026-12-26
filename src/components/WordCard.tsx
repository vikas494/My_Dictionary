"use client";

import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Check,
  Clock,
  GitMerge,
  MessageSquareQuote,
  Pencil,
  RefreshCw,
  Sparkles,
  SpellCheck,
  Trash2,
  Volume2,
  Zap,
} from "lucide-react";
import { EditWordModal } from "@/components/EditWordModal";
import { LanguageBadge } from "@/components/LanguageBadge";
import { authFetch } from "@/lib/client-auth";
import {
  LANGUAGE_META,
  type Language,
  type LookupSource,
  type WordEntry,
} from "@/lib/types";

function formatRelativeDate(iso: string): string {
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) return "";
  const diffSec = Math.floor((Date.now() - timestamp) / 1000);
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Date(timestamp).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function WordCard({
  entry,
  source,
  onSelectRelated,
  onRefresh,
  onWordUpdated,
  onWordMerged,
  onDelete,
  onBack,
  backLabel,
  refreshing = false,
}: {
  entry: WordEntry;
  source?: LookupSource;
  onSelectRelated: (word: string) => void;
  onRefresh?: (entry: WordEntry) => void;
  onWordUpdated?: (
    updated: WordEntry,
    source: LookupSource,
    previousLanguage: Language
  ) => void;
  onWordMerged?: (mergedWord: WordEntry, removedId: string) => void;
  onDelete?: (entry: WordEntry) => Promise<void>;
  onBack?: () => void;
  backLabel?: string;
  refreshing?: boolean;
}) {
  const [speaking, setSpeaking] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [copiedWord, setCopiedWord] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameConflictId, setRenameConflictId] = useState<string | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);

  useEffect(() => {
    setSpeechSupported(
      typeof window !== "undefined" && "speechSynthesis" in window
    );
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [entry.id]);

  useEffect(() => {
    setConfirmDelete(false);
    setRenameConflictId(null);
    setRenameError(null);
  }, [entry.id]);

  const suggestedCorrection =
    entry.suggested_correction &&
    entry.suggested_correction.trim().toLowerCase() !==
      entry.normalized_word.trim().toLowerCase()
      ? entry.suggested_correction.trim()
      : null;

  async function handleOneTapRename() {
    if (!suggestedCorrection || renaming) return;
    setRenaming(true);
    setRenameError(null);
    setRenameConflictId(null);

    try {
      const res = await authFetch(`/api/words/${encodeURIComponent(entry.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          word: suggestedCorrection,
          language: entry.language,
          contextSentence: entry.context_sentence,
          refetchAi: false,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        word?: WordEntry;
        source?: LookupSource;
        conflict?: boolean;
        existingWordId?: string;
        error?: string;
      };
      if (res.status === 409 && data.conflict && data.existingWordId) {
        setRenameConflictId(data.existingWordId);
        return;
      }
      if (!res.ok || !data.word) {
        setRenameError(data.error ?? "Unable to rename word right now.");
        return;
      }
      onWordUpdated?.(data.word, data.source ?? "cache", entry.language);
    } catch {
      setRenameError("Network error while renaming word.");
    } finally {
      setRenaming(false);
    }
  }

  async function handleOneTapMerge() {
    if (!renameConflictId || renaming) return;
    setRenaming(true);
    setRenameError(null);
    try {
      const res = await authFetch("/api/words/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceId: entry.id,
          targetId: renameConflictId,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        mergedWord?: WordEntry;
        removedId?: string;
        error?: string;
      };
      if (!res.ok || !data.mergedWord) {
        setRenameError(data.error ?? "Unable to merge entries.");
        return;
      }
      setRenameConflictId(null);
      onWordMerged?.(data.mergedWord, data.removedId ?? entry.id);
    } catch {
      setRenameError("Network error while merging entries.");
    } finally {
      setRenaming(false);
    }
  }

  function handleSpeak() {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      return;
    }

    window.speechSynthesis.cancel();

    if (speaking) {
      setSpeaking(false);
      return;
    }

    const utterance = new SpeechSynthesisUtterance(entry.word);
    const targetLang = LANGUAGE_META[entry.language].speechLang;
    utterance.lang = targetLang;
    utterance.rate = entry.language === "english" ? 0.94 : 0.85;

    const voices = window.speechSynthesis.getVoices();
    const matchedVoice =
      voices.find((v) => v.lang.toLowerCase() === targetLang.toLowerCase()) ??
      voices.find((v) =>
        v.lang.toLowerCase().startsWith(targetLang.split("-")[0] ?? "en")
      ) ??
      voices.find((v) => v.lang.toLowerCase().startsWith("en"));

    if (matchedVoice) {
      utterance.voice = matchedVoice;
    }

    utterance.onstart = () => setSpeaking(true);
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);

    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(entry.word);
      setCopiedWord(true);
      setTimeout(() => setCopiedWord(false), 1600);
    } catch {
      // Ignore clipboard permission errors
    }
  }

  async function handleDeleteConfirmed() {
    if (!onDelete || deleting) return;
    setDeleting(true);
    try {
      await onDelete(entry);
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  }

  const cornerGlow =
    entry.language === "english"
      ? "rgba(99,102,241,0.09)"
      : entry.language === "hindi_urdu"
        ? "rgba(234,88,12,0.09)"
        : "rgba(202,138,4,0.11)";

  return (
    <article
      style={{
        backgroundImage: `radial-gradient(360px circle at 100% 0%, ${cornerGlow}, transparent 65%)`,
      }}
      className="surface-card rounded-3xl p-5 shadow-md sm:p-8 animate-fade-up"
    >
      {onBack ? (
        <button
          type="button"
          onClick={onBack}
          className="mb-4 inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2 -ml-2 text-xs font-medium text-ink-secondary transition hover:bg-[var(--bg-subtle)] hover:text-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {backLabel ?? "Back"}
        </button>
      ) : null}

      {/* Top metadata row */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <LanguageBadge language={entry.language} />

          {source ? (
            <span
              className={`jewel-badge inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                source === "cache"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300"
                  : "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-300"
              }`}
            >
              {source === "cache" ? (
                <>
                  <Zap className="h-3 w-3" />
                  Cached · Instant
                </>
              ) : (
                <>
                  <Sparkles className="h-3 w-3" />
                  AI Lookup
                </>
              )}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          {onWordUpdated ? (
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              aria-label="Edit word"
              title="Edit word, language, or context"
              className="btn-glass inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3 text-xs font-medium text-ink-secondary hover:text-ink"
            >
              <Pencil className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Edit</span>
            </button>
          ) : null}

          {onRefresh ? (
            <button
              type="button"
              onClick={() => onRefresh(entry)}
              disabled={refreshing}
              title="Regenerate this entry with AI"
              className="btn-glass group inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-xs font-medium text-ink-secondary hover:text-ink disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 transition-transform duration-500 ${
                  refreshing ? "animate-spin" : "group-hover:rotate-180"
                }`}
              />
              <span className="hidden sm:inline">
                {refreshing ? "Refreshing..." : "Refresh with AI"}
              </span>
              <span className="sm:hidden">Refresh</span>
            </button>
          ) : null}

          {onDelete ? (
            confirmDelete ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleDeleteConfirmed}
                  disabled={deleting}
                  className="btn-danger-shine inline-flex min-h-[38px] items-center rounded-full px-3.5 text-xs font-semibold disabled:opacity-50"
                >
                  {deleting ? "Removing..." : "Confirm"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="btn-glass inline-flex min-h-[38px] items-center rounded-full px-3 text-xs font-medium text-ink-secondary hover:text-ink"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                aria-label="Delete saved word"
                title="Remove from dictionary"
                className="btn-glass flex h-[38px] w-[38px] items-center justify-center rounded-full text-ink-muted hover:!border-red-300 hover:!bg-red-50 hover:text-red-600 dark:hover:!border-red-900/60 dark:hover:!bg-red-950/35 dark:hover:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )
          ) : null}
        </div>
      </div>

      {/* Headword & Pronunciation */}
      <div className="mt-5">
        {/* Proactive 1-Tap "Did you mean...?" Rename Chip */}
        {suggestedCorrection && onWordUpdated ? (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-200/80 bg-indigo-50/75 px-3.5 py-2.5 text-xs dark:border-indigo-900/55 dark:bg-indigo-950/35">
            <span className="flex items-center gap-2 text-ink-secondary">
              <SpellCheck className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <span>
                Saved as{" "}
                <strong className="font-medium text-ink">
                  &ldquo;{entry.word}&rdquo;
                </strong>{" "}
                · Update to{" "}
                <strong className="font-semibold text-[var(--accent)]">
                  &ldquo;{suggestedCorrection}&rdquo;
                </strong>
                ?
              </span>
            </span>

            {renameConflictId ? (
              <button
                type="button"
                onClick={() => void handleOneTapMerge()}
                disabled={renaming}
                className="btn-premium inline-flex min-h-[32px] items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold"
              >
                <GitMerge className="h-3 w-3" />
                {renaming ? "Merging..." : "Merge & remove typo"}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleOneTapRename()}
                disabled={renaming}
                className="btn-premium inline-flex min-h-[32px] items-center gap-1 rounded-full px-3 text-[11px] font-semibold"
              >
                {renaming ? "Updating..." : "Rename"}
              </button>
            )}
          </div>
        ) : null}

        {renameError ? (
          <p className="mb-3 text-xs text-red-600 dark:text-red-400">
            {renameError}
          </p>
        ) : null}

        <div className="flex flex-wrap items-baseline gap-3">
          <button
            type="button"
            onClick={handleCopy}
            title="Click to copy word"
            className="text-left group"
          >
            <h2 className="font-editorial text-4xl leading-tight font-medium tracking-tight text-ink sm:text-5xl">
              {entry.word}
            </h2>
          </button>
          {copiedWord ? (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
              <Check className="h-3.5 w-3.5" />
              Copied
            </span>
          ) : null}
        </div>

        <div className="mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-2.5">
          <span className="text-base font-medium text-ink">
            {entry.pronunciation_phonetic}
          </span>

          {entry.pronunciation_syllables ? (
            <>
              <span aria-hidden="true" className="text-ink-muted">
                ·
              </span>
              <span className="text-sm text-ink-secondary">
                {entry.pronunciation_syllables.replace(/-/g, "·")}
              </span>
            </>
          ) : null}

          <span aria-hidden="true" className="text-ink-muted">
            ·
          </span>
          <span className="font-mono text-xs text-ink-muted">
            {entry.pronunciation_ipa}
          </span>

          {speechSupported ? (
            <button
              type="button"
              onClick={handleSpeak}
              aria-label={speaking ? "Stop pronunciation" : "Listen to pronunciation"}
              className={`ml-auto inline-flex min-h-[40px] items-center gap-2 rounded-full px-4 text-xs font-semibold transition sm:ml-1 ${
                speaking
                  ? "listen-glow border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "btn-glass text-ink"
              }`}
            >
              {speaking ? (
                <span className="flex items-end gap-[2px]" aria-hidden="true">
                  <span className="eq-bar" />
                  <span className="eq-bar" />
                  <span className="eq-bar" />
                </span>
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
              <span>{speaking ? "Speaking..." : "Listen"}</span>
            </button>
          ) : null}
        </div>
      </div>

      <hr className="my-6 border-hairline" />

      {/* Subtle "Searched in Context" Quote Callout — rendered ONLY when context_sentence is non-null */}
      {entry.context_sentence ? (
        <section
          aria-labelledby={`context-quote-${entry.id}`}
          className="mb-6 rounded-2xl border border-indigo-200/75 border-l-4 border-l-indigo-500 bg-indigo-50/65 px-4 py-3.5 dark:border-indigo-900/50 dark:border-l-indigo-400 dark:bg-indigo-950/30"
        >
          <h3
            id={`context-quote-${entry.id}`}
            className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-indigo-700 uppercase dark:text-indigo-300"
          >
            <MessageSquareQuote className="h-3.5 w-3.5" />
            Searched in Context
          </h3>
          <blockquote className="mt-1.5 font-editorial text-[17px] leading-relaxed italic text-ink">
            &ldquo;{entry.context_sentence}&rdquo;
          </blockquote>
        </section>
      ) : null}

      {/* Core Meaning */}
      <section aria-labelledby={`meaning-${entry.id}`}>
        <h3
          id={`meaning-${entry.id}`}
          className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase"
        >
          Core Meaning
        </h3>
        <p className="mt-2.5 text-[17px] leading-relaxed text-ink">
          {entry.core_meaning}
        </p>
      </section>

      {/* Parts of Speech & Grammatical Usage */}
      {entry.parts_of_speech.length > 0 ? (
        <section
          aria-labelledby={`pos-${entry.id}`}
          className="mt-7"
        >
          <h3
            id={`pos-${entry.id}`}
            className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase"
          >
            Parts of Speech &amp; Usage
          </h3>
          <div className="mt-3 grid gap-2.5">
            {entry.parts_of_speech.map((item, idx) => (
              <div
                key={`${item.pos}-${idx}`}
                className="flex flex-col gap-1 rounded-xl border border-hairline bg-[var(--bg)] px-4 py-3 sm:flex-row sm:items-baseline sm:gap-3"
              >
                <span className="shrink-0 font-editorial text-sm font-medium italic text-ink sm:w-28">
                  {item.pos}
                </span>
                <span className="text-sm leading-relaxed text-ink-secondary">
                  {item.usage_note}
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Contextual Meanings */}
      {entry.contextual_meanings.length > 0 ? (
        <section
          aria-labelledby={`contexts-${entry.id}`}
          className="mt-7"
        >
          <h3
            id={`contexts-${entry.id}`}
            className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase"
          >
            Meanings in Different Contexts
          </h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {entry.contextual_meanings.map((ctx, idx) => (
              <div
                key={`${ctx.context}-${idx}`}
                className="rounded-xl border border-hairline bg-[var(--bg-subtle)]/55 p-4"
              >
                <p className="text-xs font-semibold text-ink">
                  {ctx.context}
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
                  {ctx.meaning}
                </p>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Synonyms & Antonyms */}
      {entry.synonyms.length > 0 || entry.antonyms.length > 0 ? (
        <section className="mt-7 grid gap-5 sm:grid-cols-2">
          {entry.synonyms.length > 0 ? (
            <div>
              <h3 className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                Synonyms
              </h3>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {entry.synonyms.map((word) => (
                  <button
                    key={word}
                    type="button"
                    onClick={() => onSelectRelated(word)}
                    className="chip-interactive inline-flex min-h-[38px] items-center rounded-full px-3.5 text-sm font-medium text-ink"
                  >
                    {word}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {entry.antonyms.length > 0 ? (
            <div>
              <h3 className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
                Antonyms
              </h3>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {entry.antonyms.map((word) => (
                  <button
                    key={word}
                    type="button"
                    onClick={() => onSelectRelated(word)}
                    className="chip-interactive inline-flex min-h-[38px] items-center rounded-full px-3.5 text-sm text-ink-secondary"
                  >
                    {word}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Example Sentences */}
      {entry.examples.length > 0 ? (
        <section
          aria-labelledby={`examples-${entry.id}`}
          className="mt-7"
        >
          <h3
            id={`examples-${entry.id}`}
            className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase"
          >
            Examples in Use
          </h3>
          <ol className="mt-3 space-y-3">
            {entry.examples.map((ex, idx) => (
              <li
                key={idx}
                className="rounded-xl border-l-2 border-amber-500/70 bg-[var(--bg)] px-4 py-3"
              >
                <p className="font-editorial text-[17px] leading-relaxed italic text-ink">
                  &ldquo;{ex.sentence}&rdquo;
                </p>
                {ex.translation ? (
                  <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
                    {ex.translation}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {/* Subtle footer */}
      <footer className="mt-7 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-4 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5" />
          Viewed {formatRelativeDate(entry.last_searched_at)}
        </span>
        <span>
          Searched {entry.search_count}{" "}
          {entry.search_count === 1 ? "time" : "times"}
        </span>
      </footer>

      {editOpen && onWordUpdated ? (
        <EditWordModal
          entry={entry}
          onClose={() => setEditOpen(false)}
          onSaved={(updated, updatedSource, prevLang) => {
            onWordUpdated(updated, updatedSource, prevLang);
          }}
          onMerged={(mergedWord, removedId) => {
            onWordMerged?.(mergedWord, removedId);
          }}
        />
      ) : null}
    </article>
  );
}
