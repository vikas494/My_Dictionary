import { isAuthenticatedServer } from "@/lib/auth";
import { PasswordGate } from "@/components/PasswordGate";
import { HomeWorkspace } from "@/components/HomeWorkspace";
import { getWordRepository } from "@/lib/word-repository";
import type { WordEntry } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const authenticated = await isAuthenticatedServer();

  // Strictly block any dictionary data or shell before authentication.
  if (!authenticated) {
    return <PasswordGate />;
  }

  let recentWords: WordEntry[] = [];
  let counts = { english: 0, hindi_urdu: 0, sanskrit: 0, total: 0 };
  let dbWarning: string | null = null;

  try {
    const repo = getWordRepository();
    [recentWords, counts] = await Promise.all([
      repo.listWords({ language: "all", sort: "recent", limit: 12 }),
      repo.countByLanguage(),
    ]);
  } catch (error) {
    dbWarning =
      error instanceof Error && error.message.includes("DATABASE_URL")
        ? "Database is not connected yet. Add DATABASE_URL to your environment to store and retrieve words."
        : "Unable to connect to the database right now. Verify your DATABASE_URL and run `npm run db:push`.";
  }

  return (
    <HomeWorkspace
      initialRecentWords={recentWords}
      initialCounts={counts}
      dbWarning={dbWarning}
    />
  );
}
