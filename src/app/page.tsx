import { AuthGate } from "@/components/AuthGate";
import { HomeWorkspace } from "@/components/HomeWorkspace";

export const dynamic = "force-dynamic";

export default function HomePage() {
  return (
    <AuthGate>
      <HomeWorkspace />
    </AuthGate>
  );
}
