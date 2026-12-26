import { NextResponse, type NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { verifyCsrfOrigin } from "@/lib/csrf";
import { pruneAllSessionDetails } from "@/lib/quiz-repository";

export const runtime = "nodejs";

export async function DELETE(request: NextRequest) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  try {
    const prunedCount = await pruneAllSessionDetails();
    return NextResponse.json({ prunedCount });
  } catch (error) {
    console.error("Quiz prune-all DELETE error:", error);
    return NextResponse.json(
      { error: "Unable to clear quiz history details right now." },
      { status: 500 }
    );
  }
}
