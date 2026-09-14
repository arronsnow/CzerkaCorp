/**
 * Czerka Corporation — Cloudflare Worker
 *
 *   /api/content      GET  public — the live site content
 *                     PUT  admin  — publish an edit
 *   /admin/login      POST      — password check, sets a signed session cookie
 *   /admin/logout     POST
 *   /admin/me         GET       — is this browser an admin?
 *   /auth/*           Discord OAuth for the member area
 *   /api/board        GET       — role-gated member threads
 *   everything else   static assets from ./public
 *
 * Secrets (never in wrangler.toml — use `wrangler secret put`):
 *   ADMIN_PASSWORD, SESSION_SECRET, DISCORD_CLIENT_SECRET
 */

const API = "https://discord.com/api/v10";
const ADMIN_HOURS = 6;
const MEMBER_HOURS = 8;
const enc = new TextEncoder();

/* ---------------- encoding ---------------- */
const b64url = buf => {
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const unb64url = str => {
  const bin = atob(str.replace(/-/g, "+").replace(/_/g, "/"));
  const a = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
  return a;
};

/* ---------------- signed cookies ---------------- */
const hmacKey = secret => crypto.subtle.importKey(
  "raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

async function sign(payload, secret) {
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(body));
  return `${body}.${b64url(sig)}`;
}
async function verify(token, secret) {
  if (!token || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  let ok = false;
  try { ok = await crypto.subtle.verify("HMAC", await hmacKey(secret), unb64url(sig), enc.encode(body)); }
  catch { return null; }
  if (!ok) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(unb64url(body)));
    return (!data.exp || Date.now() > data.exp) ? null : data;
  } catch { return null; }
}

/* ---------------- helpers ---------------- */
const readCookie = (req, name) => {
  const hit = (req.headers.get("Cookie") || "").split(";").map(s => s.trim())
    .find(s => s.startsWith(name + "="));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null;
};
const setCookie = (name, value, maxAge) =>
  `${name}=${encodeURIComponent(value)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;

const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
});

const idList = s => (s || "").split(",").map(x => x.trim()).filter(Boolean);

/** Compare without leaking length/position through timing. */
async function constantTimeEqual(a, b) {
  const key = await crypto.subtle.importKey("raw", crypto.getRandomValues(new Uint8Array(32)),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const [ha, hb] = await Promise.all([
    crypto.subtle.sign("HMAC", key, enc.encode(a)),
    crypto.subtle.sign("HMAC", key, enc.encode(b))
  ]);
  const x = new Uint8Array(ha), y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/* ================= admin ================= */

// crude in-memory throttle. Resets when the isolate recycles, which is fine —
// it exists to blunt scripted guessing, not to be a fortress.
const attempts = new Map();
function throttled(ip) {
  const now = Date.now();
  const rec = attempts.get(ip) || { n: 0, until: 0 };
  if (now < rec.until) return true;
  if (now - (rec.last || 0) > 60000) rec.n = 0;
  rec.n++; rec.last = now;
  if (rec.n > 8) { rec.until = now + 60000; rec.n = 0; attempts.set(ip, rec); return true; }
  attempts.set(ip, rec);
  return false;
}

async function adminLogin(req, env) {
  const ip = req.headers.get("CF-Connecting-IP") || "unknown";
  if (throttled(ip)) return json({ error: "rate_limited" }, 429);

  let body;
  try { body = await req.json(); } catch { return json({ error: "bad_request" }, 400); }

  if (!env.ADMIN_PASSWORD) return json({ error: "not_configured" }, 500);
  if (!await constantTimeEqual(String(body.password || ""), env.ADMIN_PASSWORD)) {
    return json({ error: "invalid" }, 401);
  }

  const token = await sign({ admin: true, exp: Date.now() + ADMIN_HOURS * 3600e3 }, env.SESSION_SECRET);
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Set-Cookie": setCookie("cz_admin", token, ADMIN_HOURS * 3600)
    }
  });
}

const isAdmin = (req, env) => verify(readCookie(req, "cz_admin"), env.SESSION_SECRET);

/* ================= content ================= */
async function getContent(env) {
  if (!env.CONTENT) return json({ content: {}, note: "KV not bound" });
  const raw = await env.CONTENT.get("site");
  return json({ content: raw ? JSON.parse(raw) : {} });
}

async function putContent(req, env) {
  if (!await isAdmin(req, env)) return json({ error: "unauthorised" }, 401);
  if (!env.CONTENT) return json({ error: "kv_not_bound" }, 500);

  let body;
  try { body = await req.json(); } catch { return json({ error: "bad_json" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "bad_shape" }, 400);

  const text = JSON.stringify(body);
  if (text.length > 400_000) return json({ error: "too_large" }, 413);

  // keep the previous version so a bad edit is one command from undone
  const prev = await env.CONTENT.get("site");
  if (prev) await env.CONTENT.put("site:previous", prev);
  await env.CONTENT.put("site", text);

  return json({ ok: true, bytes: text.length });
}

/* ================= discord oauth (member area) ================= */
async function login(env, url) {
  const state = crypto.randomUUID();
  const a = new URL("https://discord.com/oauth2/authorize");
  a.searchParams.set("client_id", env.DISCORD_CLIENT_ID);
  a.searchParams.set("redirect_uri", `${env.APP_URL}/auth/callback`);
  a.searchParams.set("response_type", "code");
  a.searchParams.set("scope", "identify guilds.members.read");
  a.searchParams.set("state", state);
  a.searchParams.set("prompt", "none");

  const next = url.searchParams.get("next");
  const safe = next && next.startsWith("/") && !next.startsWith("//") ? next : "/members.html";

  return new Response(null, {
    status: 302,
    headers: { Location: a.toString(), "Set-Cookie": setCookie("cz_state", `${state}|${safe}`, 600) }
  });
}

async function callback(req, env, url) {
  const bail = why => Response.redirect(`${env.APP_URL}/members.html?error=${why}`, 302);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const stored = readCookie(req, "cz_state");
  if (!code || !state || !stored || stored.split("|")[0] !== state) return bail("state");
  const next = stored.split("|")[1] || "/members.html";

  const tk = await fetch(`${API}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.DISCORD_CLIENT_ID,
      client_secret: env.DISCORD_CLIENT_SECRET,
      grant_type: "authorization_code",
      code, redirect_uri: `${env.APP_URL}/auth/callback`
    })
  });
  if (!tk.ok) return bail("token");
  const { access_token } = await tk.json();

  const mr = await fetch(`${API}/users/@me/guilds/${env.DISCORD_GUILD_ID}/member`,
    { headers: { Authorization: `Bearer ${access_token}` } });
  if (mr.status === 404) return bail("notinguild");
  if (!mr.ok) return bail("member");
  const member = await mr.json();

  const roles = member.roles || [];
  const officer = idList(env.OFFICER_ROLE_IDS).some(r => roles.includes(r));
  const isMem = idList(env.MEMBER_ROLE_IDS).some(r => roles.includes(r));

  const token = await sign({
    id: member.user?.id,
    name: member.nick || member.user?.global_name || member.user?.username,
    avatar: member.user?.avatar
      ? `https://cdn.discordapp.com/avatars/${member.user.id}/${member.user.avatar}.png?size=64` : null,
    tier: officer ? "officer" : isMem ? "member" : "recruit",
    exp: Date.now() + MEMBER_HOURS * 3600e3
  }, env.SESSION_SECRET);

  const h = new Headers({ Location: `${env.APP_URL}${next}` });
  h.append("Set-Cookie", setCookie("cz_session", token, MEMBER_HOURS * 3600));
  h.append("Set-Cookie", setCookie("cz_state", "", 0));
  return new Response(null, { status: 302, headers: h });
}

async function board(req, env) {
  const s = await verify(readCookie(req, "cz_session"), env.SESSION_SECRET);
  if (!s) return json({ error: "unauthenticated" }, 401);
  if (s.tier === "recruit") return json({ error: "forbidden" }, 403);

  let threads = [];
  if (env.CONTENT) {
    const raw = await env.CONTENT.get("memberboard");
    if (raw) threads = JSON.parse(raw);
  }
  if (!threads.length) {
    threads = [
      { title: "Vault inventory — Q3", who: "Mirei Sol", when: "2h ago", replies: 14 },
      { title: "Heroic rotation, next four weeks", who: "Dros Vann", when: "Yesterday", replies: 31 }
    ];
  }
  return json({ tier: s.tier, threads });
}

/* ================= router ================= */
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;
    const m = req.method;

    if (p === "/api/content" && m === "GET")  return getContent(env);
    if (p === "/api/content" && m === "PUT")  return putContent(req, env);

    if (p === "/admin/login" && m === "POST") return adminLogin(req, env);
    if (p === "/admin/logout") {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json", "Set-Cookie": setCookie("cz_admin", "", 0) }
      });
    }
    if (p === "/admin/me") return json({ admin: !!await isAdmin(req, env) });

    if (p === "/auth/login")    return login(env, url);
    if (p === "/auth/callback") return callback(req, env, url);
    if (p === "/auth/logout") {
      const h = new Headers({ Location: `${env.APP_URL}/` });
      h.append("Set-Cookie", setCookie("cz_session", "", 0));
      return new Response(null, { status: 302, headers: h });
    }
    if (p === "/auth/me") {
      const s = await verify(readCookie(req, "cz_session"), env.SESSION_SECRET);
      return s ? json({ authed: true, name: s.name, avatar: s.avatar, tier: s.tier })
               : json({ authed: false });
    }
    if (p === "/api/board") return board(req, env);

    return env.ASSETS ? env.ASSETS.fetch(req) : new Response("Not found", { status: 404 });
  }
};
