import { NextResponse, type NextRequest } from "next/server";
import { isAuthenticatedRequest } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const authenticated = await isAuthenticatedRequest(request);
  return NextResponse.json(
    { authenticated },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
