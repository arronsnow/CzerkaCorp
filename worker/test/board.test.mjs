import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../src/index.js";
import { hmacHex } from "../src/lib/crypto.js";
import { validateApplication, validateDecision, planRoleGrant, decisionMessages } from "../src/routes/board.js";

const valid = {
  applicantName: "Rook Tallin", discordHandle: "rook.tallin", characterName: "Rook Tallin", species: "Zabrak",
  professions: [{ name: "Commando", tier: null, note: null }], faction: "neutral", game: "swg", server: "restoration",
  primaryDivision: "security", otherDivisions: ["acquisitions"], availability: ["weekend_evenings"],
  experience: "returning_veteran", timezone: "America/Chicago", about: null, website: "",
};

// ---------- pure rules ----------

test("application validation: required, enums, lengths, unknown fields", () => {
  assert.deepEqual(validateApplication(valid).details, {});
  assert.deepEqual(validateApplication({}).details, {
    applicantName: "required", characterName: "required", faction: "required", primaryDivision: "required", experience: "required",
  });
  const bad = validateApplication({
    ...valid, applicantName: "x".repeat(41), faction: "sith", game: "SWG!", otherDivisions: ["security"],
    availability: ["always"], timezone: "Mars/Olympus", professions: [{ name: "A", tier: "god" }], discordId: "123",
  }).details;
  assert.deepEqual(bad, {
    applicantName: "too_long", faction: "invalid", game: "invalid", otherDivisions: "invalid", availability: "invalid",
    timezone: "invalid", professions: "invalid", discordId: "not_allowed",
  });
  const d = validateApplication({ applicantName: " A ", characterName: "B", faction: "rebel", primaryDivision: "logistics", experience: "brand_new" });
  assert.deepEqual(d.details, {});
  assert.equal(d.value.applicantName, "A");
  assert.equal(d.value.game, "swg");
  assert.deepEqual(d.value.otherDivisions, []);
});

test("decision validation: approve needs rank; options only apply to approve", () => {
  assert.deepEqual(validateDecision({ decision: "approve" }).details, { startingRank: "required" });
  assert.deepEqual(validateDecision({ decision: "maybe" }).details, { decision: "invalid" });
  assert.deepEqual(validateDecision({ decision: "decline", grantRoles: "yes", sneaky: 1 }).details, { grantRoles: "invalid", sneaky: "not_allowed" });
  const ok = validateDecision({ decision: "approve", startingRank: "associate" });
  assert.equal(ok.value.mentorId, undefined); // → default to the division lead
  assert.equal(ok.value.grantRoles, false);
  assert.equal(ok.value.welcome, false);
  const dec = validateDecision({ decision: "decline", grantRoles: true, createDossier: true, mentorId: 3 });
  assert.equal(dec.value.grantRoles, false);
  assert.equal(dec.value.createDossier, false);
  assert.equal(dec.value.mentorId, null);
});

test("role grant allowlist: only APPROVE_ROLE_IDS, at most two", () => {
  const env = {
    APPROVE_ROLE_IDS: "111111, 222222", DISCORD_ROLE_MEMBER: "111111,999999",
    DISCORD_DIVISION_ROLES: "security:222222,logistics:333333",
  };
  assert.deepEqual(planRoleGrant(env, "security"), { grant: [{ label: "member", id: "111111" }, { label: "security", id: "222222" }], refused: [] });
  assert.deepEqual(planRoleGrant(env, "logistics"), { grant: [{ label: "member", id: "111111" }], refused: ["logistics"] });
  assert.deepEqual(planRoleGrant(env, "prospecting").grant.map((g) => g.label), ["member"]);
  // Director role sneaked into the member var is not in the allowlist → refused.
  assert.deepEqual(planRoleGrant({ ...env, DISCORD_ROLE_MEMBER: "999999" }, "security").refused, ["member"]);
  // More than two allow-listed ids is a misconfiguration: grant nothing.
  assert.deepEqual(planRoleGrant({ ...env, APPROVE_ROLE_IDS: "111111,222222,333333" }, "security").grant, []);
  assert.deepEqual(planRoleGrant({}, "security"), { grant: [], refused: [] });
});

test("decision messages: DM preview always, welcome only when asked", () => {
  const app = { applicant_name: "Rook", primary_division: "frontier_ops" };
  const m = decisionMessages(app, "approve", { rank: "senior_associate", mentorName: "Tavek Dorn", appUrl: "https://czerkacorp.org" });
  assert.match(m.dm, /Senior Associate, Frontier Ops division/);
  assert.match(m.dm, /Tavek Dorn/);
  assert.match(m.dm, /https:\/\/czerkacorp\.org\/network\//);
  assert.equal(m.welcome, null);
  assert.match(decisionMessages(app, "approve", { rank: "associate", welcome: true }).welcome, /Please welcome Rook/);
  assert.equal(decisionMessages(app, "decline", { welcome: true }).welcome, null);
});

// ---------- handlers against the real schema (node:sqlite as a D1 stand-in) ----------

let DatabaseSync;
try { ({ DatabaseSync } = await import("node:sqlite")); } catch { /* skipped below */ }
const skip = DatabaseSync ? false : "node:sqlite unavailable";
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const PEPPER = "p".repeat(32);
const BOT_TOKEN = "bot-secret-token-value";

function d1(db) {
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => { const r = db.prepare(sql).run(...args); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
    sql,
  });
  return {
    prepare: (sql) => stmt(sql),
    batch: async (list) => {
      const out = [];
      for (const s of list) out.push(/^\s*SELECT|RETURNING/i.test(s.sql) ? await s.all() : await s.run());
      return out;
    },
  };
}

async function setup(extraEnv = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(read("../migrations/0001_init.sql"));
  db.exec(read("../seed.dev.sql"));
  const env = {
    DB: d1(db), SESSION_PEPPER: PEPPER, APP_URL: "http://localhost:8788", DISCORD_GUILD_ID: "5000000",
    DISCORD_BOT_TOKEN: BOT_TOKEN, APPROVE_ROLE_IDS: "700001,700002", DISCORD_ROLE_MEMBER: "700001",
    DISCORD_DIVISION_ROLES: "security:700002", ...extraEnv,
  };
  const as = async (memberId) => {
    const token = `tok-${memberId}-${Math.random()}`;
    db.prepare("UPDATE members SET roles_synced_at = ? WHERE id = ?").run(new Date().toISOString(), memberId);
    db.prepare("INSERT INTO sessions (token_hash, member_id, expires_at) VALUES (?, ?, '2999-01-01T00:00:00Z')")
      .run(await hmacHex(PEPPER, token), memberId);
    return { Cookie: `cz_session=${token}; cz_csrf=c`, "X-Czerka-CSRF": "c" };
  };
  const anon = { Cookie: "cz_csrf=c", "X-Czerka-CSRF": "c" };
  const call = (path, { headers = anon, method = "GET", body } = {}) => worker.fetch(new Request(`http://localhost:8788${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  }), env, {});
  return { db, env, as, call, anon };
}

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
function mockDiscord(statusFor) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(null, { status: statusFor(String(url)) });
  };
  return calls;
}

test("POST /api/applications: stores, honeypot stores nothing, rate limit per IP", { skip }, async () => {
  const { call, db } = await setup();
  const count = () => db.prepare("SELECT COUNT(*) AS n FROM applications").get().n;
  const before = count();
  let res = await call("/api/applications", { method: "POST", body: { ...valid, website: "http://spam" } });
  assert.equal(res.status, 201);
  assert.equal(count(), before);

  res = await call("/api/applications", { method: "POST", body: { ...valid, faction: "sith" } });
  assert.equal(res.status, 422);
  assert.equal((await res.json()).error.details.faction, "invalid");

  for (let i = 0; i < 3; i++) {
    res = await call("/api/applications", { method: "POST", body: valid });
    assert.equal(res.status, 201);
  }
  const row = db.prepare("SELECT * FROM applications ORDER BY id DESC LIMIT 1").get();
  assert.equal(row.discord_id, null);
  assert.match(row.ip_hash, /^[0-9a-f]{64}$/);
  res = await call("/api/applications", { method: "POST", body: valid });
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers.get("Retry-After")) > 0);
});

test("POST /api/applications with a session: discord id from session, one open application", { skip }, async () => {
  const { call, as, db } = await setup();
  db.prepare("INSERT INTO members (id, discord_id, discord_username, display_name, role) VALUES (9, '123456789', 'g', 'Guest', 'guest')").run();
  const h = await as(9);
  let res = await call("/api/applications", { method: "POST", headers: h, body: valid });
  assert.equal(res.status, 201);
  const { id } = await res.json();
  assert.equal(db.prepare("SELECT discord_id FROM applications WHERE id = ?").get(id).discord_id, "123456789");
  res = await call("/api/applications", { method: "POST", headers: h, body: valid });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error.code, "APPLICATION_OPEN");
});

test("board queue is director-only and lists open applications with mentors", { skip }, async () => {
  const { call, as } = await setup();
  assert.equal((await call("/api/board/applications", { headers: await as(2) })).status, 403);
  const res = await call("/api/board/applications", { headers: await as(1) });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.data.length, 1);
  assert.equal(body.data[0].applicantName, "Kael Ostrin");
  assert.equal(body.data[0].hasDiscordId, false);
  assert.deepEqual(body.counts, { open: 1, approved: 0, declined: 0 });
  assert.deepEqual(body.mentors.map((m) => m.id), [1, 2]);
  assert.equal(body.pagination.totalItems, 1);
  assert.equal((await call("/api/board/applications?status=weird", { headers: await as(1) })).status, 400);
});

async function submitWithDiscord(ctx, discordId = "123456789") {
  ctx.db.prepare("INSERT INTO members (id, discord_id, discord_username, display_name, role) VALUES (9, ?, 'rook', 'Rook', 'guest')").run(discordId);
  const res = await ctx.call("/api/applications", { method: "POST", headers: await ctx.as(9), body: valid });
  return (await res.json()).id;
}

test("approve: default mentor = division lead, dossier, allow-listed roles, audit, DM preview", { skip }, async () => {
  const ctx = await setup();
  const { call, as, db } = ctx;
  const id = await submitWithDiscord(ctx);
  const calls = mockDiscord(() => 204);
  const res = await call(`/api/board/applications/${id}/decision`, {
    method: "POST", headers: await as(1),
    body: { decision: "approve", startingRank: "associate", grantRoles: true, createDossier: true },
  });
  assert.equal(res.status, 200);
  const out = await res.json();
  assert.equal(out.application.status, "approved");
  assert.equal(out.application.mentor.id, 2); // Tavek Dorn leads security
  assert.equal(out.dossier.status, "exists"); // member 9 already signed in
  assert.deepEqual(out.roleGrant, { status: "granted", roles: ["member", "security"], reason: null });
  assert.match(out.messages.dm, /Associate, Security division/);
  assert.equal(out.messages.welcome, null);
  assert.deepEqual(calls.map((c) => c.url), [
    "https://discord.com/api/v10/guilds/5000000/members/123456789/roles/700001",
    "https://discord.com/api/v10/guilds/5000000/members/123456789/roles/700002",
  ]);
  assert.equal(calls[0].init.method, "PUT");
  const m = db.prepare("SELECT rank, mentor_member_id, joined_at FROM members WHERE id = 9").get();
  assert.equal(m.rank, "associate");
  assert.equal(m.mentor_member_id, 2);
  assert.ok(m.joined_at);
  // The applicant signed in first, so the dossier existed; the form character is still added as primary.
  assert.deepEqual({ ...db.prepare("SELECT name, is_primary FROM characters WHERE member_id = 9").get() }, { name: "Rook Tallin", is_primary: 1 });
  assert.equal(db.prepare("SELECT ip_hash FROM applications WHERE id = ?").get(id).ip_hash, null);

  const audit = db.prepare("SELECT action, actor_member_id, target_id, detail FROM audit_log WHERE id > 1 ORDER BY id").all();
  assert.deepEqual(audit.map((a) => a.action), ["application.approve", "dossier.create", "discord.role_grant"]);
  const decision = JSON.parse(audit[0].detail);
  assert.equal(audit[0].actor_member_id, 1);
  assert.equal(decision.before.status, "new");
  assert.equal(decision.after.status, "approved");
  assert.ok(!JSON.stringify(audit).includes(BOT_TOKEN));
  assert.ok(!JSON.stringify(out).includes(BOT_TOKEN));

  // Second decision on the same application → 409.
  const again = await call(`/api/board/applications/${id}/decision`, { method: "POST", headers: await as(1), body: { decision: "decline" } });
  assert.equal(again.status, 409);
  assert.equal((await again.json()).error.code, "ALREADY_DECIDED");
});

test("approve creates a new dossier with primary character when the applicant never signed in", { skip }, async () => {
  const ctx = await setup();
  const { call, as, db } = ctx;
  const id = await submitWithDiscord(ctx);
  db.prepare("UPDATE applications SET discord_id = '222333444' WHERE id = ?").run(id); // pretend a different account
  const res = await call(`/api/board/applications/${id}/decision`, {
    method: "POST", headers: await as(1),
    body: { decision: "approve", startingRank: "associate", mentorId: null, createDossier: true, welcome: true },
  });
  const out = await res.json();
  assert.equal(out.dossier.status, "created");
  assert.equal(out.application.mentor, null);
  assert.equal(out.roleGrant.status, "skipped");
  assert.match(out.messages.welcome, /Please welcome Rook Tallin/);
  const ch = db.prepare("SELECT name, is_primary FROM characters WHERE member_id = ?").get(out.dossier.memberId);
  assert.equal(ch.name, "Rook Tallin");
  assert.equal(ch.is_primary, 1);
});

test("approve keeps an existing member's characters and primary selection", { skip }, async () => {
  const ctx = await setup();
  const { call, as, db } = ctx;
  const id = await submitWithDiscord(ctx);
  db.prepare("INSERT INTO characters (member_id, game, server, name, is_primary) VALUES (9, 'swg-restoration', 'Restoration III', 'Old Main', 1)").run();
  const res = await call(`/api/board/applications/${id}/decision`, {
    method: "POST", headers: await as(1), body: { decision: "approve", startingRank: "associate", createDossier: true },
  });
  assert.equal(res.status, 200);
  const rows = db.prepare("SELECT name, is_primary FROM characters WHERE member_id = 9 ORDER BY id").all().map((r) => ({ ...r }));
  assert.deepEqual(rows, [{ name: "Old Main", is_primary: 1 }, { name: "Rook Tallin", is_primary: 0 }]);
});

test("Discord failure keeps the decision and audits role_grant_failed", { skip }, async () => {
  const ctx = await setup();
  const { call, as, db } = ctx;
  const id = await submitWithDiscord(ctx);
  mockDiscord(() => 500);
  const res = await call(`/api/board/applications/${id}/decision`, {
    method: "POST", headers: await as(1), body: { decision: "approve", startingRank: "associate", grantRoles: true },
  });
  assert.equal(res.status, 200);
  const out = await res.json();
  assert.equal(out.application.status, "approved");
  assert.deepEqual(out.roleGrant, { status: "failed", roles: [], reason: "DISCORD_ERROR" });
  const row = db.prepare("SELECT detail FROM audit_log WHERE action = 'discord.role_grant'").get();
  assert.equal(JSON.parse(row.detail).status, "role_grant_failed");
});

test("decision validation at the route: rank required, mentor must be lead/director, decline works without discord", { skip }, async () => {
  const { call, as, db } = await setup();
  const h = await as(1);
  let res = await call("/api/board/applications/1/decision", { method: "POST", headers: h, body: { decision: "approve" } });
  assert.equal(res.status, 422);
  res = await call("/api/board/applications/1/decision", { method: "POST", headers: h, body: { decision: "approve", startingRank: "associate", mentorId: 3 } });
  assert.equal((await res.json()).error.details.mentorId, "invalid");
  res = await call("/api/board/applications/1/decision", { method: "POST", headers: h, body: { decision: "needs_reply", note: "Which server?" } });
  assert.equal((await res.json()).application.status, "needs_reply");
  res = await call("/api/board/applications/1/decision", { method: "POST", headers: h, body: { decision: "decline" } });
  const out = await res.json();
  assert.equal(out.application.status, "declined");
  assert.equal(out.application.decidedBy.id, 1);
  assert.match(out.messages.dm, /cannot offer you a contract/);
  assert.equal((await call("/api/board/applications/999/decision", { method: "POST", headers: h, body: { decision: "decline" } })).status, 404);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE target_type = 'application' AND target_id = '1'").get().n, 2);
});
