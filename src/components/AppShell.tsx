"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookA,
  Brain,
  ChevronRight,
  Download,
  Feather,
  Home,
  LogOut,
  Menu,
  Moon,
  ScrollText,
  Sun,
  X,
} from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import { useLexiconCache } from "@/components/LexiconCacheProvider";
import { clearTabToken, downloadAuthenticatedFile } from "@/lib/client-auth";
import type { Language } from "@/lib/types";

export interface LanguageCounts {
  english: number;
  hindi_urdu: number;
  sanskrit: number;
  total: number;
}

const NAV_DICTIONARIES: {
  id: Language;
  label: string;
  subtitle: string;
  href: string;
  icon: typeof BookA;
  iconBg: string;
  iconColor: string;
  activeBg: string;
  activeBorder: string;
  accentBar: string;
}[] = [
  {
    id: "english",
    label: "English",
    subtitle: "Definitions & idioms",
    href: "/dictionary/english",
    icon: BookA,
    iconBg: "var(--lang-en-bg)",
    iconColor: "var(--lang-en-text)",
    activeBg: "var(--lang-en-bg)",
    activeBorder: "var(--lang-en-border)",
    accentBar: "var(--lang-en-text)",
  },
  {
    id: "hindi_urdu",
    label: "Hindi / Urdu",
    subtitle: "Romanized & shayari",
    href: "/dictionary/hindi-urdu",
    icon: Feather,
    iconBg: "var(--lang-hu-bg)",
    iconColor: "var(--lang-hu-text)",
    activeBg: "var(--lang-hu-bg)",
    activeBorder: "var(--lang-hu-border)",
    accentBar: "var(--lang-hu-text)",
  },
  {
    id: "sanskrit",
    label: "Sanskrit",
    subtitle: "Classical & philosophy",
    href: "/dictionary/sanskrit",
    icon: ScrollText,
    iconBg: "var(--lang-sa-bg)",
    iconColor: "var(--lang-sa-text)",
    activeBg: "var(--lang-sa-bg)",
    activeBorder: "var(--lang-sa-border)",
    accentBar: "var(--lang-sa-text)",
  },
];

export function AppShell({
  counts,
  children,
}: {
  counts: LanguageCounts;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const { quizStats } = useLexiconCache();
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const dueCount = quizStats?.masteryBreakdown.dueToday ?? 0;
  const isQuizActive = pathname === "/quiz";

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && menuOpen) {
        setMenuOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [menuOpen]);

  async function handleLogout() {
    setLoggingOut(true);
    clearTabToken();
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
    } finally {
      window.location.assign("/");
    }
  }

  const isHomeActive = pathname === "/";

  return (
    <div className="min-h-dvh w-full max-w-full overflow-x-clip flex flex-col">
      {/* Sticky frosted-glass editorial header */}
      <header className="glass-header sticky top-0 z-30">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={menuOpen}
              className="btn-glass flex h-11 w-11 items-center justify-center rounded-xl text-ink"
            >
              <Menu className="h-5 w-5" strokeWidth={1.85} />
            </button>

            <Link
              href="/"
              prefetch={true}
              className="flex items-center gap-2 rounded-lg px-1.5 py-1 transition hover:opacity-85"
            >
              <span className="font-editorial text-2xl font-medium tracking-tight text-ink">
                Lexicon<span className="wordmark-dot">.</span>
              </span>
            </Link>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="jewel-badge hidden rounded-full border border-hairline bg-[var(--bg-elevated)]/80 px-3 py-1 text-xs font-medium text-ink-secondary sm:inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.75)]" />
              {counts.total} {counts.total === 1 ? "word" : "words"} saved
            </span>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
              }
              className="btn-glass group flex h-11 w-11 items-center justify-center rounded-xl text-ink-secondary hover:text-ink"
            >
              {theme === "dark" ? (
                <Sun className="h-[18px] w-[18px] transition-transform duration-300 group-hover:rotate-45" />
              ) : (
                <Moon className="h-[18px] w-[18px] transition-transform duration-300 group-hover:-rotate-12" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Backdrop */}
      <div
        aria-hidden="true"
        onClick={() => setMenuOpen(false)}
        className={`fixed inset-0 z-40 bg-black/45 backdrop-blur-[3px] transition-opacity duration-200 ${
          menuOpen
            ? "opacity-100 pointer-events-auto"
            : "opacity-0 pointer-events-none"
        }`}
      />

      {/* Refined Slide-Over Navigation Drawer */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Dictionary navigation"
        className={`fixed inset-y-0 left-0 z-50 flex w-[312px] max-w-[88vw] flex-col border-r border-hairline bg-[var(--bg)] shadow-2xl transition-transform duration-280 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          menuOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {/* Drawer Header */}
        <div className="flex h-[70px] items-center justify-between border-b border-hairline bg-[var(--bg-elevated)]/75 px-5 backdrop-blur-md">
          <div>
            <p className="font-editorial text-[22px] leading-tight font-medium tracking-tight text-ink">
              Lexicon<span className="wordmark-dot">.</span>
            </p>
            <p className="mt-0.5 text-[11px] font-medium tracking-wide text-ink-muted">
              Personal Trilingual Dictionary
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMenuOpen(false)}
            aria-label="Close navigation menu"
            className="btn-glass flex h-10 w-10 items-center justify-center rounded-xl text-ink-secondary hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation Sections */}
        <nav className="flex-1 overflow-y-auto px-3.5 py-5">
          {/* Primary Section: Home */}
          <div>
            <Link
              href="/"
              prefetch={true}
              onClick={() => setMenuOpen(false)}
              className={`group relative flex min-h-[56px] items-center justify-between overflow-hidden rounded-2xl border px-3.5 py-2.5 transition-all duration-200 active:scale-[0.985] ${
                isHomeActive
                  ? "border-[var(--accent)]/35 bg-[var(--accent-soft)] shadow-xs"
                  : "border-hairline bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] hover:shadow-xs"
              }`}
            >
              {isHomeActive ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-y-2.5 left-0 w-1 rounded-r-full bg-[var(--accent)]"
                />
              ) : null}

              <span className="flex items-center gap-3 min-w-0">
                <span
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-transform duration-200 group-hover:scale-105 ${
                    isHomeActive
                      ? "border-[var(--accent)]/30 bg-[var(--bg-elevated)] text-[var(--accent)] shadow-xs"
                      : "border-hairline bg-[var(--bg-subtle)] text-ink"
                  }`}
                >
                  <Home className="h-[18px] w-[18px]" strokeWidth={isHomeActive ? 2.2 : 1.85} />
                </span>
                <span className="min-w-0">
                  <span
                    className={`block text-sm leading-tight ${
                      isHomeActive
                        ? "font-semibold text-ink"
                        : "font-medium text-ink"
                    }`}
                  >
                    Home
                  </span>
                  <span className="mt-0.5 block text-[11px] text-ink-muted truncate">
                    Search &amp; recent words
                  </span>
                </span>
              </span>

              <span
                className={`inline-flex min-w-[28px] items-center justify-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                  isHomeActive
                    ? "border-[var(--accent)]/25 bg-[var(--bg-elevated)] text-[var(--accent)]"
                    : "border-hairline bg-[var(--bg)] text-ink-secondary"
                }`}
              >
                {counts.total}
              </span>
            </Link>

            {/* Adaptive Quiz Card */}
            <Link
              href="/quiz"
              prefetch={true}
              onClick={() => setMenuOpen(false)}
              className={`group relative mt-2.5 flex min-h-[56px] items-center justify-between overflow-hidden rounded-2xl border px-3.5 py-2.5 transition-all duration-200 active:scale-[0.985] ${
                isQuizActive
                  ? "border-violet-400/45 bg-violet-50/90 shadow-xs dark:border-violet-500/40 dark:bg-violet-950/35"
                  : "border-hairline bg-[var(--bg-elevated)] hover:border-violet-300/70 hover:-translate-y-[1px] hover:shadow-xs dark:hover:border-violet-700/60"
              }`}
            >
              {isQuizActive ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-y-2.5 left-0 w-1 rounded-r-full bg-violet-500"
                />
              ) : null}

              <span className="flex items-center gap-3 min-w-0">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-violet-200 bg-violet-50 text-violet-700 shadow-[inset_0_1px_0_rgba(255,255,255,0.5)] transition-transform duration-200 group-hover:scale-105 dark:border-violet-800/60 dark:bg-violet-950/50 dark:text-violet-300">
                  <Brain className="h-[18px] w-[18px]" strokeWidth={1.95} />
                </span>
                <span className="min-w-0">
                  <span
                    className={`block text-sm leading-tight ${
                      isQuizActive ? "font-semibold text-ink" : "font-medium text-ink"
                    }`}
                  >
                    Quiz
                  </span>
                  <span className="mt-0.5 block text-[11px] text-ink-muted truncate">
                    Voice &amp; written coach
                  </span>
                </span>
              </span>

              <span className="flex shrink-0 items-center gap-1">
                {dueCount > 0 ? (
                  <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/45 dark:text-emerald-300">
                    {dueCount} due
                  </span>
                ) : (quizStats?.totalQuizzes ?? 0) > 0 ? (
                  <span className="inline-flex min-w-[28px] items-center justify-center rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700 dark:border-violet-800/60 dark:bg-violet-950/45 dark:text-violet-300">
                    {quizStats?.totalQuizzes}
                  </span>
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-ink-muted opacity-0 -translate-x-1 transition-all duration-200 group-hover:translate-x-0 group-hover:opacity-70" />
                )}
              </span>
            </Link>
          </div>

          {/* Dictionaries Section */}
          <div className="mt-6 mb-2.5 px-1.5 flex items-center justify-between">
            <span className="text-[11px] font-semibold tracking-[0.12em] text-ink-muted uppercase">
              Dictionaries
            </span>
            <span className="text-[10px] font-medium text-ink-muted">
              Roman Script
            </span>
          </div>

          <div className="space-y-2.5">
            {NAV_DICTIONARIES.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.id}
                  href={item.href}
                  prefetch={true}
                  onClick={() => setMenuOpen(false)}
                  style={
                    active
                      ? {
                          backgroundColor: item.activeBg,
                          borderColor: item.activeBorder,
                        }
                      : undefined
                  }
                  className={`group relative flex min-h-[60px] items-center justify-between overflow-hidden rounded-2xl border px-3.5 py-2.5 transition-all duration-200 active:scale-[0.985] ${
                    active
                      ? "shadow-xs"
                      : "border-hairline bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] hover:-translate-y-[1px] hover:shadow-xs"
                  }`}
                >
                  {active ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-2.5 left-0 w-1 rounded-r-full"
                      style={{ backgroundColor: item.accentBar }}
                    />
                  ) : null}

                  <span className="flex items-center gap-3 min-w-0">
                    <span
                      style={{
                        backgroundColor: item.iconBg,
                        color: item.iconColor,
                        borderColor: item.activeBorder,
                      }}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border shadow-[inset_0_1px_0_rgba(255,255,255,0.45)] transition-transform duration-200 group-hover:scale-105"
                    >
                      <Icon className="h-[18px] w-[18px]" strokeWidth={1.9} />
                    </span>

                    <span className="min-w-0">
                      <span
                        className={`block text-sm leading-tight truncate ${
                          active
                            ? "font-semibold text-ink"
                            : "font-medium text-ink"
                        }`}
                      >
                        {item.label}
                      </span>
                      <span className="mt-0.5 block text-[11px] text-ink-muted truncate">
                        {item.subtitle}
                      </span>
                    </span>
                  </span>

                  <span className="flex shrink-0 items-center gap-1">
                    <span
                      style={
                        active
                          ? {
                              color: item.iconColor,
                              borderColor: item.activeBorder,
                            }
                          : undefined
                      }
                      className={`inline-flex min-w-[28px] items-center justify-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                        active
                          ? "bg-[var(--bg-elevated)]"
                          : "border-hairline bg-[var(--bg)] text-ink-secondary"
                      }`}
                    >
                      {counts[item.id]}
                    </span>
                    <ChevronRight
                      className={`h-3.5 w-3.5 text-ink-muted transition-transform duration-200 ${
                        active
                          ? "opacity-60"
                          : "opacity-0 -translate-x-1 group-hover:opacity-70 group-hover:translate-x-0"
                      }`}
                    />
                  </span>
                </Link>
              );
            })}
          </div>
        </nav>

        {/* Footer Utilities Section */}
        <div className="border-t border-hairline bg-[var(--bg-elevated)]/65 p-3.5 space-y-2 backdrop-blur-md">
          {/* Backup Exports */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                void downloadAuthenticatedFile(
                  "/api/export?language=all&format=csv",
                  "lexicon-all.csv"
                );
              }}
              className="btn-glass flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-ink-secondary hover:text-ink"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                void downloadAuthenticatedFile(
                  "/api/export?language=all&format=json",
                  "lexicon-all.json"
                );
              }}
              className="btn-glass flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-ink-secondary hover:text-ink"
            >
              <Download className="h-3.5 w-3.5" />
              JSON
            </button>
          </div>

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={toggleTheme}
            className="btn-glass flex min-h-[46px] w-full items-center justify-between rounded-xl px-3.5 text-sm font-medium text-ink"
          >
            <span className="flex items-center gap-2.5">
              {theme === "dark" ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-indigo-600" />
              )}
              <span>{theme === "dark" ? "Dark Mode" : "Light Mode"}</span>
            </span>
            <span
              aria-hidden="true"
              className={`relative inline-flex h-5 w-9 items-center rounded-full border border-hairline transition-colors ${
                theme === "dark" ? "bg-[var(--accent)]/85" : "bg-[var(--bg-subtle)]"
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
                  theme === "dark" ? "translate-x-4" : "translate-x-1"
                }`}
              />
            </span>
          </button>

          {/* Logout */}
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-red-200/70 bg-red-50/70 px-3.5 text-sm font-medium text-red-600 transition hover:bg-red-100/80 active:scale-[0.985] disabled:opacity-60 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400 dark:hover:bg-red-950/50"
          >
            <LogOut className="h-4 w-4" />
            <span>{loggingOut ? "Locking..." : "Lock & Log out"}</span>
          </button>
        </div>
      </aside>

      <main
        className={`mx-auto w-full min-w-0 flex-1 px-4 pt-6 pb-16 sm:px-6 sm:pt-8 ${
          isQuizActive ? "max-w-4xl" : "max-w-3xl"
        }`}
      >
        {children}
      </main>
    </div>
  );
}
