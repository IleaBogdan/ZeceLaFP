import { NextRequest, NextResponse } from "next/server";
import { authCookies, backendUrl, copySessionCookies, refreshedCookieHeader } from "@/lib/backend";

function signInRedirect(request: NextRequest) {
  if (request.nextUrl.pathname === "/api" || request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Please sign in to continue." }, {
      status: 401, headers: { "Cache-Control": "private, no-store" },
    });
  }
  const url = new URL("/", request.url);
  url.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
  const response = NextResponse.redirect(url);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const isAuthView = path === "/" && ["auth", "next", "confirmation", "confirmed"]
    .some((key) => request.nextUrl.searchParams.has(key));
  function showAuthView() {
    const response = NextResponse.next();
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
  const publicAssets = new Set(["/favicon.ico", "/next.svg", "/vercel.svg", "/file.svg", "/globe.svg", "/window.svg",
    "/mentor/happy.webp", "/mentor/idea.webp", "/mentor/sad.webp", "/mentor/review.webp"]);
  if (publicAssets.has(path) || path.startsWith("/_next/static/") || path === "/_next/image") {
    return NextResponse.next();
  }
  // Only the landing page and the endpoints needed to sign in/out are public.
  if ((path === "/" && !isAuthView) || ["/api/login", "/api/register", "/api/logout"].includes(path)) {
    return NextResponse.next();
  }

  const cookie = authCookies(request.headers.get("cookie") ?? "");
  if (!cookie) return isAuthView ? showAuthView() : signInRedirect(request);

  try {
    const upstream = await fetch(backendUrl("/auth/me"), {
      headers: { cookie },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (upstream.status === 401) {
      const response = isAuthView ? showAuthView() : signInRedirect(request);
      response.headers.set("Cache-Control", "private, no-store");
      copySessionCookies(upstream, response.headers);
      return response;
    }
    if (!upstream.ok) throw new Error("Session verification unavailable");
    const data = await upstream.json();
    if (!data.user?.id) throw new Error("Invalid session response");

    if (isAuthView) {
      const response = NextResponse.redirect(new URL("/workspace", request.url));
      response.headers.set("Cache-Control", "private, no-store");
      copySessionCookies(upstream, response.headers);
      return response;
    }

    // Make rotated tokens available to this render as well as future requests.
    const headers = new Headers(request.headers);
    headers.set("cookie", refreshedCookieHeader(request.headers.get("cookie") ?? "", upstream));
    const response = NextResponse.next({ request: { headers } });
    response.headers.set("Cache-Control", "private, no-store");
    copySessionCookies(upstream, response.headers);
    return response;
  } catch {
    // A backend outage must never expose a protected page.
    return new NextResponse("Unable to verify your session. Please try again shortly.", {
      status: 503,
      headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

export const config = {
  matcher: ["/:path*"],
};
