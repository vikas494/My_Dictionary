"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Trash2, X } from "lucide-react";

/**
 * Portal-rendered floating bulk-selection bar.
 * Always mounted directly on document.body so ancestor transforms/overflows
 * (such as animate-fade-up or swipe containers) can NEVER push it to the bottom of a list.
 */
export function SelectionToolbar({
  selectedCount,
  totalCount,
  deleting,
  onSelectAllToggle,
  onDelete,
  onCancel,
  bottomOffsetClass = "bottom-5",
}: {
  selectedCount: number;
  totalCount: number;
  deleting: boolean;
  onSelectAllToggle: () => void;
  onDelete: () => Promise<void>;
  onCancel: () => void;
  bottomOffsetClass?: string;
}) {
  const [mounted, setMounted] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setConfirming(false);
  }, [selectedCount]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onCancel();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  if (!mounted || selectedCount <= 0) {
    return null;
  }

  const allSelected = totalCount > 0 && selectedCount === totalCount;

  return createPortal(
    <div
      role="region"
      aria-label="Bulk selection actions"
      className={`fixed inset-x-0 ${bottomOffsetClass} z-[80] flex justify-center px-4 pb-[env(safe-area-inset-bottom)] pointer-events-none`}
    >
      <div className="pointer-events-auto flex w-full max-w-md items-center justify-between gap-2 rounded-2xl border border-hairline bg-[var(--bg-elevated)]/92 px-3 py-2.5 shadow-[0_14px_40px_rgba(28,25,23,0.22)] backdrop-blur-xl dark:bg-[#18181b]/92 dark:shadow-[0_18px_48px_rgba(0,0,0,0.68)] animate-fade-up">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={deleting}
            aria-label="Cancel selection"
            className="btn-glass flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-ink-secondary hover:text-ink disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
          <span className="truncate rounded-full border border-[var(--accent)]/25 bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--accent)]">
            {selectedCount} selected
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!confirming ? (
            <>
              <button
                type="button"
                onClick={onSelectAllToggle}
                disabled={deleting || totalCount === 0}
                className="btn-glass min-h-[38px] rounded-xl px-3 text-xs font-medium text-ink-secondary hover:text-ink disabled:opacity-50"
              >
                {allSelected ? "Clear all" : "Select all"}
              </button>

              <button
                type="button"
                onClick={() => setConfirming(true)}
                disabled={deleting || selectedCount === 0}
                className="btn-danger-shine inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold disabled:opacity-45"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                disabled={deleting}
                className="btn-glass min-h-[38px] rounded-xl px-3 text-xs font-medium text-ink-secondary hover:text-ink disabled:opacity-50"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={() => void onDelete()}
                disabled={deleting}
                className="btn-danger-shine inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {deleting ? "Deleting..." : `Confirm (${selectedCount})`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
