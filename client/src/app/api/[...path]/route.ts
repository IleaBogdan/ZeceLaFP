import { authCookies, backendUrl, copySessionCookies } from "@/lib/backend";

const routes: Record<string, { method: string; backend: string }> = {
  login: { method: "POST", backend: "/login" },
  register: { method: "POST", backend: "/register" },
  logout: { method: "POST", backend: "/logout" },
  "auth/me": { method: "GET", backend: "/auth/me" },
  new_chat: { method: "POST", backend: "/new_chat" },
  prompt: { method: "POST", backend: "/prompt" },
  zip_prompt: { method: "POST", backend: "/zip_prompt" },
};

async function relay(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  const key = path.join("/");
  const route = Object.hasOwn(routes, key) ? routes[key] : undefined;
  if (!route) return Response.json({ error: "Not found" }, { status: 404 });
  if (route.method !== request.method) {
    return Response.json(
      { error: "Method not allowed" },
      { status: 405, headers: { Allow: route.method } },
    );
  }
  const headers = new Headers({
    cookie: authCookies(request.headers.get("cookie") ?? ""),
  });
  for (const name of ["content-type", "origin"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  try {
    const upstream = await fetch(backendUrl(route.backend), {
      method: route.method,
      headers,
      body: request.method === "GET" ? undefined : await request.arrayBuffer(),
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(
        route.backend.includes("prompt") ? 120_000 : 15_000,
      ),
    });
    const responseHeaders = new Headers({
      "Cache-Control": "private, no-store",
      "Content-Type": "application/json",
    });
    copySessionCookies(upstream, responseHeaders);
    // Do not leak a Flask debug/error page through the public frontend.
    const body = upstream.headers
      .get("content-type")
      ?.includes("application/json")
      ? await upstream.text()
      : JSON.stringify({
          error: "The server could not complete this request.",
        });
    return new Response(body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch {
    return Response.json(
      { error: "Server unavailable. Please try again." },
      {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}

export {
  relay as GET,
  relay as POST,
  relay as PUT,
  relay as PATCH,
  relay as DELETE,
};
