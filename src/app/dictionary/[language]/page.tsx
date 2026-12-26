import { notFound } from "next/navigation";
import { AuthGate } from "@/components/AuthGate";
import { DictionaryView } from "@/components/DictionaryView";
import { languageFromSlug } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function DictionaryPage({
  params,
}: {
  params: Promise<{ language: string }>;
}) {
  const { language: slug } = await params;
  const language = languageFromSlug(slug);
  if (!language) {
    notFound();
  }

  return (
    <AuthGate>
      <DictionaryView language={language} />
    </AuthGate>
  );
}
