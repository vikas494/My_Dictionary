"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { PasswordGate } from "@/components/PasswordGate";
import {
  authFetch,
  clearTabToken,
  getTabToken,
  setTabToken,
} from "@/lib/client-auth";

type GateStatus = "checking" | "locked" | "unlocked";

/**
 * Fail-closed client authentication boundary wrapping all private views.
 * - No dictionary/quiz UI renders until BOTH the HttpOnly JWT cookie AND
 *   the sessionStorage tab nonce are verified by GET /api/auth/session.
 * - Refreshing while logged in keeps sessionStorage intact -> stays unlocked.
 * - Closing tab/browser or clearing Recent Apps wipes sessionStorage ->
 *   stale cookie is immediately cleared via /api/auth/logout and password is required.
 */
export function AuthGate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<GateStatus>("checking");

  useEffect(() => {
    let cancelled = false;

    async function verifySession() {
      const tabNonce = getTabToken();

      if (!tabNonce) {
        // Stale browser-restored cookie without a matching sessionStorage token -> wipe immediately!
        void fetch("/api/auth/logout", {
          method: "POST",
          credentials: "same-origin",
        }).catch(() => {});
        if (!cancelled) setStatus("locked");
        return;
      }

      try {
        const res = await authFetch("/api/auth/session", { cache: "no-store" });
        const data = (await res.json().catch(() => ({}))) as {
          authenticated?: boolean;
        };

        if (cancelled) return;

        if (res.ok && data.authenticated === true) {
          setStatus("unlocked");
        } else {
          clearTabToken();
          void fetch("/api/auth/logout", {
            method: "POST",
            credentials: "same-origin",
          }).catch(() => {});
          setStatus("locked");
        }
      } catch {
        if (!cancelled) {
          // Fail CLOSED on any network/verification error.
          setStatus("locked");
        }
      }
    }

    void verifySession();

    return () => {
      cancelled = true;
    };
  }, []);

  if (status === "checking") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--bg)]">
        <Loader2
          aria-label="Checking session"
          className="h-6 w-6 animate-spin text-ink-muted"
        />
      </div>
    );
  }

  if (status === "locked") {
    return (
      <PasswordGate
        onUnlocked={(tabNonce) => {
          setTabToken(tabNonce);
          setStatus("unlocked");
        }}
      />
    );
  }

  return <>{children}</>;
}
