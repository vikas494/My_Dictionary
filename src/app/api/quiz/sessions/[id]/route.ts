import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { verifyCsrfOrigin } from "@/lib/csrf";
import { getSessionDetail, pruneSessionDetails } from "@/lib/quiz-repository";

export const runtime = "nodejs";

const idSchema = z.string().uuid();

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  const { id } = await context.params;
  if (!idSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid quiz session ID." }, { status: 400 });
  }

  try {
    const detail = await getSessionDetail(id);
    if (!detail) {
      return NextResponse.json({ error: "Quiz session not found." }, { status: 404 });
    }
    return NextResponse.json(detail, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("Quiz session GET error:", error);
    return NextResponse.json(
      { error: "Unable to load quiz details right now." },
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
  if (!idSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid quiz session ID." }, { status: 400 });
  }

  try {
    const ok = await pruneSessionDetails(id);
    if (!ok) {
      return NextResponse.json({ error: "Quiz session not found." }, { status: 404 });
    }
    return NextResponse.json({ pruned: true, id });
  } catch (error) {
    console.error("Quiz session DELETE error:", error);
    return NextResponse.json(
      { error: "Unable to delete quiz details right now." },
      { status: 500 }
    );
  }
}
