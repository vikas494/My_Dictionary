import crypto from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";

export const AUTH_SESSION_COOKIE = "lexicon_session";
export const TAB_TOKEN_HEADER = "x-session-tab-token";
// Hard server-side safety ceiling (12h). Client also binds session to sessionStorage tabNonce
// so closing the tab/browser or clearing Recent Apps on mobile always requires re-login.
const SESSION_DURATION_SECONDS = 60 * 60 * 12;
const JWT_ISSUER = "lexicon-ai-dictionary";
const JWT_SUBJECT = "owner";

const SCRYPT_PARAMS = {
  N: 16384,
  r: 8,
  p: 1,
  keylen: 64,
} as const;

export function hashPassword(plainPassword: string): string {
  const salt = crypto.randomBytes(16);
  const derivedKey = crypto.scryptSync(
    plainPassword,
    salt,
    SCRYPT_PARAMS.keylen,
    {
      N: SCRYPT_PARAMS.N,
      r: SCRYPT_PARAMS.r,
      p: SCRYPT_PARAMS.p,
    }
  );
  return `scrypt$${salt.toString("hex")}$${derivedKey.toString("hex")}`;
}

export function verifyPassword(
  plainPassword: string,
  storedHash: string | undefined
): boolean {
  if (!storedHash || !plainPassword) {
    return false;
  }

  const parts = storedHash.trim().split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }

  const saltHex = parts[1];
  const expectedHex = parts[2];
  if (
    !saltHex ||
    !expectedHex ||
    !/^[0-9a-fA-F]+$/.test(saltHex) ||
    !/^[0-9a-fA-F]+$/.test(expectedHex)
  ) {
    return false;
  }

  try {
    const salt = Buffer.from(saltHex, "hex");
    const expected = Buffer.from(expectedHex, "hex");
    const derived = crypto.scryptSync(plainPassword, salt, expected.length, {
      N: SCRYPT_PARAMS.N,
      r: SCRYPT_PARAMS.r,
      p: SCRYPT_PARAMS.p,
    });

    if (derived.length !== expected.length) {
      return false;
    }

    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function generateTabNonce(): string {
  return crypto.randomBytes(32).toString("hex");
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length === 0 || bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function getAuthSecretBytes(): Uint8Array | null {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    return null;
  }
  return new TextEncoder().encode(secret);
}

export async function createSessionToken(tabNonce?: string): Promise<string> {
  const secret = getAuthSecretBytes();
  if (!secret) {
    throw new Error(
      "AUTH_SECRET must be set to a random string of at least 32 characters."
    );
  }

  const nonce = tabNonce ?? generateTabNonce();
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ role: "owner", tabNonce: nonce })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(JWT_ISSUER)
    .setSubject(JWT_SUBJECT)
    .setIssuedAt(now)
    .setExpirationTime(now + SESSION_DURATION_SECONDS)
    .sign(secret);
}

export async function verifySessionToken(
  token: string | undefined,
  expectedTabNonce?: string | null
): Promise<boolean> {
  if (!token) {
    return false;
  }

  const secret = getAuthSecretBytes();
  if (!secret) {
    return false;
  }

  try {
    const { payload } = await jwtVerify(token, secret, {
      issuer: JWT_ISSUER,
      subject: JWT_SUBJECT,
      algorithms: ["HS256"],
    });
    if (payload.role !== "owner") return false;
    if (typeof payload.tabNonce !== "string" || payload.tabNonce.length < 16) {
      return false;
    }
    if (expectedTabNonce !== undefined) {
      if (typeof expectedTabNonce !== "string" || expectedTabNonce.length === 0) {
        return false;
      }
      return timingSafeStringEqual(payload.tabNonce, expectedTabNonce.trim());
    }
    return true;
  } catch {
    return false;
  }
}

export function shouldUseSecureCookie(request?: Request | NextRequest): boolean {
  if (process.env.VERCEL === "1") {
    return true;
  }
  if (request) {
    const proto = request.headers.get("x-forwarded-proto");
    if (proto) {
      return proto.split(",")[0]?.trim() === "https";
    }
    try {
      const url = new URL(request.url);
      if (url.protocol === "https:") return true;
      if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
        return false;
      }
    } catch {
      // fall through
    }
  }
  return process.env.NODE_ENV === "production";
}

/**
 * True browser session cookie: deliberately NO maxAge and NO expires so browsers
 * never persist it intentionally across restarts. Combined with sessionStorage
 * tabNonce binding, closing the tab/browser or clearing Recent Apps always locks.
 */
export function getSessionCookieOptions(request?: Request | NextRequest) {
  return {
    name: AUTH_SESSION_COOKIE,
    httpOnly: true,
    secure: shouldUseSecureCookie(request),
    sameSite: "strict" as const,
    path: "/",
  };
}

/**
 * Strict dual-layer verification: BOTH the HttpOnly signed JWT cookie AND the
 * matching X-Session-Tab-Token header (stored only in sessionStorage) must be
 * present and cryptographically match. Fails CLOSED on any missing/bad value.
 */
export async function isAuthenticatedRequest(
  request: NextRequest
): Promise<boolean> {
  const token = request.cookies.get(AUTH_SESSION_COOKIE)?.value;
  const tabNonce = request.headers.get(TAB_TOKEN_HEADER);
  if (!token || !tabNonce) {
    return false;
  }
  return verifySessionToken(token, tabNonce);
}

export async function isAuthenticatedServer(): Promise<boolean> {
  const cookieStore = await cookies();
  const token = cookieStore.get(AUTH_SESSION_COOKIE)?.value;
  return verifySessionToken(token);
}

export async function requireAuth(
  request: NextRequest
): Promise<NextResponse | null> {
  const ok = await isAuthenticatedRequest(request);
  if (!ok) {
    return NextResponse.json(
      { error: "Unauthorized. Please unlock Lexicon to continue." },
      { status: 401 }
    );
  }
  return null;
}

export function isAuthConfigured(): boolean {
  return Boolean(
    process.env.APP_PASSWORD_HASH &&
      process.env.AUTH_SECRET &&
      process.env.AUTH_SECRET.length >= 32
  );
}
