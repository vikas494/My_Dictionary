import type { WordEntry } from "@/lib/types";

/**
 * Neutralizes CSV formula injection (Excel / Google Sheets) when exporting user data.
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? "");
  const trimmedStart = str.replace(/^[\uFEFF]/, "");
  const neutralized = /^[=+\-@\t\r]/.test(trimmedStart) ? `'${str}` : str;
  const escaped = neutralized.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function wordsToCsv(entries: WordEntry[]): string {
  const headers = [
    "Word",
    "Language",
    "Context Sentence",
    "Phonetic Pronunciation",
    "Syllables",
    "IPA",
    "Core Meaning",
    "Parts of Speech",
    "Contextual Meanings",
    "Synonyms",
    "Antonyms",
    "Examples",
    "Search Count",
    "Created At",
    "Last Searched At",
  ];

  const rows = entries.map((entry) => {
    const pos = entry.parts_of_speech
      .map((p) => `${p.pos}: ${p.usage_note}`)
      .join(" | ");
    const contexts = entry.contextual_meanings
      .map((c) => `${c.context}: ${c.meaning}`)
      .join(" | ");
    const examples = entry.examples
      .map((e) => (e.translation ? `${e.sentence} — ${e.translation}` : e.sentence))
      .join(" | ");

    return [
      entry.word,
      entry.language,
      entry.context_sentence ?? "",
      entry.pronunciation_phonetic,
      entry.pronunciation_syllables,
      entry.pronunciation_ipa,
      entry.core_meaning,
      pos,
      contexts,
      entry.synonyms.join(", "),
      entry.antonyms.join(", "),
      examples,
      entry.search_count,
      entry.created_at,
      entry.last_searched_at,
    ]
      .map(escapeCsvCell)
      .join(",");
  });

  // Add UTF-8 BOM for clean import into Excel / Google Sheets.
  return `\uFEFF${[headers.map(escapeCsvCell).join(","), ...rows].join("\r\n")}`;
}
