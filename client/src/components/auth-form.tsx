"use client";

import { useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";

function destination() {
  const next = new URLSearchParams(window.location.search).get("next");
  if (next?.startsWith("/") && !next.startsWith("//") && !next.includes("\\")) {
    const url = new URL(next, window.location.origin);
    if (url.origin === window.location.origin && url.pathname !== "/" && !url.pathname.startsWith("/api/")) {
      return url.pathname + url.search;
    }
  }
  return "/workspace";
}

export function AuthForm({ initialMode = "login" }: { initialMode?: "login" | "register" }) {
  const searchParams = useSearchParams();
  const confirmation = searchParams.get("confirmation");
  const [mode, setMode] = useState<"login" | "register">(initialMode);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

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
        setMessage(data.message ?? "The server did not create an authenticated session. Please contact your project administrator.");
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
    <section className="auth-form">
      <h1>{mode === "login" ? "Welcome back" : "Create your account"}</h1>
      <p className="auth-description">{mode === "login" ? "Sign in to continue your learning." : "Start learning, one line at a time."}</p>
      <button className="button google-button" onClick={() => setMessage("Google sign-in is not available yet. Please use your email and password.")}>Continue with Google</button>
      <div className="auth-divider"><span>or</span></div>
      <form onSubmit={submit}>
        <div className="auth-field"><label htmlFor="email">Email address</label><input id="email" name="email" type="email" autoComplete="email" placeholder="you@university.edu" required maxLength={254} /></div>
        <div className="auth-field"><div className="password-label"><label htmlFor="password">Password</label>{mode === "login" && <button type="button" className="text-button" onClick={() => setMessage("Password recovery is not available yet. Please contact your project administrator.")}>Forgot password?</button>}</div><input id="password" name="password" type="password" placeholder="Enter your password" required minLength={mode === "register" ? 8 : 1} maxLength={1024} autoComplete={mode === "login" ? "current-password" : "new-password"} />{mode === "register" && <small>At least 8 characters.</small>}</div>
        <label className="remember-me"><input type="checkbox" name="remember" disabled title="Session duration is currently managed by the server" />Keep me signed in</label>
        {error && <p role="alert" className="form-error">{error}</p>}
        {message && <p role="status" className="form-message">{message}</p>}
        {!error && !message && (confirmation || searchParams.has("confirmed")) && <p role="status" className="form-message">{confirmation === "error" ? "The confirmation link is invalid or expired. Please try again." : "After confirming your email, sign in to continue."}</p>}
        <button disabled={pending} className="button primary auth-submit">{pending ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}</button>
      </form>
      <p className="auth-switch">{mode === "login" ? "New to ZeceLaFP?" : "Already have an account?"} <button type="button" disabled={pending} onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); setMessage(""); }}>{mode === "login" ? "Create an account" : "Sign in"}</button></p>
      <p className="auth-terms">By continuing, you agree to our Terms and Privacy Policy.</p>
    </section>
  );
}
