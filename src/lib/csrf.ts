import { NextResponse } from "next/server";

function normalizeHost(raw: string | null): string | null {
  if (!raw) return null;
  const first = raw.split(",")[0]?.trim().toLowerCase();
  return first || null;
}

/**
 * Defense-in-depth CSRF verification for state-changing endpoints (POST/DELETE/PUT/PATCH).
 * Pairs with SameSite=Strict session cookies.
 */
export function verifyCsrfOrigin(request: Request): NextResponse | null {
  const secFetchSite = request.headers.get("sec-fetch-site")?.toLowerCase();
  if (secFetchSite === "cross-site") {
    return NextResponse.json(
      { error: "Cross-site request blocked." },
      { status: 403 }
    );
  }

  const expectedHost =
    normalizeHost(request.headers.get("x-forwarded-host")) ??
    normalizeHost(request.headers.get("host"));

  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (!expectedHost || originHost !== expectedHost) {
        return NextResponse.json(
          { error: "Invalid request origin." },
          { status: 403 }
        );
      }
      return null;
    } catch {
      return NextResponse.json(
        { error: "Malformed request origin." },
        { status: 403 }
      );
    }
  }

  const referer = request.headers.get("referer");
  if (referer) {
    try {
      const refererHost = new URL(referer).host.toLowerCase();
      if (!expectedHost || refererHost !== expectedHost) {
        return NextResponse.json(
          { error: "Invalid request referer." },
          { status: 403 }
        );
      }
    } catch {
      return NextResponse.json(
        { error: "Malformed request referer." },
        { status: 403 }
      );
    }
  }

  return null;
}
