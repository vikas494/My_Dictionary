import { NextResponse, type NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { suggestQuerySchema } from "@/lib/validation";
import { getWordRepository } from "@/lib/word-repository";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  const searchParams = request.nextUrl.searchParams;
  const parsed = suggestQuerySchema.safeParse({
    q: searchParams.get("q") ?? "",
    language: searchParams.get("language") ?? "auto",
    limit: searchParams.get("limit") ?? 8,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid suggestion query." },
      { status: 400 }
    );
  }

  if (!parsed.data.q) {
    return NextResponse.json({ suggestions: [] });
  }

  try {
    const repo = getWordRepository();
    const suggestions = await repo.suggest(
      parsed.data.q,
      parsed.data.language,
      parsed.data.limit
    );
    return NextResponse.json(
      { suggestions },
      {
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (error) {
    console.error("Suggest error:", error);
    return NextResponse.json(
      { error: "Unable to query saved suggestions right now." },
      { status: 500 }
    );
  }
}
