import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import { NextRequest } from "next/server.js";

const nodeRequire = createRequire(import.meta.url);

// Run the actual TS route code with the real NextRequest/NextResponse classes.
// Only fetch and Next's compile-time server-only marker are substituted.
function loadModule(path, fetchMock, dependencies = {}) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const loaded = { exports: {} };
  const require = (name) => {
    if (name === "server-only") return {};
    if (name in dependencies) return dependencies[name];
    return nodeRequire(name);
  };
  new Function("require", "module", "exports", "fetch", outputText)(require, loaded, loaded.exports, fetchMock);
  return loaded.exports;
}

function modules(fetchMock) {
  const backend = loadModule("../src/lib/backend.ts", fetchMock);
  return {
    ...loadModule("../src/proxy.ts", fetchMock, { "@/lib/backend": backend }),
    ...loadModule("../src/app/api/[...path]/route.ts", fetchMock, { "@/lib/backend": backend }),
  };
}

test("only the homepage and exact public assets bypass page authentication", async () => {
  const { proxy } = modules(() => assert.fail("No backend call without cookies"));
  for (const path of ["/", "/?next=/workspace", "/favicon.ico", "/_next/static/chunk.js"]) {
    const response = await proxy(new NextRequest(`http://localhost:3000${path}`));
    assert.equal(response.headers.get("x-middleware-next"), "1");
  }
  for (const path of ["/workspace", "/courses", "/private.json", "/favicon.ico/private", "/file.svg-secret"]) {
    const response = await proxy(new NextRequest(`http://localhost:3000${path}`));
    assert.equal(response.status, 307);
    const destination = new URL(response.headers.get("location"));
    assert.equal(destination.pathname, "/");
    assert.equal(destination.searchParams.get("next"), path);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
});

test("a forged cookie cannot unlock a protected page", async () => {
  let checked = false;
  const { proxy } = modules(async (_url, options) => {
    checked = true;
    assert.equal(options.headers.cookie, "zecelafp_access=forged");
    return Response.json({ error: "unauthorized" }, { status: 401 });
  });
  const response = await proxy(new NextRequest("http://localhost:3000/workspace", {
    headers: { cookie: "zecelafp_access=forged; unrelated=private" },
  }));
  assert.ok(checked);
  assert.equal(response.status, 307);
});

test("protected APIs return 401 instead of a login-page redirect", async () => {
  const { proxy } = modules(() => assert.fail("No backend call without cookies"));
  for (const path of ["/api/auth/me", "/api/prompt", "/api/future-endpoint"]) {
    const response = await proxy(new NextRequest(`http://localhost:3000${path}`));
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("location"), null);
  }
  for (const path of ["/api/login", "/api/register", "/api/logout"]) {
    const response = await proxy(new NextRequest(`http://localhost:3000${path}`));
    assert.equal(response.headers.get("x-middleware-next"), "1");
  }
});

test("session rotation reaches both the browser and the current server render", async () => {
  const { proxy } = modules(async () => {
    const response = Response.json({ user: { id: "user-a" } });
    response.headers.append("Set-Cookie", "zecelafp_access=rotated; Path=/; HttpOnly; SameSite=Lax");
    response.headers.append("Set-Cookie", "zecelafp_refresh=new-refresh; Path=/; HttpOnly; SameSite=Lax");
    return response;
  });
  const response = await proxy(new NextRequest("http://localhost:3000/workspace", {
    headers: { cookie: "zecelafp_access=expired; zecelafp_refresh=old; theme=light" },
  }));
  assert.equal(response.headers.get("x-middleware-next"), "1");
  assert.match(response.headers.get("x-middleware-request-cookie"), /zecelafp_access=rotated/);
  assert.match(response.headers.get("x-middleware-request-cookie"), /theme=light/);
  assert.equal(response.headers.getSetCookie().length, 2);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
});

test("backend outages and malformed session responses fail closed", async () => {
  for (const fetchMock of [
    async () => { throw new Error("offline"); },
    async () => Response.json({ error: "unavailable" }, { status: 503 }),
    async () => Response.json({}),
  ]) {
    const { proxy } = modules(fetchMock);
    const response = await proxy(new NextRequest("http://localhost:3000/workspace", {
      headers: { cookie: "zecelafp_access=some-token" },
    }));
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("x-middleware-next"), null);
  }
});

test("API relay carries cookies and origin, but no untrusted identity headers", async () => {
  const { POST } = modules(async (url, options) => {
    assert.equal(url.pathname, "/login");
    assert.equal(options.headers.get("origin"), "http://localhost:3000");
    assert.equal(options.headers.get("x-user-id"), null);
    assert.equal(options.headers.get("cookie"), "zecelafp_access=old");
    assert.equal(options.redirect, "error");
    const response = Response.json({ authenticated: true });
    response.headers.append("Set-Cookie", "zecelafp_access=new; Path=/; HttpOnly");
    response.headers.append("Set-Cookie", "zecelafp_refresh=refresh; Path=/; HttpOnly");
    return response;
  });
  const response = await POST(new Request("http://localhost:3000/api/login", {
    method: "POST",
    headers: { origin: "http://localhost:3000", "x-user-id": "victim", cookie: "zecelafp_access=old; other=hidden" },
    body: JSON.stringify({ email: "test@example.com", password: "password" }),
  }), { params: Promise.resolve({ path: ["login"] }) });
  assert.equal(response.status, 200);
  assert.equal(response.headers.getSetCookie().length, 2);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
});

test("API relay refuses arbitrary backend paths and unsupported methods", async () => {
  const { GET, POST } = modules(() => assert.fail("Must not contact backend"));
  const unknown = await POST(new Request("http://localhost:3000/api/admin", { method: "POST" }), {
    params: Promise.resolve({ path: ["admin"] }),
  });
  assert.equal(unknown.status, 404);
  const wrongMethod = await GET(new Request("http://localhost:3000/api/new_chat"), {
    params: Promise.resolve({ path: ["new_chat"] }),
  });
  assert.equal(wrongMethod.status, 405);
});

test("API relay preserves authentication failures and hides backend HTML errors", async () => {
  for (const status of [401, 403, 500]) {
    const { GET } = modules(async () => new Response("<h1>private traceback</h1>", { status }));
    const response = await GET(new Request("http://localhost:3000/api/auth/me"), {
      params: Promise.resolve({ path: ["auth", "me"] }),
    });
    assert.equal(response.status, status);
    assert.doesNotMatch(await response.text(), /traceback/);
  }
});

test("verified users are redirected from all auth views and rotated cookies survive", async () => {
  const { proxy } = modules(async () => {
    const response = Response.json({ user: { id: "signed-in-user" } });
    response.headers.append("Set-Cookie", "zecelafp_access=rotated; Path=/; HttpOnly");
    response.headers.append("Set-Cookie", "zecelafp_refresh=new-refresh; Path=/; HttpOnly");
    return response;
  });
  for (const query of ["auth=login", "auth=register", "next=/workspace", "confirmation=success", "confirmed=1", "auth=", "next=https://attacker.example"]) {
    const response = await proxy(new NextRequest(`http://localhost:3000/?${query}`, { headers: { cookie: "zecelafp_access=valid" } }));
    assert.equal(response.status, 307);
    assert.equal(response.headers.get("location"), "http://localhost:3000/workspace");
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.getSetCookie().length, 2);
  }
});

test("guests and rejected sessions can open auth views without redirect loops", async () => {
  const { proxy } = modules(async () => {
    const response = Response.json({ error: "unauthorized" }, { status: 401 });
    response.headers.append("Set-Cookie", "zecelafp_access=; Path=/; Max-Age=0; HttpOnly");
    return response;
  });
  for (const cookie of ["", "zecelafp_access=forged"]) {
    for (const query of ["auth=login", "auth=register", "next=/workspace", "confirmed=1"]) {
      const response = await proxy(new NextRequest(`http://localhost:3000/?${query}`, { headers: { cookie } }));
      assert.equal(response.headers.get("x-middleware-next"), "1");
      assert.equal(response.headers.get("location"), null);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      if (cookie) assert.match(response.headers.get("set-cookie"), /Max-Age=0/);
    }
  }
});

test("the ordinary landing page remains public with a session cookie", async () => {
  const { proxy } = modules(() => assert.fail("Landing page does not need session verification"));
  const response = await proxy(new NextRequest("http://localhost:3000/", { headers: { cookie: "zecelafp_access=valid" } }));
  assert.equal(response.headers.get("x-middleware-next"), "1");
});

test("auth views do not show a form when session verification is unavailable", async () => {
  for (const fetchMock of [async () => { throw new Error("offline"); }, async () => Response.json({})]) {
    const { proxy } = modules(fetchMock);
    const response = await proxy(new NextRequest("http://localhost:3000/?auth=login", { headers: { cookie: "zecelafp_access=unverified" } }));
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("x-middleware-next"), null);
    assert.equal(response.headers.get("location"), null);
  }
});

test("homework uploads preserve multipart data and require authentication", async () => {
  const { POST, proxy } = modules(async (url, options) => {
    assert.equal(url.pathname, "/documents/extract");
    const form = await new Request("http://backend/documents/extract", { method: "POST", headers: options.headers, body: options.body }).formData();
    assert.equal(form.get("file").name, "homework.md");
    assert.equal(await form.get("file").text(), "# Homework");
    return Response.json({ document: { name: "homework.md", type: "markdown", text: "# Homework" } });
  });
  const guest = await proxy(new NextRequest("http://localhost:3000/api/documents/extract", { method: "POST" }));
  assert.equal(guest.status, 401);
  const body = new FormData();
  body.append("file", new Blob(["# Homework"]), "homework.md");
  const response = await POST(new Request("http://localhost:3000/api/documents/extract", { method: "POST", body }), { params: Promise.resolve({ path: ["documents", "extract"] }) });
  assert.equal(response.status, 200);
});

test('mentor requests are authenticated and preserve review JSON and retry timing', async () => {
  const payload = { homework: 'Sum a list', code: 'total = 0', revision: 3 };
  const { POST, proxy } = modules(async (url, options) => {
    assert.equal(url.pathname, '/mentor/review');
    assert.equal(options.headers.get('cookie'), 'zecelafp_access=valid');
    assert.deepEqual(JSON.parse(new TextDecoder().decode(options.body)), payload);
    return Response.json({ error: 'Provider limit' }, { status: 429, headers: { 'Retry-After': '60' } });
  });
  const guest = await proxy(new NextRequest('http://localhost:3000/api/mentor/review'));
  assert.equal(guest.status, 401);
  const response = await POST(new Request('http://localhost:3000/api/mentor/review', {
    method: 'POST', headers: { cookie: 'zecelafp_access=valid', origin: 'http://localhost:3000', 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  }), { params: Promise.resolve({ path: ['mentor', 'review'] }) });
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('retry-after'), '60');
});
