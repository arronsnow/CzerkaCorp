// Czerka Network API Worker (docs/ARCHITECTURE.md, docs/api.md).
// /api/* is routed here; on localhost everything else falls through to the static assets in ./public.

import { HttpError, json, errorResponse, parseCookies, isLocalHost, isoNow, MAX_BODY_BYTES } from "./lib/http.js";
import { match } from "./lib/router.js";
import { randomToken } from "./lib/crypto.js";
import { routes as authRoutes, getSession, requireRole, csrfOk, csrfCookie, devLoginEnabled } from "./auth.js";
import { routes as memberRoutes } from "./routes/members.js";
import { routes as opsRoutes } from "./routes/ops.js";
import { routes as boardRoutes } from "./routes/board.js";

async function health(request, env) {
  const time = isoNow();
  try {
    await env.DB.prepare("SELECT 1").first();
    // devLogin lets the local sign-in page show the dev form without probing (and logging) a failed POST.
    return json({ ok: true, db: true, time, ...(devLoginEnabled(env, new URL(request.url)) && { devLogin: true }) });
  } catch (err) {
    console.error("health: db probe failed:", err.message);
    return json({ ok: false, db: false, time }, 503);
  }
}

export const routes = [
  { method: "GET", path: "/api/health", role: "anonymous", handler: health },
  ...authRoutes, ...memberRoutes, ...opsRoutes, ...boardRoutes,
];

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function allowedOrigin(origin, env) {
  if (!origin) return null;
  const list = String(env.CORS_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  return list.includes(origin) ? origin : null;
}

async function handleApi(request, env, ctx, url, setCookies) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  if (Number(request.headers.get("Content-Length") || 0) > MAX_BODY_BYTES) {
    throw new HttpError(413, "TOO_LARGE", "Request body exceeds 16 KB.");
  }
  const cookies = parseCookies(request.headers.get("Cookie"));
  if (!SAFE_METHODS.has(request.method) && !csrfOk(cookies, request.headers.get("X-Czerka-CSRF"))) {
    throw new HttpError(403, "CSRF_FAILED", "Missing or invalid CSRF token.");
  }
  const hit = match(routes, request.method, url.pathname);
  if (!hit) throw new HttpError(404, "NOT_FOUND", "Not found.");

  const session = await getSession(cookies, env, url);
  if (session) setCookies.push(...session.setCookies);
  const viewer = session
    ? { member: session.member, role: session.member.role, sessionId: session.sessionId }
    : { member: null, role: "anonymous", sessionId: null };
  requireRole(viewer, hit.route.role);

  // GET /api/me hands every visitor (anonymous included) a CSRF cookie.
  if (hit.route.path === "/api/me" && hit.route.method === "GET" && !cookies.cz_csrf) {
    setCookies.push(csrfCookie(randomToken(32), url.hostname));
  }
  return hit.route.handler(request, env, ctx, viewer, hit.params, cookies);
}

function finalize(res, request, env, setCookies) {
  const out = new Response(res.body, res); // copy so headers are mutable
  const h = out.headers;
  if (!h.has("Content-Type")) h.set("Content-Type", "application/json; charset=utf-8");
  h.set("Cache-Control", "no-store");
  h.set("X-Content-Type-Options", "nosniff");
  h.set("Referrer-Policy", "strict-origin-when-cross-origin");
  h.append("Vary", "Origin");
  const origin = allowedOrigin(request.headers.get("Origin"), env);
  if (origin) {
    h.set("Access-Control-Allow-Origin", origin);
    h.set("Access-Control-Allow-Credentials", "true");
    if (request.method === "OPTIONS") {
      h.set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE");
      h.set("Access-Control-Allow-Headers", "Content-Type, X-Czerka-CSRF");
      h.set("Access-Control-Max-Age", "600");
    }
  }
  for (const c of setCookies) h.append("Set-Cookie", c);
  return out;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const isApi = url.pathname === "/api" || url.pathname.startsWith("/api/");
    if (!isApi && isLocalHost(url.hostname) && env.ASSETS) return env.ASSETS.fetch(request);

    const setCookies = [];
    let res;
    try {
      if (!isApi) throw new HttpError(404, "NOT_FOUND", "Not found.");
      res = await handleApi(request, env, ctx, url, setCookies);
    } catch (err) {
      if (err instanceof HttpError) {
        res = errorResponse(err.status, err.code, err.message, err.details, err.headers);
      } else {
        console.error("unhandled:", request.method, url.pathname, err && err.stack || err);
        res = errorResponse(500, "INTERNAL", "Internal error.");
      }
    }
    return finalize(res, request, env, setCookies);
  },
};
