import { notFound } from "next/navigation";
import { isAuthenticatedServer } from "@/lib/auth";
import { PasswordGate } from "@/components/PasswordGate";
import { DictionaryView } from "@/components/DictionaryView";
import { languageFromSlug } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function DictionaryPage({
  params,
}: {
  params: Promise<{ language: string }>;
}) {
  // Fast local JWT cookie verification (0ms network cost).
  const authenticated = await isAuthenticatedServer();

  if (!authenticated) {
    return <PasswordGate />;
  }

  const { language: slug } = await params;
  const language = languageFromSlug(slug);
  if (!language) {
    notFound();
  }

  return <DictionaryView language={language} />;
}
