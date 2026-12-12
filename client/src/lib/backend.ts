import "server-only";

export const authCookieNames = ["zecelafp_access", "zecelafp_refresh"];

export function backendUrl(path: string) {
  const origin = process.env.BACKEND_URL ?? "http://127.0.0.1:5001";
  return new URL(path, origin);
}

export function authCookies(cookieHeader: string) {
  return cookieHeader
    .split(";")
    .map((part) => part.trim())
    .filter((part) => authCookieNames.includes(part.split("=", 1)[0]))
    .join("; ");
}

export function copySessionCookies(upstream: Response, headers: Headers) {
  for (const cookie of upstream.headers.getSetCookie()) {
    if (authCookieNames.includes(cookie.split("=", 1)[0])) {
      headers.append("Set-Cookie", cookie);
    }
  }
}

export function refreshedCookieHeader(original: string, upstream: Response) {
  const values = new Map(
    original
      .split(";")
      .filter(Boolean)
      .map((part) => {
        const separator = part.indexOf("=");
        return [
          part.slice(0, separator).trim(),
          part.slice(separator + 1),
        ] as const;
      }),
  );
  for (const cookie of upstream.headers.getSetCookie()) {
    const pair = cookie.split(";", 1)[0];
    const separator = pair.indexOf("=");
    const name = pair.slice(0, separator);
    if (authCookieNames.includes(name))
      values.set(name, pair.slice(separator + 1));
  }
  return [...values].map(([key, value]) => `${key}=${value}`).join("; ");
}
