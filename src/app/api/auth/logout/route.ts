import { NextResponse, type NextRequest } from "next/server";
import { AUTH_SESSION_COOKIE, shouldUseSecureCookie } from "@/lib/auth";
import { verifyCsrfOrigin } from "@/lib/csrf";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const response = NextResponse.json({ authenticated: false });
  response.cookies.set({
    name: AUTH_SESSION_COOKIE,
    value: "",
    httpOnly: true,
    secure: shouldUseSecureCookie(request),
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  return response;
}
