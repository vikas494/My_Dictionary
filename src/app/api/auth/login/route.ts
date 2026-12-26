import { NextResponse, type NextRequest } from "next/server";
import {
  createSessionToken,
  generateTabNonce,
  getSessionCookieOptions,
  isAuthConfigured,
  verifyPassword,
} from "@/lib/auth";
import { verifyCsrfOrigin } from "@/lib/csrf";
import { getClientIp, loginRateLimiter } from "@/lib/rate-limit";
import { loginRequestSchema } from "@/lib/validation";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  if (!isAuthConfigured()) {
    return NextResponse.json(
      {
        error:
          "Server auth is not configured. Set APP_PASSWORD_HASH and AUTH_SECRET (min 32 chars).",
      },
      { status: 503 }
    );
  }

  const ip = getClientIp(request);
  const limitStatus = loginRateLimiter.check(ip);
  if (!limitStatus.allowed) {
    return NextResponse.json(
      {
        error: `Too many failed attempts. Try again in ${limitStatus.retryAfterSeconds} seconds.`,
        retryAfterSeconds: limitStatus.retryAfterSeconds,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(limitStatus.retryAfterSeconds),
        },
      }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsed = loginRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid password format." },
      { status: 400 }
    );
  }

  const isValid = verifyPassword(
    parsed.data.password,
    process.env.APP_PASSWORD_HASH
  );

  if (!isValid) {
    const afterFailure = loginRateLimiter.record(ip);
    if (!afterFailure.allowed) {
      return NextResponse.json(
        {
          error: `Too many failed attempts. Locked for ${afterFailure.retryAfterSeconds} seconds.`,
          retryAfterSeconds: afterFailure.retryAfterSeconds,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(afterFailure.retryAfterSeconds),
          },
        }
      );
    }

    return NextResponse.json(
      {
        error: "Incorrect password. Please try again.",
        attemptsRemaining: afterFailure.remaining,
      },
      { status: 401 }
    );
  }

  loginRateLimiter.reset(ip);
  const tabNonce = generateTabNonce();
  const token = await createSessionToken(tabNonce);
  const response = NextResponse.json(
    { authenticated: true, tabNonce },
    { headers: { "Cache-Control": "no-store" } }
  );
  response.cookies.set({
    ...getSessionCookieOptions(request),
    value: token,
  });
  return response;
}
