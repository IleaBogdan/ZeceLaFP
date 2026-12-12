"use client";

import { useState } from "react";

export function LogoutButton() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function logout() {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/logout", { method: "POST" });
      if (!response.ok) throw new Error("Unable to sign out. Please try again.");
      window.location.replace("/");
    } catch {
      setError("Unable to sign out. Please try again.");
      setPending(false);
    }
  }
  return (
    <div>
      <button onClick={logout} disabled={pending} className="button">
        {pending ? "Signing out…" : "Sign out"}
      </button>
      {error && <p role="alert" className="form-error">{error}</p>}
    </div>
  );
}
