import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { safeNext, devLoginEnabled, csrfOk, requireRole, mapDiscordRoles, sessionCookie, csrfCookie } from "../src/auth.js";
import { parseCookies, serializeCookie, readJson } from "../src/lib/http.js";
import { match, compile } from "../src/lib/router.js";
import { hmacHex, safeEqual, randomToken } from "../src/lib/crypto.js";

const roleEnv = { DISCORD_ROLE_APPLICANT: "10", DISCORD_ROLE_MEMBER: "20, 21", DISCORD_ROLE_LEAD: "30", DISCORD_ROLE_DIRECTOR: "40" };
const fresh = new Date().toISOString();
const stale = new Date(Date.now() - 25 * 3600e3).toISOString();
const viewer = (role, synced = fresh) => ({ member: { id: 1, roles_synced_at: synced }, role, sessionId: 1 });
const code = (fn) => { try { fn(); return "ok"; } catch (e) { return e.code; } };

test("cookie parsing", () => {
  assert.deepEqual(parseCookies("a=1; cz_session=abc-_; b = x=y"), { a: "1", cz_session: "abc-_", b: "x=y" });
  assert.deepEqual(parseCookies(""), {});
  assert.deepEqual(parseCookies(null), {});
  assert.equal(parseCookies("a=1; a=2").a, "1");
});

test("cookie attributes: domain only on czerkacorp.org, csrf readable by JS", () => {
  const prod = sessionCookie("t", "api.czerkacorp.org");
  assert.match(prod, /HttpOnly/); assert.match(prod, /Secure/); assert.match(prod, /SameSite=Lax/);
  assert.match(prod, /Domain=\.czerkacorp\.org/); assert.match(prod, /Max-Age=2592000/);
  assert.doesNotMatch(sessionCookie("t", "localhost"), /Domain/);
  assert.doesNotMatch(csrfCookie("c", "localhost"), /HttpOnly/);
  assert.doesNotMatch(serializeCookie("x", "1", { hostname: "evilczerkacorp.org" }), /Domain/);
});

test("csrf double-submit check", () => {
  assert.equal(csrfOk({ cz_csrf: "abc" }, "abc"), true);
  assert.equal(csrfOk({ cz_csrf: "abc" }, "abd"), false);
  assert.equal(csrfOk({ cz_csrf: "abc" }, null), false);
  assert.equal(csrfOk({}, ""), false);
  assert.equal(csrfOk({}, undefined), false);
  assert.equal(safeEqual("a", "ab"), false);
});

test("discord role mapping: highest wins, defaults to guest", () => {
  assert.equal(mapDiscordRoles(["10", "30"], roleEnv), "lead");
  assert.equal(mapDiscordRoles(["21"], roleEnv), "member");
  assert.equal(mapDiscordRoles(["40", "10"], roleEnv), "director");
  assert.equal(mapDiscordRoles(["99"], roleEnv), "guest");
  assert.equal(mapDiscordRoles(null, roleEnv), "guest");
  assert.equal(mapDiscordRoles([""], { DISCORD_ROLE_MEMBER: "" }), "guest");
});

test("requireRole: ladder, unauthenticated, reauth for lead/director", () => {
  assert.equal(code(() => requireRole({ member: null, role: "anonymous" }, "anonymous")), "ok");
  assert.equal(code(() => requireRole({ member: null, role: "anonymous" }, "guest")), "UNAUTHENTICATED");
  assert.equal(code(() => requireRole(viewer("guest"), "member")), "FORBIDDEN");
  assert.equal(code(() => requireRole(viewer("director"), "member")), "ok");
  assert.equal(code(() => requireRole(viewer("member", stale), "member")), "ok");
  assert.equal(code(() => requireRole(viewer("lead", stale), "lead")), "REAUTH_REQUIRED");
  assert.equal(code(() => requireRole(viewer("director"), "director")), "ok");
});

test("dev-login guard needs DEV_AUTH=1 and a localhost host", () => {
  assert.equal(devLoginEnabled({ DEV_AUTH: "1" }, new URL("http://localhost:8788/x")), true);
  assert.equal(devLoginEnabled({ DEV_AUTH: "1" }, new URL("http://127.0.0.1/x")), true);
  assert.equal(devLoginEnabled({ DEV_AUTH: "1" }, new URL("https://api.czerkacorp.org/x")), false);
  assert.equal(devLoginEnabled({ DEV_AUTH: "1" }, new URL("http://localhost.evil.com/x")), false);
  assert.equal(devLoginEnabled({ DEV_AUTH: "true" }, new URL("http://localhost/x")), false);
  assert.equal(devLoginEnabled({}, new URL("http://localhost/x")), false);
});

test("safeNext rejects open redirects", () => {
  assert.equal(safeNext("/dossier.html?id=3"), "/dossier.html?id=3");
  for (const bad of ["//evil.com", "https://evil.com", "/\\evil.com", "evil", "", null, "/a\nb"]) {
    assert.equal(safeNext(bad), "/network/dashboard.html");
  }
});

test("router matching", () => {
  const routes = [{ method: "GET", path: "/api/dossiers/:id" }, { method: "DELETE", path: "/api/me/characters/:id" }];
  assert.deepEqual(match(routes, "GET", "/api/dossiers/42").params, { id: "42" });
  assert.equal(match(routes, "HEAD", "/api/dossiers/42").route, routes[0]);
  assert.equal(match(routes, "POST", "/api/dossiers/42"), null);
  assert.equal(match(routes, "GET", "/api/dossiers/42/x"), null);
  assert.equal(match(routes, "GET", "/api/dossiers/"), null);
  assert.equal(compile("/api/a.b").re.test("/api/axb"), false);
});

test("token hashing needs a real pepper; tokens are 32-byte base64url", async () => {
  await assert.rejects(hmacHex("short", "x"));
  const h = await hmacHex("p".repeat(32), "token");
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.notEqual(h, await hmacHex("q".repeat(32), "token"));
  assert.match(randomToken(32), /^[A-Za-z0-9_-]{43}$/);
});

// ---- whole-worker behaviour that needs no session ----

const env = {
  CORS_ORIGINS: "https://czerkacorp.org,https://www.czerkacorp.org",
  DB: { prepare: () => ({ first: async () => ({ 1: 1 }) }) },
};
const call = (url, init) => worker.fetch(new Request(url, init), env, {});

test("health + security headers", async () => {
  const res = await call("https://api.czerkacorp.org/api/health");
  assert.equal(res.status, 200);
  assert.equal((await res.json()).ok, true);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
  assert.match(res.headers.get("Content-Type"), /application\/json/);
});

test("CORS allowlist with credentials, never *", async () => {
  const ok = await call("https://api.czerkacorp.org/api/me", { method: "OPTIONS", headers: { Origin: "https://czerkacorp.org" } });
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get("Access-Control-Allow-Origin"), "https://czerkacorp.org");
  assert.equal(ok.headers.get("Access-Control-Allow-Credentials"), "true");
  assert.match(ok.headers.get("Access-Control-Allow-Headers"), /X-Czerka-CSRF/);
  const bad = await call("https://api.czerkacorp.org/api/me", { method: "OPTIONS", headers: { Origin: "https://evil.example" } });
  assert.equal(bad.headers.get("Access-Control-Allow-Origin"), null);
});

test("non-GET without CSRF → 403; unknown → 404; oversize → 413", async () => {
  let res = await call("https://api.czerkacorp.org/api/auth/logout", { method: "POST" });
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error.code, "CSRF_FAILED");
  res = await call("https://api.czerkacorp.org/api/nope");
  assert.equal(res.status, 404);
  assert.deepEqual(Object.keys((await res.json()).error), ["code", "message"]);
  res = await call("https://api.czerkacorp.org/index.html");
  assert.equal(res.status, 404);
  res = await call("https://api.czerkacorp.org/api/applications", { method: "POST", headers: { "Content-Length": "20000" }, body: "x".repeat(20000) });
  assert.equal(res.status, 413);
});

test("readJson stops a streamed body without Content-Length at 16 KB", async () => {
  let pulled = 0, cancelled = false;
  const body = new ReadableStream({
    pull(c) { pulled++; c.enqueue(new Uint8Array(4096).fill(32)); }, // endless whitespace
    cancel() { cancelled = true; },
  });
  const req = new Request("https://x/", { method: "POST", body, duplex: "half" });
  await assert.rejects(readJson(req), (e) => e.status === 413);
  assert.ok(cancelled && pulled <= 6);
  assert.deepEqual(await readJson(new Request("https://x/", { method: "POST", body: '{"a":"é"}' })), { a: "é" });
});

test("dev-login is 404 on production hosts even with DEV_AUTH=1", async () => {
  const res = await worker.fetch(new Request("https://api.czerkacorp.org/api/auth/dev-login", {
    method: "POST", headers: { Cookie: "cz_csrf=abc", "X-Czerka-CSRF": "abc" }, body: '{"role":"director"}',
  }), { ...env, DEV_AUTH: "1" }, {});
  assert.equal(res.status, 404);
});

test("health advertises dev login only where dev-login works", async () => {
  const dev = { ...env, DEV_AUTH: "1" };
  assert.equal((await (await worker.fetch(new Request("http://localhost:8788/api/health"), dev, {})).json()).devLogin, true);
  assert.equal("devLogin" in await (await worker.fetch(new Request("https://api.czerkacorp.org/api/health"), dev, {})).json(), false);
  assert.equal("devLogin" in await (await worker.fetch(new Request("http://localhost:8788/api/health"), env, {})).json(), false);
});

test("GET /api/me issues a csrf cookie; signed-out guest route → 401", async () => {
  const me = await call("http://localhost:8788/api/me");
  assert.match(me.headers.get("Set-Cookie") || "", /cz_csrf=/);
  const s = await call("http://localhost:8788/api/auth/sessions");
  assert.equal(s.status, 401);
});

test("login redirects to Discord with exact scopes and a state cookie", async () => {
  const res = await worker.fetch(new Request("https://api.czerkacorp.org/api/auth/login?next=//evil.com"),
    { ...env, DISCORD_CLIENT_ID: "123", API_URL: "https://api.czerkacorp.org" }, {});
  assert.equal(res.status, 302);
  const loc = new URL(res.headers.get("Location"));
  assert.equal(loc.origin, "https://discord.com");
  assert.equal(loc.searchParams.get("scope"), "identify guilds.members.read");
  assert.equal(loc.searchParams.get("redirect_uri"), "https://api.czerkacorp.org/api/auth/callback");
  const cookie = res.headers.get("Set-Cookie");
  assert.match(cookie, new RegExp(`cz_oauth=${loc.searchParams.get("state")}\\.%2Fnetwork%2Fdashboard\\.html`));
  assert.match(cookie, /Path=\/api\/auth/); assert.match(cookie, /HttpOnly/);
});

test("callback with mismatched state redirects, never JSON", async () => {
  const res = await worker.fetch(new Request("https://api.czerkacorp.org/api/auth/callback?code=x&state=bad", {
    headers: { Cookie: "cz_oauth=good.%2F" },
  }), { ...env, APP_URL: "https://czerkacorp.org" }, {});
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("Location"), "https://czerkacorp.org/network/?error=state_mismatch");
});
