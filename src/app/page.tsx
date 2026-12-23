import { isAuthenticatedServer } from "@/lib/auth";
import { PasswordGate } from "@/components/PasswordGate";
import { HomeWorkspace } from "@/components/HomeWorkspace";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  // Fast local JWT cookie verification (0ms network cost).
  // Strictly blocks any dictionary data or shell before authentication.
  const authenticated = await isAuthenticatedServer();

  if (!authenticated) {
    return <PasswordGate />;
  }

  return <HomeWorkspace />;
}
