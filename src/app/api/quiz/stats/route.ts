import { NextResponse, type NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getQuizStats } from "@/lib/quiz-repository";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  try {
    const stats = await getQuizStats();
    return NextResponse.json(stats, {
      headers: {
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("Quiz stats error:", error);
    return NextResponse.json(
      { error: "Unable to load quiz stats right now." },
      { status: 500 }
    );
  }
}
