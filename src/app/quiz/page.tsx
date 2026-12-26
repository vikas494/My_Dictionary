import { isAuthenticatedServer } from "@/lib/auth";
import { PasswordGate } from "@/components/PasswordGate";
import { QuizWorkspace } from "@/components/QuizWorkspace";

export const dynamic = "force-dynamic";

export default async function QuizPage() {
  // Fast local JWT cookie verification (0ms network cost).
  const authenticated = await isAuthenticatedServer();

  if (!authenticated) {
    return <PasswordGate />;
  }

  return <QuizWorkspace />;
}
