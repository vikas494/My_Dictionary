import { LANGUAGE_META, type Language } from "@/lib/types";

const BADGE_STYLES: Record<Language, React.CSSProperties> = {
  english: {
    backgroundColor: "var(--lang-en-bg)",
    color: "var(--lang-en-text)",
    borderColor: "var(--lang-en-border)",
  },
  hindi_urdu: {
    backgroundColor: "var(--lang-hu-bg)",
    color: "var(--lang-hu-text)",
    borderColor: "var(--lang-hu-border)",
  },
  sanskrit: {
    backgroundColor: "var(--lang-sa-bg)",
    color: "var(--lang-sa-text)",
    borderColor: "var(--lang-sa-border)",
  },
};

export function LanguageBadge({
  language,
  compact = false,
}: {
  language: Language;
  compact?: boolean;
}) {
  const meta = LANGUAGE_META[language];

  return (
    <span
      style={BADGE_STYLES[language]}
      className={`jewel-badge inline-flex items-center gap-1.5 rounded-full border font-medium tracking-wide whitespace-nowrap ${
        compact ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs"
      }`}
    >
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-85"
      />
      {compact ? meta.shortLabel : meta.label}
    </span>
  );
}

export function LanguageDot({ language }: { language: Language }) {
  const colorVar =
    language === "english"
      ? "var(--lang-en-text)"
      : language === "hindi_urdu"
        ? "var(--lang-hu-text)"
        : "var(--lang-sa-text)";
  return (
    <span
      aria-hidden="true"
      className="inline-block h-2 w-2 shrink-0 rounded-full shadow-[0_0_6px_currentColor]"
      style={{ backgroundColor: colorVar, color: colorVar }}
    />
  );
}
