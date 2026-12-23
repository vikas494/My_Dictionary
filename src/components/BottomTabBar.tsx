"use client";

import { MessageSquareQuote, Search } from "lucide-react";

export type HomeTab = "word" | "context";

export function BottomTabBar({
  activeTab,
  onSelectTab,
}: {
  activeTab: HomeTab;
  onSelectTab: (tab: HomeTab) => void;
}) {
  return (
    <nav
      aria-label="Search mode navigation"
      className="fixed inset-x-0 bottom-0 z-30 flex justify-center pointer-events-none pb-[env(safe-area-inset-bottom)]"
    >
      <div className="pointer-events-auto w-full border-t border-hairline bg-[var(--bg-elevated)]/88 backdrop-blur-xl shadow-[0_-4px_24px_rgba(28,25,23,0.06)] dark:shadow-[0_-4px_28px_rgba(0,0,0,0.45)] sm:mb-3 sm:w-auto sm:min-w-[296px] sm:rounded-2xl sm:border sm:shadow-xl">
        <div className="relative grid grid-cols-2 p-1.5">
          {/* Smooth sliding active pill indicator */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1.5 bottom-1.5 left-1.5 w-[calc(50%-6px)] rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/25 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{
              transform:
                activeTab === "word" ? "translateX(0%)" : "translateX(100%)",
            }}
          />

          <button
            type="button"
            onClick={() => onSelectTab("word")}
            aria-current={activeTab === "word" ? "page" : undefined}
            className={`relative z-10 flex min-h-[50px] flex-col items-center justify-center gap-0.5 rounded-xl px-5 transition-colors duration-200 sm:flex-row sm:gap-2 sm:min-h-[46px] ${
              activeTab === "word"
                ? "text-[var(--accent)] font-semibold"
                : "text-ink-secondary hover:text-ink"
            }`}
          >
            <Search className="h-[18px] w-[18px]" strokeWidth={activeTab === "word" ? 2.3 : 1.8} />
            <span className="text-[11px] tracking-wide sm:text-xs">Word</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab("context")}
            aria-current={activeTab === "context" ? "page" : undefined}
            className={`relative z-10 flex min-h-[50px] flex-col items-center justify-center gap-0.5 rounded-xl px-5 transition-colors duration-200 sm:flex-row sm:gap-2 sm:min-h-[46px] ${
              activeTab === "context"
                ? "text-[var(--accent)] font-semibold"
                : "text-ink-secondary hover:text-ink"
            }`}
          >
            <MessageSquareQuote
              className="h-[18px] w-[18px]"
              strokeWidth={activeTab === "context" ? 2.3 : 1.8}
            />
            <span className="text-[11px] tracking-wide sm:text-xs">Context</span>
          </button>
        </div>
      </div>
    </nav>
  );
}
