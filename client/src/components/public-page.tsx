"use client";
import Link from "next/link";
import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { GuestOnly } from "./guest-only";
import { AuthForm } from "./auth-form";
import { Landing } from "./landing";
import { ThemeToggle } from "./theme-toggle";

export function PublicPage() {
  const params = useSearchParams();
  useEffect(() => {
    if (window.location.hash.includes("access_token") || window.location.hash.includes("error")) {
      const url = new URL(window.location.href);
      url.searchParams.set("auth", "login");
      url.searchParams.set("confirmation", window.location.hash.includes("error") ? "error" : "success");
      url.hash = "";
      window.location.replace(url.pathname + url.search);
    }
  }, []);
  if (params.has("auth") || params.has("next") || params.has("confirmation") || params.has("confirmed")) {
    const mode = params.get("auth") === "register" ? "register" : "login";
    return <GuestOnly><main className="auth-page"><header className="auth-header"><Link className="brand" href="/">ZeceLaFP</Link><ThemeToggle /></header><AuthForm key={mode} initialMode={mode} /></main></GuestOnly>;
  }
  return <Landing />;
}
