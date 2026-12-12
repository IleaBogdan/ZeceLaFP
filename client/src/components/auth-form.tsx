"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

function destination() {
  const next = new URLSearchParams(window.location.search).get("next");
  if (next?.startsWith("/") && !next.startsWith("//") && !next.includes("\\")) {
    const url = new URL(next, window.location.origin);
    if (url.origin === window.location.origin && url.pathname !== "/" && !url.pathname.startsWith("/api/")) {
      return url.pathname + url.search;
    }
  }
  return "/dashboard";
}

export function AuthForm() {
  const searchParams = useSearchParams();
  const confirmation = searchParams.get("confirmation");
  const [mode, setMode] = useState<"login" | "register">("login");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    // Supabase's default confirmation link may return tokens in a fragment.
    // Auth stays on Flask: discard the fragment and ask the user to sign in.
    if (window.location.hash.includes("access_token") || window.location.hash.includes("error")) {
      const failed = window.location.hash.includes("error");
      const url = new URL(window.location.href);
      url.hash = "";
      url.searchParams.set("confirmation", failed ? "error" : "success");
      window.location.replace(url.pathname + url.search);
    }
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setPending(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: values.get("email"), password: values.get("password") }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error ?? "Unable to sign in. Please try again.");
      } else if (data.authenticated) {
        window.location.assign(destination());
      } else {
        setMessage(data.message);
        setMode("login");
        form.reset();
      }
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section id="sign-in" className="w-full max-w-md rounded-3xl border border-zinc-200 bg-white p-8 shadow-sm">
      <h2 className="text-2xl font-semibold">{mode === "login" ? "Welcome back" : "Start learning"}</h2>
      <p className="mt-2 text-sm text-zinc-600">{mode === "login" ? "Sign in to your programming workspace." : "Create your ZeceLaFP account."}</p>
      <form onSubmit={submit} className="mt-6 space-y-4">
        <div>
          <label htmlFor="email" className="mb-1 block text-sm font-medium">Email</label>
          <input id="email" name="email" type="email" autoComplete="email" required maxLength={254}
            className="w-full rounded-xl border border-zinc-300 px-4 py-3 outline-offset-2 focus:outline-emerald-700" />
        </div>
        <div>
          <label htmlFor="password" className="mb-1 block text-sm font-medium">Password</label>
          <input id="password" name="password" type="password" required minLength={mode === "register" ? 8 : 1}
            maxLength={1024} autoComplete={mode === "login" ? "current-password" : "new-password"}
            className="w-full rounded-xl border border-zinc-300 px-4 py-3 outline-offset-2 focus:outline-emerald-700" />
          {mode === "register" && <p className="mt-1 text-xs text-zinc-500">At least 8 characters.</p>}
        </div>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {message && <p role="status" className="text-sm text-emerald-800">{message}</p>}
        {!error && !message && (confirmation || searchParams.has("confirmed")) && (
          <p role="status" className="text-sm text-zinc-600">
            {confirmation === "error" ? "The confirmation link is invalid or expired. Please try again." : "After confirming your email, sign in to continue."}
          </p>
        )}
        <button disabled={pending} className="w-full rounded-xl bg-emerald-800 py-3 font-semibold text-white hover:bg-emerald-900 disabled:opacity-60">
          {pending ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
        </button>
      </form>
      <button type="button" disabled={pending} onClick={() => {
        setMode(mode === "login" ? "register" : "login"); setError(""); setMessage("");
      }} className="mt-5 text-sm font-medium text-emerald-800 underline underline-offset-4">
        {mode === "login" ? "New here? Create an account" : "Already have an account? Sign in"}
      </button>
      <Link href="/dashboard" prefetch={false} className="mt-4 block text-sm text-zinc-600 underline underline-offset-4">Already signed in? Open your workspace</Link>
    </section>
  );
}
