"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  Home,
  LogOut,
  Menu,
  Moon,
  Sun,
  X,
} from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import { LanguageDot } from "@/components/LanguageBadge";
import type { Language } from "@/lib/types";

export interface LanguageCounts {
  english: number;
  hindi_urdu: number;
  sanskrit: number;
  total: number;
}

const NAV_DICTIONARIES: {
  id: Language;
  number: string;
  label: string;
  href: string;
}[] = [
  { id: "english", number: "1.", label: "English Dictionary", href: "/dictionary/english" },
  {
    id: "hindi_urdu",
    number: "2.",
    label: "Hindi/Urdu Dictionary",
    href: "/dictionary/hindi-urdu",
  },
  { id: "sanskrit", number: "3.", label: "Sanskrit Dictionary", href: "/dictionary/sanskrit" },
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
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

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
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      window.location.assign("/");
    }
  }

  return (
    <div className="min-h-dvh flex flex-col">
      {/* Minimal sticky frosted-glass editorial header */}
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
        className={`fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px] transition-opacity duration-200 ${
          menuOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        }`}
      />

      {/* Slide-over top-left menu drawer (mobile & desktop) */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Dictionary navigation"
        className={`fixed inset-y-0 left-0 z-50 flex w-[290px] max-w-[85vw] flex-col border-r border-hairline bg-[var(--bg-elevated)] shadow-xl transition-transform duration-250 ease-out ${
          menuOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-hairline px-5">
          <div>
            <p className="font-editorial text-xl font-medium text-ink">
              Lexicon<span className="wordmark-dot">.</span>
            </p>
            <p className="text-[11px] text-ink-muted">
              English · Hindi/Urdu · Sanskrit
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

        <nav className="flex-1 overflow-y-auto px-3 py-4">
          <div className="space-y-1">
            <Link
              href="/"
              className={`flex min-h-[46px] items-center justify-between rounded-xl px-3.5 text-sm font-medium transition ${
                pathname === "/"
                  ? "bg-[var(--bg-subtle)] text-ink"
                  : "text-ink-secondary hover:bg-[var(--bg-subtle)]/70 hover:text-ink"
              }`}
            >
              <span className="flex items-center gap-3">
                <Home className="h-4 w-4" />
                Home
              </span>
              <span className="text-xs text-ink-muted">{counts.total}</span>
            </Link>
          </div>

          <div className="mt-6 mb-2 px-3.5 text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
            Dictionaries
          </div>

          <div className="space-y-1">
            {NAV_DICTIONARIES.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.id}
                  href={item.href}
                  className={`flex min-h-[48px] items-center justify-between rounded-xl px-3.5 text-sm font-medium transition ${
                    active
                      ? "bg-[var(--bg-subtle)] text-ink"
                      : "text-ink-secondary hover:bg-[var(--bg-subtle)]/70 hover:text-ink"
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <LanguageDot language={item.id} />
                    <span>
                      <span className="mr-1 text-ink-muted">{item.number}</span>
                      {item.label}
                    </span>
                  </span>
                  <span className="rounded-full bg-[var(--bg)] px-2 py-0.5 text-xs text-ink-muted border border-hairline">
                    {counts[item.id]}
                  </span>
                </Link>
              );
            })}
          </div>

          <div className="mt-6 rounded-xl border border-hairline bg-[var(--bg)] p-3.5">
            <div className="flex items-center gap-2 text-xs font-medium text-ink">
              <BookOpen className="h-3.5 w-3.5 text-amber-600" />
              <span>Roman Script Only</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
              Search and read English, Hindi/Urdu, and Sanskrit words purely in
              easy English script.
            </p>
          </div>
        </nav>

        <div className="border-t border-hairline p-3 space-y-1">
          <button
            type="button"
            onClick={toggleTheme}
            className="flex min-h-[46px] w-full items-center justify-between rounded-xl px-3.5 text-sm font-medium text-ink-secondary transition hover:bg-[var(--bg-subtle)] hover:text-ink"
          >
            <span className="flex items-center gap-3">
              {theme === "dark" ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
              {theme === "dark" ? "Light Mode" : "Dark Mode"}
            </span>
            <span className="text-xs text-ink-muted">
              {theme === "dark" ? "On" : "Off"}
            </span>
          </button>

          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="flex min-h-[46px] w-full items-center gap-3 rounded-xl px-3.5 text-sm font-medium text-red-600 transition hover:bg-red-50 disabled:opacity-60 dark:text-red-400 dark:hover:bg-red-950/30"
          >
            <LogOut className="h-4 w-4" />
            <span>{loggingOut ? "Locking..." : "Lock & Log out"}</span>
          </button>
        </div>
      </aside>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pt-6 pb-16 sm:px-6 sm:pt-8">
        {children}
      </main>
    </div>
  );
}
