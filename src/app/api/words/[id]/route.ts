import { NextResponse, type NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { verifyCsrfOrigin } from "@/lib/csrf";
import { uuidParamSchema } from "@/lib/validation";
import { getWordRepository } from "@/lib/word-repository";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  const { id } = await context.params;
  const parsed = uuidParamSchema.safeParse(id);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid word identifier." },
      { status: 400 }
    );
  }

  try {
    const repo = getWordRepository();
    const word = await repo.getById(parsed.data);
    if (!word) {
      return NextResponse.json({ error: "Word not found." }, { status: 404 });
    }
    return NextResponse.json(
      { word },
      {
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (error) {
    console.error("Get word error:", error);
    return NextResponse.json(
      { error: "Unable to fetch word details." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  const { id } = await context.params;
  const parsed = uuidParamSchema.safeParse(id);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid word identifier." },
      { status: 400 }
    );
  }

  try {
    const repo = getWordRepository();
    const deleted = await repo.deleteById(parsed.data);
    if (!deleted) {
      return NextResponse.json({ error: "Word not found." }, { status: 404 });
    }
    return NextResponse.json({ deleted: true, id: parsed.data });
  } catch (error) {
    console.error("Delete word error:", error);
    return NextResponse.json(
      { error: "Unable to delete word." },
      { status: 500 }
    );
  }
}
