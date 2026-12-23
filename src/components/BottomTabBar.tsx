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
      <div className="pointer-events-auto w-full border-t border-hairline bg-[var(--bg-elevated)]/82 backdrop-blur-md shadow-[0_-6px_28px_rgba(28,25,23,0.08)] dark:bg-[#18181b]/82 dark:shadow-[0_-6px_30px_rgba(0,0,0,0.5)] sm:mb-3.5 sm:w-auto sm:min-w-[310px] sm:rounded-2xl sm:border sm:shadow-xl">
        <div className="relative grid grid-cols-2 p-1.5">
          {/* Smooth sliding frosted active indicator pill */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1.5 bottom-1.5 left-1.5 w-[calc(50%-6px)] rounded-xl border border-[var(--accent)]/28 bg-[var(--accent-soft)] shadow-[inset_0_1px_0_rgba(255,255,255,0.5)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
            style={{
              transform:
                activeTab === "word" ? "translateX(0%)" : "translateX(100%)",
            }}
          />

          <button
            type="button"
            onClick={() => onSelectTab("word")}
            aria-current={activeTab === "word" ? "page" : undefined}
            className={`relative z-10 flex min-h-[50px] flex-col items-center justify-center gap-0.5 rounded-xl px-5 transition-all duration-200 active:scale-[0.96] sm:min-h-[46px] sm:flex-row sm:gap-2 ${
              activeTab === "word"
                ? "font-semibold text-[var(--accent)]"
                : "text-ink-secondary hover:text-ink"
            }`}
          >
            <Search
              className="h-[18px] w-[18px]"
              strokeWidth={activeTab === "word" ? 2.3 : 1.8}
            />
            <span className="text-[11px] tracking-wide sm:text-xs">Word</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab("context")}
            aria-current={activeTab === "context" ? "page" : undefined}
            className={`relative z-10 flex min-h-[50px] flex-col items-center justify-center gap-0.5 rounded-xl px-5 transition-all duration-200 active:scale-[0.96] sm:min-h-[46px] sm:flex-row sm:gap-2 ${
              activeTab === "context"
                ? "font-semibold text-[var(--accent)]"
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
