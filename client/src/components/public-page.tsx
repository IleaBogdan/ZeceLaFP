"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { GuestOnly } from "./guest-only";
import { AuthForm } from "./auth-form";
import { Landing } from "./landing";
import { ThemeToggle } from "./theme-toggle";

export function PublicPage() {
  const params = useSearchParams();
  if (params.has("auth") || params.has("next")) {
    const mode = params.get("auth") === "register" ? "register" : "login";
    return <GuestOnly><main className="auth-page"><header className="auth-header"><Link className="brand" href="/">ZeceLaFP</Link><ThemeToggle /></header><AuthForm key={mode} initialMode={mode} /></main></GuestOnly>;
  }
  return <Landing />;
}
