"use client";

export const TAB_TOKEN_STORAGE_KEY = "lexicon_tab_token";
export const TAB_TOKEN_HEADER = "X-Session-Tab-Token";

export function getTabToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const val = window.sessionStorage.getItem(TAB_TOKEN_STORAGE_KEY);
    return val && val.trim().length > 0 ? val.trim() : null;
  } catch {
    return null;
  }
}

export function setTabToken(tabNonce: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(TAB_TOKEN_STORAGE_KEY, tabNonce);
  } catch {
    // ignore storage errors
  }
}

export function clearTabToken(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(TAB_TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

/**
 * Shared fetch wrapper for ALL authenticated Lexicon API requests.
 * Attaches the sessionStorage tab nonce so the server can cryptographically
 * bind it to the HttpOnly JWT cookie (timing-safe compare).
 */
export async function authFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = getTabToken();
  if (token) {
    headers.set(TAB_TOKEN_HEADER, token);
  }
  return fetch(input, {
    ...init,
    headers,
    credentials: init.credentials ?? "same-origin",
  });
}

/**
 * Downloads CSV/JSON backups through authFetch so the X-Session-Tab-Token
 * header is attached (plain <a href> navigations cannot send custom headers).
 */
export async function downloadAuthenticatedFile(
  url: string,
  fallbackFilename: string
): Promise<boolean> {
  try {
    const res = await authFetch(url, { cache: "no-store" });
    if (!res.ok) return false;
    const blob = await res.blob();
    const disposition = res.headers.get("Content-Disposition") ?? "";
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const filename = match?.[1] ?? fallbackFilename;

    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    return true;
  } catch {
    return false;
  }
}
