"use client";

import { useEffect, useState } from "react";
import { Trash2, X } from "lucide-react";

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
  const [confirming, setConfirming] = useState(false);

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

  const allSelected = totalCount > 0 && selectedCount === totalCount;

  return (
    <div
      role="region"
      aria-label="Bulk selection actions"
      className={`fixed inset-x-0 ${bottomOffsetClass} z-40 flex justify-center px-4 pointer-events-none animate-fade-up`}
    >
      <div className="pointer-events-auto flex w-full max-w-md items-center justify-between gap-2 rounded-2xl border border-hairline bg-[var(--bg-elevated)]/92 px-3 py-2.5 shadow-2xl backdrop-blur-xl">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onCancel}
            disabled={deleting}
            aria-label="Cancel selection"
            className="btn-glass flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-ink-secondary hover:text-ink disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
          <span className="truncate text-sm font-semibold text-ink">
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
    </div>
  );
}
