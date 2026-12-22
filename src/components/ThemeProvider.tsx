"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

type Theme = "light" | "dark";

interface ThemeContextValue {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({
  initialTheme,
  children,
}: {
  initialTheme: Theme;
  children: React.ReactNode;
}) {
  const [theme, setThemeState] = useState<Theme>(initialTheme);

  const applyTheme = useCallback((next: Theme) => {
    setThemeState(next);
    const root = document.documentElement;
    if (next === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    try {
      document.cookie = `lexicon_theme=${next}; Path=/; Max-Age=31536000; SameSite=Strict`;
      localStorage.setItem("lexicon_theme", next);
    } catch {
      // Ignore storage access errors in restricted privacy contexts
    }
  }, []);

  useEffect(() => {
    // Sync if localStorage has a preference that differs from the initial cookie.
    try {
      const stored = localStorage.getItem("lexicon_theme");
      if (stored === "dark" || stored === "light") {
        if (stored !== initialTheme) {
          applyTheme(stored);
        }
      }
    } catch {
      // Ignore
    }
  }, [applyTheme, initialTheme]);

  const toggleTheme = useCallback(() => {
    applyTheme(theme === "dark" ? "light" : "dark");
  }, [applyTheme, theme]);

  return (
    <ThemeContext.Provider
      value={{ theme, toggleTheme, setTheme: applyTheme }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme must be used inside ThemeProvider.");
  }
  return ctx;
}
