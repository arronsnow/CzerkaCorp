// Members routes: pure validation/privacy helpers, plus handlers against migration + dev seed in in-memory SQLite.
// Run: node --test "worker/test/*.test.mjs"   (handler tests need node:sqlite, Node 22.5+)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  routes, validateDossier, validateCharacter, validatePrivacy, parseDirectoryQuery, privacyFromRows,
  viewerLevel, canSee, filterDossier, completeness, DEFAULT_PRIVACY, HIDDEN,
} from "../src/routes/members.js";

const err = (fn) => { try { fn(); return null; } catch (e) { return { status: e.status, code: e.code, details: e.details }; } };
const anon = { member: null, role: "anonymous", sessionId: null };
const as = (id, role) => ({ member: { id, discord_id: `x-${id}` }, role, sessionId: 1 });

// ---------- pure ----------

test("validateDossier: limits, enums, not_allowed fields, divisions exclude primary", () => {
  assert.deepEqual(err(() => validateDossier({ rank: "director", joinedAt: "x" })).details, { rank: "not_allowed", joinedAt: "not_allowed" });
  assert.equal(err(() => validateDossier({ displayName: "x".repeat(41) })).details.displayName, "too_long");
  assert.equal(err(() => validateDossier({ displayName: "  " })).details.displayName, "required");
  assert.equal(err(() => validateDossier({ biography: "x".repeat(2001) })).details.biography, "too_long");
  assert.equal(err(() => validateDossier({ timezone: "Mars/Olympus" })).details.timezone, "invalid");
  assert.equal(err(() => validateDossier({ primaryDivision: "sith" })).details.primaryDivision, "invalid");
  assert.equal(err(() => validateDossier({ activities: Array(11).fill("a") })).details.activities, "too_long");
  assert.equal(err(() => validateDossier({ activities: ["x".repeat(31)] })).details.activities, "too_long");
  assert.equal(err(() => validateDossier({ isListed: "yes" })).details.isListed, "invalid");
  assert.equal(err(() => validateDossier({ displayName: "a\u0000b" })).details.displayName, "invalid");
  assert.equal(err(() => validateDossier({ isListed: 1 })).status, 422);

  assert.deepEqual(validateDossier({ displayName: " Vessa ", timezone: "America/New_York", isListed: false, biography: "" }),
    { display_name: "Vessa", timezone: "America/New_York", is_listed: 0, biography: null });
  assert.deepEqual(validateDossier({ primaryDivision: "security", divisions: ["security", "logistics", "logistics"] }),
    { primary_division: "security", divisions: '["logistics"]' });
  // Changing only the primary drops it from the stored additional divisions.
  assert.deepEqual(validateDossier({ primaryDivision: "logistics" }, { primary_division: "security", divisions: '["logistics","prospecting"]' }),
    { primary_division: "logistics", divisions: '["prospecting"]' });
});

test("validateCharacter: required on POST, partial on PUT, professions shape", () => {
  assert.deepEqual(err(() => validateCharacter({})).details, { game: "required", server: "required", name: "required", faction: "required" });
  assert.deepEqual(validateCharacter({}, { partial: true }), {});
  const ok = validateCharacter({ game: "SWG", server: "restoration", name: " Vessa ", faction: "neutral",
    professions: [{ name: "Weaponsmith", tier: "master" }], isPrimary: true });
  assert.deepEqual(ok, { game: "swg", server: "restoration", name: "Vessa", faction: "neutral",
    professions: '[{"name":"Weaponsmith","tier":"master","note":null}]', is_primary: 1 });
  const d = (body) => err(() => validateCharacter(body, { partial: true })).details;
  assert.equal(d({ game: "s w g" }).game, "invalid");
  assert.equal(d({ name: "x".repeat(41) }).name, "too_long");
  assert.equal(d({ name: null }).name, "invalid");
  assert.equal(d({ faction: "sith" }).faction, "invalid");
  assert.equal(d({ factionStatus: "maybe" }).factionStatus, "invalid");
  assert.equal(d({ professions: Array(9).fill({ name: "a" }) }).professions, "too_long");
  assert.equal(d({ professions: [{ name: "a", tier: "god" }] }).professions, "invalid");
  assert.equal(d({ professions: [{ name: "a", evil: 1 }] }).professions, "not_allowed");
  assert.equal(d({ biography: "x".repeat(601) }).biography, "too_long");
  assert.equal(d({ id: 4, createdAt: "x" }).id, "not_allowed");
});

test("validatePrivacy: per-field public|members|hidden only", () => {
  assert.deepEqual(validatePrivacy({ biography: "hidden", serviceRecord: "public" }), { biography: "hidden", serviceRecord: "public" });
  assert.deepEqual(err(() => validatePrivacy({ biography: "friends", email: "public" })).details, { biography: "invalid", email: "not_allowed" });
});

test("parseDirectoryQuery: bounds and enums", () => {
  const p = (qs) => parseDirectoryQuery(new URL(`http://localhost/api/directory?${qs}`));
  assert.equal(err(() => p("q=a")).code, "BAD_REQUEST");
  assert.equal(err(() => p("q=" + "a".repeat(41))).code, "BAD_REQUEST");
  assert.equal(err(() => p("division=sith")).code, "BAD_REQUEST");
  assert.equal(err(() => p("faction=sith")).code, "BAD_REQUEST");
  assert.equal(err(() => p("pageSize=500")).code, "BAD_REQUEST");
  const f = p("q=ve&game=swg&page=2&pageSize=10");
  assert.equal(f.q, "ve"); assert.equal(f.game, "swg"); assert.equal(f.offset, 10);
});

test("privacy levels: owner sees all, members see members+public, guests public only", () => {
  assert.equal(viewerLevel(as(3, "guest"), 3), "owner");
  assert.equal(viewerLevel(as(1, "member"), 3), "members");
  assert.equal(viewerLevel(as(1, "applicant"), 3), "public");
  assert.equal(viewerLevel(anon, 3), "public");
  assert.equal(canSee("members", "public"), false);
  assert.equal(canSee("members", "members"), true);
  assert.equal(canSee("hidden", "members"), false);
  assert.equal(canSee("hidden", "owner"), true);
  assert.deepEqual(privacyFromRows([{ field: "service_record", visibility: "hidden" }, { field: "bogus", visibility: "public" }]),
    { ...DEFAULT_PRIVACY, serviceRecord: "hidden" });
});

test("filterDossier: withheld fields become {hidden:true} and are listed; directors see discord/timezone", () => {
  const full = {
    member: { id: 9, displayName: "X", primaryCharacter: { name: "X" }, discordUsername: "x.d", timezone: "UTC", biography: "bio" },
    characters: [{ id: 1 }], serviceRecord: [{ id: 2 }], stats: { opsAttended: 1 },
    privacy: { ...DEFAULT_PRIVACY, biography: "hidden", characters: "members" },
  };
  const g = filterDossier(full, anon);
  assert.deepEqual(g.member.biography, HIDDEN);
  assert.deepEqual(g.member.discordUsername, HIDDEN);
  assert.deepEqual(g.member.primaryCharacter, HIDDEN);
  assert.deepEqual(g.characters, HIDDEN);
  assert.deepEqual(g.stats, HIDDEN);
  assert.deepEqual(g.hiddenFields.sort(), ["biography", "characters", "discord", "serviceRecord", "timezone"]);
  const m = filterDossier(full, as(1, "member"));
  assert.deepEqual(m.hiddenFields, ["biography"]);
  assert.deepEqual(m.characters, [{ id: 1 }]);
  const dir = filterDossier({ ...full, privacy: { ...DEFAULT_PRIVACY, discord: "hidden", timezone: "hidden" } }, as(1, "director"));
  assert.equal(dir.member.discordUsername, "x.d"); assert.equal(dir.member.timezone, "UTC");
  const own = filterDossier(full, as(9, "guest"));
  assert.deepEqual(own.hiddenFields, []); assert.equal(own.isOwner, true);
});

test("completeness: 7 checks", () => {
  const member = { primaryDivision: null, biography: null, timezone: null, activities: [] };
  assert.deepEqual(completeness(member, []), { percent: 0, missing: ["primaryCharacter", "primaryDivision", "biography", "timezone", "activities", "altCharacters", "primaryProfession"] });
  const c = [{ isPrimary: true, professions: [{ name: "a" }] }, { isPrimary: false, professions: [] }];
  assert.equal(completeness({ ...member, timezone: "UTC" }, c).percent, 57);
});

// ---------- handlers over SQLite ----------

let DatabaseSync;
try { ({ DatabaseSync } = await import("node:sqlite")); } catch { /* skipped below */ }
const skip = DatabaseSync ? false : `node:sqlite unavailable in Node ${process.version}`;
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

// Minimal D1 shim: prepare/bind/first/all/run and transactional batch.
function d1(db) {
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => { const r = db.prepare(sql).run(...args); return { meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } }; },
    _exec: () => (/\bRETURNING\b|^\s*SELECT/i.test(sql)
      ? { results: db.prepare(sql).all(...args) }
      : { results: [], meta: { changes: db.prepare(sql).run(...args).changes } }),
  });
  return {
    prepare: (sql) => stmt(sql),
    batch: async (stmts) => {
      db.exec("BEGIN");
      try { const out = stmts.map((s) => s._exec()); db.exec("COMMIT"); return out; } catch (e) { db.exec("ROLLBACK"); throw e; }
    },
  };
}

function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(read("../migrations/0001_init.sql"));
  db.exec(read("../seed.dev.sql"));
  const env = { DB: d1(db) };
  const member = (id) => ({ ...db.prepare("SELECT * FROM members WHERE id = ?").get(id) });
  const viewerOf = (id) => { const m = member(id); return { member: m, role: m.role, sessionId: 1 }; };
  const call = async (method, path, viewer, body) => {
    const url = `http://localhost${path}`;
    const pathname = new URL(url).pathname;
    for (const r of routes) {
      if (r.method !== method) continue;
      const re = new RegExp("^" + r.path.replace(/:(\w+)/g, "(?<$1>[^/]+)") + "$");
      const m = re.exec(pathname);
      if (!m) continue;
      const req = new Request(url, { method, body: body === undefined ? undefined : JSON.stringify(body) });
      try {
        const res = await r.handler(req, env, {}, viewer, { ...m.groups });
        return { status: res.status, body: res.status === 204 ? null : await res.json() };
      } catch (e) {
        if (!e.status) throw e;
        return { status: e.status, body: { error: { code: e.code, message: e.message, details: e.details } } };
      }
    }
    throw new Error(`no route ${method} ${path}`);
  };
  return { db, env, call, viewerOf };
}

test("GET /api/me: anonymous and signed in", { skip }, async () => {
  const { call, viewerOf } = setup();
  assert.deepEqual((await call("GET", "/api/me", anon)).body, { authenticated: false });
  const me = (await call("GET", "/api/me", viewerOf(3))).body;
  assert.equal(me.authenticated, true);
  assert.equal(me.member.employeeNo, "CZ-0003");
  assert.equal(me.member.primaryCharacter.name, "Pell Arrano");
  assert.equal(me.unreadNotices, 3); // public + members + unexpired employees
  assert.equal(me.application, null);
});

test("dossier GET/PUT: own data only, not_allowed fields rejected", { skip }, async () => {
  const { call, viewerOf, db } = setup();
  const v = viewerOf(5);
  const before = (await call("GET", "/api/me/dossier", v)).body;
  assert.equal(before.member.displayName, "Brix Holloway");
  assert.ok(before.completeness.missing.includes("timezone"));
  assert.equal((await call("PUT", "/api/me/dossier", v, { rank: "director" })).status, 422);
  const after = await call("PUT", "/api/me/dossier", v, { timezone: "Europe/Berlin", activities: ["Heroics", "PvP"] });
  assert.equal(after.status, 200);
  assert.equal(after.body.member.timezone, "Europe/Berlin");
  assert.deepEqual(after.body.member.activities, ["Heroics", "PvP"]);
  assert.equal(db.prepare("SELECT timezone FROM members WHERE id = 4").get().timezone, "America/Los_Angeles");
});

test("characters: create, duplicate per member+game (409 duplicate_character), NAME_TAKEN, primary rules, owner-only", { skip }, async () => {
  const { call, viewerOf, db } = setup();
  const v = viewerOf(5);
  const created = await call("POST", "/api/me/characters", v, { game: "swtor", server: "star-forge", name: "Brix", faction: "rebel" });
  assert.equal(created.status, 201);
  assert.equal(created.body.isPrimary, false);

  const dup = await call("POST", "/api/me/characters", v, { game: "swg", server: "bloodfin", name: "lomi vex", faction: "neutral" });
  assert.equal(dup.status, 409); assert.equal(dup.body.error.code, "duplicate_character");
  assert.match(dup.body.error.message, /already list/);

  const taken = await call("POST", "/api/me/characters", v, { game: "swg", server: "restoration", name: "TAVEK DORN", faction: "neutral" });
  assert.equal(taken.status, 409); assert.equal(taken.body.error.code, "NAME_TAKEN");
  // Same name on another server of the same game, by another member, is fine.
  assert.equal((await call("POST", "/api/me/characters", v, { game: "swg", server: "bloodfin", name: "Tavek Dorn", faction: "neutral" })).status, 201);

  // Promote: old primary demoted in the same batch.
  const promoted = await call("PUT", `/api/me/characters/${created.body.id}`, v, { isPrimary: true });
  assert.equal(promoted.body.isPrimary, true);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM characters WHERE member_id = 5 AND is_primary = 1").get().n, 1);
  assert.equal((await call("PUT", `/api/me/characters/${created.body.id}`, v, { isPrimary: false })).status, 422);
  // Rename into a duplicate.
  assert.equal((await call("PUT", "/api/me/characters/9", v, { game: "swtor", name: "brix" })).body.error.code, "duplicate_character");

  // Another member's character → 404, untouched.
  assert.equal((await call("PUT", "/api/me/characters/4", v, { name: "Hacked" })).status, 404);
  assert.equal((await call("DELETE", "/api/me/characters/4", v)).status, 404);
  assert.equal((await call("DELETE", "/api/me/characters/abc", v)).status, 404);

  // Deleting the primary promotes the oldest remaining.
  assert.equal((await call("DELETE", `/api/me/characters/${created.body.id}`, v)).status, 204);
  assert.equal(db.prepare("SELECT id FROM characters WHERE member_id = 5 AND is_primary = 1").get().id, 8);
  // Signup referencing a deleted character keeps the row with character_id NULL.
  await call("DELETE", "/api/me/characters/9", v);
  assert.equal(db.prepare("SELECT character_id FROM op_signups WHERE member_id = 5 AND op_id = 2 AND character_id IS NULL").all().length, 1);
});

test("first character becomes primary", { skip }, async () => {
  const { call, db } = setup();
  db.exec("INSERT INTO members (id, discord_id, discord_username, display_name, role) VALUES (50, 'new', 'new', 'New Hire', 'guest')");
  const v = { member: { ...db.prepare("SELECT * FROM members WHERE id = 50").get() }, role: "guest", sessionId: 1 };
  const r = await call("POST", "/api/me/characters", v, { game: "swg", server: "restoration", name: "Fresh", faction: "neutral" });
  assert.equal(r.body.isPrimary, true);
  assert.equal((await call("GET", "/api/me/characters", v)).body.data.length, 1);
});

test("privacy PUT returns full object and changes what others see", { skip }, async () => {
  const { call, viewerOf } = setup();
  const r = await call("PUT", "/api/me/privacy", viewerOf(3), { biography: "hidden" });
  assert.deepEqual(r.body, { ...DEFAULT_PRIVACY, timezone: "public", biography: "hidden" });
  assert.equal((await call("PUT", "/api/me/privacy", viewerOf(3), { biography: "everyone" })).status, 422);
  const pub = (await call("GET", "/api/dossiers/3", anon)).body;
  assert.deepEqual(pub.member.biography, HIDDEN);
  assert.equal(pub.member.timezone, "Europe/London"); // set public in seed
  assert.ok(pub.hiddenFields.includes("biography"));
  const own = (await call("GET", "/api/dossiers/3", viewerOf(3))).body;
  assert.equal(own.isOwner, true); assert.deepEqual(own.hiddenFields, []);
});

test("public dossier: guest vs member view, 404 for unlisted/below-member", { skip }, async () => {
  const { call, viewerOf, db } = setup();
  const guestView = (await call("GET", "/api/dossiers/5", anon)).body; // characters: members in seed
  assert.deepEqual(guestView.characters, HIDDEN);
  assert.deepEqual(guestView.serviceRecord, HIDDEN);
  assert.equal(guestView.member.displayName, "Brix Holloway");
  const memberView = (await call("GET", "/api/dossiers/5", viewerOf(3))).body;
  assert.equal(memberView.characters.length, 2);
  assert.equal(memberView.serviceRecord.length, 2);
  assert.equal(memberView.stats.opsAttended, 1);
  db.exec("UPDATE members SET is_listed = 0 WHERE id = 5");
  assert.equal((await call("GET", "/api/dossiers/5", anon)).status, 404);
  assert.equal((await call("GET", "/api/dossiers/5", viewerOf(3))).status, 200);
  assert.equal((await call("GET", "/api/dossiers/999", anon)).status, 404);
  assert.equal((await call("GET", "/api/dossiers/1;DROP", anon)).status, 404);
});

test("directory: listed members only, directors first, filters respect character privacy", { skip }, async () => {
  const { call, viewerOf, db } = setup();
  const all = (await call("GET", "/api/directory", anon)).body;
  assert.equal(all.pagination.totalItems, 5);
  assert.equal(all.data[0].displayName, "Ilvara Moss"); // director first
  const brix = all.data.find((m) => m.id === 5);
  assert.equal(brix.primaryCharacter, null); assert.equal(brix.characterCount, null); // characters: members

  db.exec("UPDATE members SET is_listed = 0 WHERE id = 4");
  db.exec("INSERT INTO members (id, discord_id, discord_username, display_name, role) VALUES (60, 'g', 'g', 'Aaron Guest', 'guest')");
  const listed = (await call("GET", "/api/directory", anon)).body;
  assert.equal(listed.pagination.totalItems, 4);
  assert.ok(!listed.data.some((m) => m.id === 4 || m.id === 60));

  // Brix's characters are members-only: a guest cannot find him by profession or character name.
  assert.equal((await call("GET", "/api/directory?profession=bounty", anon)).body.pagination.totalItems, 0);
  assert.equal((await call("GET", "/api/directory?q=lomi", anon)).body.pagination.totalItems, 0);
  const asMember = (await call("GET", "/api/directory?profession=bounty", viewerOf(3))).body;
  assert.deepEqual(asMember.data.map((m) => m.id), [5]);
  assert.equal(asMember.data[0].characterCount, 2);

  assert.deepEqual((await call("GET", "/api/directory?game=swtor", anon)).body.data.map((m) => m.id), [3]);
  assert.deepEqual((await call("GET", "/api/directory?division=prospecting", anon)).body.data.map((m) => m.id), [1, 3]);
  assert.deepEqual((await call("GET", "/api/directory?faction=imperial", anon)).body.data.map((m) => m.id), [2]);
  assert.equal((await call("GET", "/api/directory?q=%25", anon)).status, 400); // single char
  assert.equal((await call("GET", "/api/directory?q=__", anon)).body.pagination.totalItems, 0); // LIKE wildcards escaped
  const paged = (await call("GET", "/api/directory?pageSize=2&page=2", anon)).body;
  assert.equal(paged.data.length, 2); assert.equal(paged.pagination.totalPages, 2);
});

test("DELETE /api/me needs confirm, removes the member and audits without personal data", { skip }, async () => {
  const { call, viewerOf, db } = setup();
  assert.equal((await call("DELETE", "/api/me", viewerOf(5), { confirm: "yes" })).status, 422);
  assert.equal((await call("DELETE", "/api/me", viewerOf(5), { confirm: "DELETE" })).status, 204);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM members WHERE id = 5").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM characters WHERE member_id = 5").get().n, 0);
  const audit = db.prepare("SELECT * FROM audit_log WHERE action = 'member.delete'").get();
  assert.equal(audit.target_id, "5"); assert.equal(audit.actor_label, "Member (self)");
});
