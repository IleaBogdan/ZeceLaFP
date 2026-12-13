import { authCookies, backendUrl, copySessionCookies } from "@/lib/backend";

const routes: Record<string, { method: string; backend: string }> = {
  login: { method: "POST", backend: "/login" },
  register: { method: "POST", backend: "/register" },
  logout: { method: "POST", backend: "/logout" },
  "auth/me": { method: "GET", backend: "/auth/me" },
  new_chat: { method: "POST", backend: "/new_chat" },
  prompt: { method: "POST", backend: "/prompt" },
  "documents/extract": { method: "POST", backend: "/documents/extract" },
  "mentor/review": { method: "POST", backend: "/mentor/review" },
  "mentor/discuss": { method: "POST", backend: "/mentor/discuss" },
  zip_prompt: { method: "POST", backend: "/zip_prompt" },
};

// Cap multipart buffering as well as the Flask-side file size.
async function readUpload(request: Request): Promise<ArrayBuffer | null> {
  const limit = 21 * 1024 * 1024;
  if (Number(request.headers.get("content-length")) > limit) return null;
  const reader = request.body?.getReader();
  if (!reader) return new ArrayBuffer(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes.buffer;
}

async function relay(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  const key = path.join("/");
  const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
  const labPath = new RegExp(`^labs(?:/${uuid}(?:/(?:homework|file|runs/${uuid}/(?:file|review(?:/${uuid})?)))?)?$`, "i").test(key);
  const practicePath = new RegExp(`^practice-tests(?:/${uuid}(?:/(?:answers|problem))?)?$`, "i").test(key);
  const practiceMethods = key === "practice-tests" ? ["GET", "POST"] : /\/(?:answers|problem)$/.test(key) ? ["POST"] : ["GET"];
  if (practicePath && !practiceMethods.includes(request.method)) {
    return Response.json({ error: "Method not allowed" }, { status: 405, headers: { Allow: practiceMethods.join(", ") } });
  }
  const labMethods = key === "labs" ? ["GET", "POST"] : key.endsWith("/homework") ? ["POST"]
    : key.endsWith("/file") || key.includes("/runs/") ? ["GET"] : ["GET", "PUT"];
  if (labPath && !labMethods.includes(request.method)) {
    return Response.json({ error: "Method not allowed" }, { status: 405, headers: { Allow: labMethods.join(", ") } });
  }
  const route = labPath || practicePath ? { method: request.method, backend: `/${key}` }
    : Object.hasOwn(routes, key) ? routes[key] : undefined;
  const upload = key === "documents/extract" || labPath && key.endsWith("/homework");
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
    const body = request.method === "GET" ? undefined
      : await readUpload(request);
    if (body === null) return Response.json({ error: "Choose a file of 20 MB or less." }, { status: 413, headers: { "Cache-Control": "no-store" } });
    const upstream = await fetch(backendUrl(route.backend), {
      method: route.method,
      headers,
      body,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(
        route.backend.includes("prompt") || upload ? 120_000 : practicePath ? (request.method === "POST" ? 90_000 : 30_000) : key.startsWith("mentor/") ? 45_000 : labPath ? 30_000 : 15_000,
      ),
    });
    const responseHeaders = new Headers({
      "Cache-Control": "private, no-store",
      "Content-Type": "application/json",
    });
    copySessionCookies(upstream, responseHeaders);
    const retryAfter = upstream.headers.get("retry-after");
    if (retryAfter) responseHeaders.set("Retry-After", retryAfter);
    if (labPath && key.endsWith("/file") && upstream.ok) {
      responseHeaders.set("Content-Type", upstream.headers.get("content-type") || "application/octet-stream");
      responseHeaders.set("Content-Disposition", upstream.headers.get("content-disposition") || "attachment");
      responseHeaders.set("X-Content-Type-Options", "nosniff");
      return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
    }
    // Do not leak a Flask debug/error page through the public frontend.
    const responseBody = upstream.headers
      .get("content-type")
      ?.includes("application/json")
      ? await upstream.text()
      : JSON.stringify({
          error: "The server could not complete this request.",
        });
    return new Response(responseBody, {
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
