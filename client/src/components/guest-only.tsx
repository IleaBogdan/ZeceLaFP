"use client";

import { useEffect, useState, type ReactNode } from "react";

// Also check restored/cached client views: those may not make a new Proxy request.
export function GuestOnly({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<"checking" | "guest" | "error">("checking");

  useEffect(() => {
    let controller: AbortController | undefined;
    async function checkSession() {
      controller?.abort();
      const current = new AbortController();
      controller = current;
      try {
        const response = await fetch("/api/auth/me", {
          cache: "no-store",
          signal: AbortSignal.any([current.signal, AbortSignal.timeout(15_000)]),
        });
        if (current.signal.aborted) return;
        if (response.status === 401) {
          setStatus("guest");
          return;
        }
        if (!response.ok) throw new Error("Session verification unavailable");
        const data = await response.json();
        if (current.signal.aborted) return;
        if (!data.user?.id) throw new Error("Invalid session response");
        window.location.replace("/workspace");
      } catch {
        if (!current.signal.aborted) setStatus("error");
      }
    }
    function recheck() {
      setStatus("checking");
      void checkSession();
    }
    void checkSession();
    window.addEventListener("pageshow", recheck);
    window.addEventListener("focus", recheck);
    return () => {
      controller?.abort();
      window.removeEventListener("pageshow", recheck);
      window.removeEventListener("focus", recheck);
    };
  }, []);

  if (status === "checking") return <p className="page-loading" role="status">Checking your session…</p>;
  if (status === "error") return <div className="page-loading" role="alert"><p>Unable to verify your session. Please try again.</p><button className="button" onClick={() => window.location.reload()}>Retry</button></div>;
  return children;
}
