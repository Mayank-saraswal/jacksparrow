import { origin, settings, requireCheck } from "./policy.mjs";

export function gate(req, res, login = false) {
  res.setHeader("Cache-Control", "private, no-store, max-age=0");
  res.setHeader("Vercel-CDN-Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Permissions-Policy",
    "microphone=(), camera=(), display-capture=(), geolocation=(), payment=()",
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; frame-ancestors 'none'",
  );
  const ctx = settings(process.env);
  requireCheck(
    process.env.HEDWIGS_BUILD_STAGE === "owner-test" &&
      process.env.HEDWIGS_BUILD_SHA === ctx.p.revision &&
      process.env.HEDWIGS_OWNER_SEAL === ctx.seal,
  );
  const h = req.headers,
    host = new URL(origin).host;
  requireCheck(
    h.host === host &&
      h["x-forwarded-proto"] === "https" &&
      (!h["x-forwarded-host"] || h["x-forwarded-host"] === host) &&
      !("x-http-method-override" in h) &&
      !("transfer-encoding" in h) &&
      !("content-encoding" in h),
  );
  const names = req.rawHeaders
    .filter((_, i) => i % 2 === 0)
    .map((n) => n.toLowerCase());
  for (const name of [
    "host",
    "origin",
    "authorization",
    "content-type",
    "content-length",
    "x-forwarded-host",
    "x-forwarded-proto",
  ])
    requireCheck(names.filter((n) => n === name).length <= 1);
  if (login) {
    requireCheck(
      req.method === "GET" &&
        req.url === "/" &&
        (!h.origin || h.origin === origin) &&
        (!h["sec-fetch-dest"] || h["sec-fetch-dest"] === "document"),
    );
    res.setHeader(
      "Content-Security-Policy",
      [
        "default-src 'none'",
        "script-src 'self' " + ctx.p.issuer,
        "connect-src 'self' " + ctx.p.issuer,
        "style-src 'self' 'unsafe-inline'",
        "font-src 'self' data:",
        "img-src 'self' data: https://img.clerk.com",
        "frame-ancestors 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "worker-src 'none'",
      ].join("; "),
    );
  } else
    requireCheck(
      req.method === "POST" &&
        req.url === "/api/chat" &&
        h.origin === origin &&
        h["sec-fetch-site"] === "same-origin" &&
        h["content-type"] === "application/json" &&
        /^[1-9]\d{0,3}$/.test(h["content-length"]) &&
        Number(h["content-length"]) <= 3072,
    );
  return ctx;
}
