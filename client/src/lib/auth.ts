import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { authCookies, backendUrl } from "./backend";

export const requireUser = cache(
  async (): Promise<{ id: string; email: string }> => {
    const cookieStore = await cookies();
    const cookie = authCookies(cookieStore.toString());
    if (!cookie) redirect("/?next=/workspace");
    const response = await fetch(backendUrl("/auth/me"), {
      headers: { cookie },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status === 401) redirect("/?next=/workspace");
    if (!response.ok)
      throw new Error("Unable to verify your session. Please try again.");
    const data = await response.json();
    if (!data.user?.id) redirect("/");
    return data.user;
  },
);
