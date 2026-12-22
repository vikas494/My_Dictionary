"use client";

import { useState } from "react";
import { ArrowRight, Eye, EyeOff, Lock, Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";

export function PasswordGate() {
  const { theme, toggleTheme } = useTheme();
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!password.trim() || submitting) return;

    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        authenticated?: boolean;
        error?: string;
      };

      if (!response.ok) {
        setError(data.error ?? "Unable to unlock. Please try again.");
        setSubmitting(false);
        return;
      }

      // Full reload ensures Server Components re-evaluate the authenticated HttpOnly cookie cleanly.
      window.location.assign("/");
    } catch {
      setError("Network error. Please check your connection and try again.");
      setSubmitting(false);
    }
  }

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center px-5 py-12">
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
        className="absolute top-4 right-4 flex h-11 w-11 items-center justify-center rounded-full border border-hairline text-ink-secondary transition hover:bg-[var(--bg-subtle)] hover:text-ink"
      >
        {theme === "dark" ? (
          <Sun className="h-[18px] w-[18px]" />
        ) : (
          <Moon className="h-[18px] w-[18px]" />
        )}
      </button>

      <main className="w-full max-w-sm animate-fade-up">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-hairline bg-[var(--bg-elevated)] shadow-xs">
            <Lock className="h-5 w-5 text-ink" strokeWidth={1.75} />
          </div>
          <h1 className="font-editorial text-4xl font-medium tracking-tight text-ink">
            Lexicon<span className="text-amber-600">.</span>
          </h1>
          <p className="mt-2 text-sm text-ink-secondary">
            Private sanctuary for words
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="surface-card rounded-2xl p-6 shadow-sm"
        >
          <label
            htmlFor="master-password"
            className="block text-xs font-medium tracking-wide text-ink-secondary uppercase"
          >
            Master Password
          </label>

          <div className="relative mt-2">
            <input
              id="master-password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              autoFocus
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password to unlock"
              className="h-12 w-full rounded-xl border border-hairline bg-[var(--bg)] pr-12 pl-4 text-sm text-ink placeholder:text-ink-muted focus:border-[var(--accent)] focus:ring-3 focus:ring-[var(--ring)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute top-1/2 right-1 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-ink-muted transition hover:text-ink"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>

          {error ? (
            <p
              role="alert"
              className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
            >
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={submitting || !password.trim()}
            className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--ink)] px-4 text-sm font-medium text-[var(--bg)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span>{submitting ? "Unlocking..." : "Unlock Lexicon"}</span>
            {!submitting ? <ArrowRight className="h-4 w-4" /> : null}
          </button>
        </form>

        <p className="mt-5 text-center text-xs text-ink-muted">
          Protected with scrypt hashing &amp; signed HttpOnly sessions.
        </p>
      </main>
    </div>
  );
}
