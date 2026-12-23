import { NextResponse, type NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getWordRepository } from "@/lib/word-repository";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  try {
    const repo = getWordRepository();
    const counts = await repo.countByLanguage();
    return NextResponse.json(
      { counts },
      {
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (error) {
    console.error("Counts error:", error);
    return NextResponse.json(
      { error: "Unable to load word counts right now." },
      { status: 500 }
    );
  }
}
