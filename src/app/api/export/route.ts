import { NextResponse, type NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { wordsToCsv } from "@/lib/export-utils";
import { exportQuerySchema } from "@/lib/validation";
import { getWordRepository } from "@/lib/word-repository";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  const sp = request.nextUrl.searchParams;
  const parsed = exportQuerySchema.safeParse({
    language: sp.get("language") ?? "all",
    format: sp.get("format") ?? "csv",
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid export parameters." },
      { status: 400 }
    );
  }

  try {
    const repo = getWordRepository();
    const entries = await repo.listWords({
      language: parsed.data.language,
      sort: "az",
      limit: 5000,
    });

    const dateStamp = new Date().toISOString().slice(0, 10);
    const filenameBase = `lexicon-${parsed.data.language}-${dateStamp}`;

    if (parsed.data.format === "json") {
      return new NextResponse(JSON.stringify(entries, null, 2), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filenameBase}.json"`,
          "Cache-Control": "private, no-store",
        },
      });
    }

    const csv = wordsToCsv(entries);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filenameBase}.csv"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("Export error:", error);
    return NextResponse.json(
      { error: "Unable to export dictionary right now." },
      { status: 500 }
    );
  }
}
