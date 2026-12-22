import { notFound } from "next/navigation";
import { isAuthenticatedServer } from "@/lib/auth";
import { PasswordGate } from "@/components/PasswordGate";
import { DictionaryView } from "@/components/DictionaryView";
import { languageFromSlug, type WordEntry } from "@/lib/types";
import { getWordRepository } from "@/lib/word-repository";

export const dynamic = "force-dynamic";

export default async function DictionaryPage({
  params,
}: {
  params: Promise<{ language: string }>;
}) {
  const authenticated = await isAuthenticatedServer();

  if (!authenticated) {
    return <PasswordGate />;
  }

  const { language: slug } = await params;
  const language = languageFromSlug(slug);
  if (!language) {
    notFound();
  }

  let words: WordEntry[] = [];
  let counts = { english: 0, hindi_urdu: 0, sanskrit: 0, total: 0 };
  let dbWarning: string | null = null;

  try {
    const repo = getWordRepository();
    [words, counts] = await Promise.all([
      repo.listWords({ language, sort: "az", limit: 500 }),
      repo.countByLanguage(),
    ]);
  } catch (error) {
    dbWarning =
      error instanceof Error && error.message.includes("DATABASE_URL")
        ? "Database is not connected yet. Add DATABASE_URL to your environment to store and retrieve words."
        : "Unable to connect to the database right now. Verify your DATABASE_URL and run `npm run db:push`.";
  }

  return (
    <DictionaryView
      language={language}
      initialWords={words}
      initialCounts={counts}
      dbWarning={dbWarning}
    />
  );
}
