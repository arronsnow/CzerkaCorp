// Discord OAuth2, role mapping, sessions, cookies and dev login (ARCHITECTURE.md §3).
// Discord user tokens live only inside the callback request; session tokens only in the cookie.

import { HttpError, json, noContent, readJson, isoNow, serializeCookie, isLocalHost } from "./lib/http.js";
import { randomToken, hmacHex, safeEqual } from "./lib/crypto.js";
import { ROLES, roleAtLeast, mapDiscordRoles } from "./lib/roles.js";
import { routes as memberRoutes } from "./routes/members.js";

export { roleAtLeast, mapDiscordRoles };

const DISCORD_API = "https://discord.com/api/v10";
const SESSION_TTL_S = 30 * 24 * 3600;
const SLIDE_AFTER_MS = 3600 * 1000;
const ROLE_FRESH_MS = 24 * 3600 * 1000;
const DEFAULT_NEXT = "/network/dashboard.html";

// ---------- guards used by index.js and route modules ----------

// Throws 401/403 unless viewer.role ≥ min. lead/director also need roles synced within 24 h.
export function requireRole(viewer, min) {
  if (min === "anonymous") return;
  if (!viewer || !viewer.member) throw new HttpError(401, "UNAUTHENTICATED", "Sign in required.");
  if (!roleAtLeast(viewer.role, min)) throw new HttpError(403, "FORBIDDEN", "Insufficient clearance.");
  if (roleAtLeast(min, "lead")) {
    const synced = Date.parse(viewer.member.roles_synced_at);
    if (!(Date.now() - synced < ROLE_FRESH_MS)) {
      throw new HttpError(401, "REAUTH_REQUIRED", "Roles must be re-verified with Discord.");
    }
  }
}

// Resolve the cz_session cookie. Returns { member (raw members row), sessionId, setCookies } or null.
export async function getSession(cookies, env, url) {
  const token = cookies.cz_session;
  if (!token || token.length > 128) return null;
  const now = isoNow();
  const row = await env.DB.prepare(
    `SELECT m.*, s.id AS session_id, s.last_seen_at AS session_last_seen_at
       FROM sessions s JOIN members m ON m.id = s.member_id
      WHERE s.token_hash = ? AND s.expires_at > ?`
  ).bind(await hmacHex(env.SESSION_PEPPER, token), now).first();
  if (!row) return null;
  const { session_id: sessionId, session_last_seen_at: lastSeen, ...member } = row;
  const setCookies = [];
  if (Date.now() - Date.parse(lastSeen) > SLIDE_AFTER_MS) {
    await env.DB.prepare("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?")
      .bind(now, isoNow(SESSION_TTL_S * 1000), sessionId).run();
    setCookies.push(sessionCookie(token, url.hostname));
  }
  return { member, sessionId, setCookies };
}

// ---------- pure helpers (unit-tested) ----------

export function safeNext(next) {
  return typeof next === "string" && next.startsWith("/") && !next.startsWith("//") && !next.includes("\\")
    && next.length <= 512 && !/[\u0000-\u001f]/.test(next) ? next : DEFAULT_NEXT;
}

export function devLoginEnabled(env, url) {
  return env.DEV_AUTH === "1" && isLocalHost(url.hostname);
}

// Double-submit check: X-Czerka-CSRF must equal the cz_csrf cookie.
export function csrfOk(cookies, headerValue) {
  return safeEqual(cookies.cz_csrf, headerValue || "");
}

export const sessionCookie = (token, hostname) => serializeCookie("cz_session", token, { hostname, maxAge: SESSION_TTL_S });
export const csrfCookie = (value, hostname) => serializeCookie("cz_csrf", value, { hostname, maxAge: SESSION_TTL_S, httpOnly: false });
export const clearCookies = (hostname) => [
  serializeCookie("cz_session", "", { hostname, maxAge: 0 }),
  serializeCookie("cz_csrf", "", { hostname, maxAge: 0, httpOnly: false }),
];
const oauthCookie = (value, maxAge) => serializeCookie("cz_oauth", value, { maxAge, path: "/api/auth", domain: false });

function withCookies(res, cookies) {
  for (const c of cookies) res.headers.append("Set-Cookie", c);
  return res;
}

function redirect(location, cookies = []) {
  return withCookies(new Response(null, { status: 302, headers: { Location: location } }), cookies);
}

// ---------- sessions ----------

async function createSession(env, request, memberId) {
  const token = randomToken(32);
  const [, inserted] = await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE member_id = ? AND expires_at <= ?").bind(memberId, isoNow()),
    env.DB.prepare("INSERT INTO sessions (token_hash, member_id, user_agent, expires_at) VALUES (?, ?, ?, ?)")
      .bind(await hmacHex(env.SESSION_PEPPER, token), memberId,
        (request.headers.get("User-Agent") || "").slice(0, 200) || null, isoNow(SESSION_TTL_S * 1000)),
  ]);
  const host = new URL(request.url).hostname;
  return { sessionId: inserted.meta.last_row_id, cookies: [sessionCookie(token, host), csrfCookie(randomToken(32), host)] };
}

// ---------- Discord OAuth ----------

async function login(request, env) {
  const url = new URL(request.url);
  const next = safeNext(url.searchParams.get("next"));
  const state = randomToken(32);
  const authorize = new URL("https://discord.com/oauth2/authorize");
  authorize.search = new URLSearchParams({
    response_type: "code", client_id: env.DISCORD_CLIENT_ID, scope: "identify guilds.members.read",
    state, redirect_uri: `${env.API_URL}/api/auth/callback`, prompt: "none",
  }).toString();
  return redirect(authorize.toString(), [oauthCookie(`${state}.${encodeURIComponent(next)}`, 600)]);
}

async function discordJson(path, init) {
  const res = await fetch(`${DISCORD_API}${path}`, init);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Discord ${path.split("/")[1]} ${res.status}`);
  return res.json();
}

async function callback(request, env, _ctx, _viewer, _params, cookies) {
  const url = new URL(request.url);
  const fail = (code) => redirect(`${env.APP_URL}/network/?error=${code}`, [oauthCookie("", 0)]);

  const stored = cookies.cz_oauth || "";
  const dot = stored.indexOf(".");
  const state = url.searchParams.get("state") || "";
  if (dot < 1 || !safeEqual(stored.slice(0, dot), state)) return fail("state_mismatch");
  let next;
  try { next = safeNext(decodeURIComponent(stored.slice(dot + 1))); } catch { next = DEFAULT_NEXT; }
  const code = url.searchParams.get("code");
  if (url.searchParams.get("error") || !code || code.length > 256) return fail("access_denied");

  let user, guildMember;
  try {
    const tok = await discordJson("/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET,
        grant_type: "authorization_code", code, redirect_uri: `${env.API_URL}/api/auth/callback`,
      }),
    });
    if (!tok || typeof tok.access_token !== "string") return fail("access_denied");
    const auth = { headers: { Authorization: `Bearer ${tok.access_token}` } };
    user = await discordJson("/users/@me", auth);
    guildMember = await discordJson(`/users/@me/guilds/${env.DISCORD_GUILD_ID}/member`, auth); // null = not in guild
  } catch (err) {
    console.error("discord oauth failed:", err.message);
    return fail("discord_unavailable");
  }
  // Discord responses are untrusted: validate the fields we store.
  if (!user || typeof user.id !== "string" || !/^\d{5,25}$/.test(user.id) || typeof user.username !== "string") {
    return fail("discord_unavailable");
  }
  const roleIds = guildMember && Array.isArray(guildMember.roles) ? guildMember.roles.filter((r) => typeof r === "string") : null;
  const role = mapDiscordRoles(roleIds, env);
  const username = user.username.slice(0, 40);
  const displayName = (typeof user.global_name === "string" && user.global_name.trim() ? user.global_name.trim() : username).slice(0, 40);
  const avatar = typeof user.avatar === "string" && /^(a_)?[0-9a-f]{32}$/.test(user.avatar) ? user.avatar : null;
  const now = isoNow();

  const row = await env.DB.prepare(
    `INSERT INTO members (discord_id, discord_username, avatar_hash, display_name, role, roles_synced_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(discord_id) DO UPDATE SET discord_username = excluded.discord_username,
       avatar_hash = excluded.avatar_hash, role = excluded.role, roles_synced_at = excluded.roles_synced_at, updated_at = ?
     RETURNING id`
  ).bind(user.id, username, avatar, displayName, role, now, now).first();

  const { cookies: sessionCookies } = await createSession(env, request, row.id);
  return redirect(`${env.APP_URL}${next}`, [oauthCookie("", 0), ...sessionCookies]);
}

// ---------- session management ----------

async function logout(request, env, _ctx, viewer) {
  if (viewer.sessionId) await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(viewer.sessionId).run();
  return withCookies(noContent(), clearCookies(new URL(request.url).hostname));
}

async function logoutAll(request, env, _ctx, viewer) {
  await env.DB.prepare("DELETE FROM sessions WHERE member_id = ?").bind(viewer.member.id).run();
  return withCookies(noContent(), clearCookies(new URL(request.url).hostname));
}

async function listSessions(_request, env, _ctx, viewer) {
  const { results } = await env.DB.prepare(
    `SELECT id, user_agent, created_at, last_seen_at, expires_at FROM sessions
      WHERE member_id = ? AND expires_at > ? ORDER BY last_seen_at DESC, id DESC`
  ).bind(viewer.member.id, isoNow()).all();
  return json({
    data: results.map((s) => ({
      id: s.id, isCurrent: s.id === viewer.sessionId, userAgent: s.user_agent,
      createdAt: s.created_at, lastSeenAt: s.last_seen_at, expiresAt: s.expires_at,
    })),
  });
}

async function revokeSession(request, env, _ctx, viewer, params) {
  if (!/^\d{1,15}$/.test(params.id)) throw new HttpError(404, "NOT_FOUND", "Session not found.");
  const id = Number(params.id);
  const res = await env.DB.prepare("DELETE FROM sessions WHERE id = ? AND member_id = ?").bind(id, viewer.member.id).run();
  if (!res.meta.changes) throw new HttpError(404, "NOT_FOUND", "Session not found.");
  return id === viewer.sessionId ? withCookies(noContent(), clearCookies(new URL(request.url).hostname)) : noContent();
}

// ---------- dev login (localhost + DEV_AUTH=1 only) ----------

async function devLogin(request, env, ctx) {
  const url = new URL(request.url);
  if (!devLoginEnabled(env, url)) throw new HttpError(404, "NOT_FOUND", "Not found.");
  const body = await readJson(request);
  const details = {};
  for (const k of Object.keys(body)) if (k !== "role" && k !== "displayName") details[k] = "not_allowed";
  const role = body.role;
  if (!ROLES.includes(role) || role === "anonymous") details.role = role === undefined ? "required" : "invalid";
  let displayName = null;
  if (body.displayName !== undefined && body.displayName !== null) {
    displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
    if (!displayName) details.displayName = "invalid";
    else if (displayName.length > 40) details.displayName = "too_long";
  }
  if (Object.keys(details).length) throw new HttpError(422, "VALIDATION_ERROR", "Invalid dev login.", details);

  const now = isoNow();
  const fallbackName = `Dev ${role[0].toUpperCase()}${role.slice(1)}`;
  const member = await env.DB.prepare(
    `INSERT INTO members (discord_id, discord_username, display_name, role, roles_synced_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(discord_id) DO UPDATE SET role = excluded.role, roles_synced_at = excluded.roles_synced_at,
       display_name = COALESCE(?, members.display_name), updated_at = ?
     RETURNING *`
  ).bind(`dev-${role}`, `dev.${role}`, displayName || fallbackName, role, now, displayName, now).first();

  const { sessionId, cookies } = await createSession(env, request, member.id);
  // Respond with the GET /api/me body for the new session (members.js owns that shape).
  const me = memberRoutes.find((r) => r.method === "GET" && r.path === "/api/me");
  const meRes = await me.handler(new Request(url.origin + "/api/me"), env, ctx,
    { member, role: member.role, sessionId }, {});
  const res = new Response(meRes.body, meRes);
  return withCookies(res, cookies);
}

export const routes = [
  { method: "GET", path: "/api/auth/login", role: "anonymous", handler: login },
  { method: "GET", path: "/api/auth/callback", role: "anonymous", handler: callback },
  { method: "POST", path: "/api/auth/logout", role: "anonymous", handler: logout },
  { method: "POST", path: "/api/auth/logout-all", role: "guest", handler: logoutAll },
  { method: "GET", path: "/api/auth/sessions", role: "guest", handler: listSessions },
  { method: "DELETE", path: "/api/auth/sessions/:id", role: "guest", handler: revokeSession },
  { method: "POST", path: "/api/auth/dev-login", role: "anonymous", handler: devLogin },
];
