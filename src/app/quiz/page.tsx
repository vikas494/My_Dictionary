import { AuthGate } from "@/components/AuthGate";
import { QuizWorkspace } from "@/components/QuizWorkspace";

export const dynamic = "force-dynamic";

export default function QuizPage() {
  return (
    <AuthGate>
      <QuizWorkspace />
    </AuthGate>
  );
}
