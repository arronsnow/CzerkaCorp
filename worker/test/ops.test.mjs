import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../src/index.js";
import { hmacHex } from "../src/lib/crypto.js";
import {
  isDate, weekStartOf, zonedToUtc, occurrence, visibleAttendees, noticeAudiencesFor, orderTransition,
} from "../src/routes/ops.js";

const code = (fn) => { try { fn(); return "ok"; } catch (e) { return e.code; } };
const member = (id, role) => ({ member: { id }, role });

// ---------- pure rules ----------

test("week normalisation: any date → Monday; invalid → null", () => {
  assert.equal(weekStartOf("2026-10-28"), "2026-10-26"); // Wednesday
  assert.equal(weekStartOf("2026-10-26"), "2026-10-26"); // Monday
  assert.equal(weekStartOf("2026-11-01"), "2026-10-26"); // Sunday
  assert.equal(weekStartOf("2026-02-30"), null);
  assert.equal(weekStartOf("26-10-28"), null);
  assert.equal(isDate("2026-13-01"), false);
  // Default = current week in New York: 03:00Z Monday is still Sunday evening there.
  assert.equal(weekStartOf(null, Date.parse("2026-10-26T03:00:00Z")), "2026-10-19");
});

test("op times are America/New_York wall clock, DST-aware", () => {
  assert.equal(new Date(zonedToUtc("2026-10-28", "20:00")).toISOString(), "2026-10-29T00:00:00.000Z"); // EDT
  assert.equal(new Date(zonedToUtc("2026-11-04", "20:00")).toISOString(), "2026-11-05T01:00:00.000Z"); // EST
  const op = { day_of_week: 3, start_time: "20:00" };
  assert.deepEqual(occurrence(op, "2026-10-26").startsAt, "2026-10-29T00:00:00Z");
  const tba = occurrence({ day_of_week: 3, start_time: null }, "2026-10-26");
  assert.equal(tba.startsAt, null);
  assert.equal(new Date(tba.cutoffMs).toISOString(), "2026-10-29T04:00:00.000Z"); // end of that NY day
});

test("attendee names: members+ only, hidden signups left out except your own", () => {
  const signups = [
    { memberId: 1, displayName: "A", characterName: "A1", status: "going", note: null, visibility: "members" },
    { memberId: 2, displayName: "B", characterName: null, status: "tentative", note: null, visibility: "hidden" },
  ];
  assert.equal(visibleAttendees(signups, { member: null, role: "anonymous" }), null);
  assert.equal(visibleAttendees(signups, member(9, "guest")), null);
  assert.equal(visibleAttendees(signups, member(9, "applicant")), null);
  assert.deepEqual(visibleAttendees(signups, member(9, "member")).map((a) => a.memberId), [1]);
  assert.deepEqual(visibleAttendees(signups, member(2, "member")).map((a) => a.memberId), [1, 2]);
  assert.equal("visibility" in visibleAttendees(signups, member(9, "director"))[0], false);
});

test("notice audience filter by role", () => {
  assert.deepEqual(noticeAudiencesFor("anonymous"), ["public"]);
  assert.deepEqual(noticeAudiencesFor(undefined), ["public"]);
  assert.deepEqual(noticeAudiencesFor("guest"), ["public", "members"]);
  assert.deepEqual(noticeAudiencesFor("applicant"), ["public", "members"]);
  assert.deepEqual(noticeAudiencesFor("member"), ["public", "members", "employees"]);
  assert.deepEqual(noticeAudiencesFor("director"), ["public", "members", "employees"]);
});

test("order transitions: requester cancels, claimer finishes or releases, nobody else", () => {
  const claimed = { requester_member_id: 1, status: "claimed", claimed_by: 2 };
  assert.deepEqual(orderTransition(claimed, 1, "cancelled"), { status: "cancelled" });
  assert.deepEqual(orderTransition(claimed, 2, "done"), { status: "done" });
  assert.deepEqual(orderTransition(claimed, 2, "open"), { status: "open", claimed_by: null, claimed_at: null });
  assert.equal(code(() => orderTransition(claimed, 1, "done")), "FORBIDDEN");
  assert.equal(code(() => orderTransition(claimed, 3, "cancelled")), "FORBIDDEN");
  assert.equal(code(() => orderTransition({ ...claimed, status: "done" }, 1, "cancelled")), "CONFLICT");
  assert.equal(code(() => orderTransition({ ...claimed, status: "done" }, 2, "open")), "FORBIDDEN");
});

// ---------- handlers against the real schema (node:sqlite as a D1 stand-in) ----------

let DatabaseSync;
try { ({ DatabaseSync } = await import("node:sqlite")); } catch { /* skipped below */ }
const skip = DatabaseSync ? false : "node:sqlite unavailable";
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const PEPPER = "p".repeat(32);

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

async function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(read("../migrations/0001_init.sql"));
  db.exec(read("../seed.dev.sql"));
  const env = { DB: d1(db), SESSION_PEPPER: PEPPER };
  const as = async (memberId) => {
    const token = `tok-${memberId}-${Math.random()}`;
    db.prepare("UPDATE members SET roles_synced_at = ? WHERE id = ?").run(new Date().toISOString(), memberId);
    db.prepare("INSERT INTO sessions (token_hash, member_id, expires_at) VALUES (?, ?, '2999-01-01T00:00:00Z')")
      .run(await hmacHex(PEPPER, token), memberId);
    return { Cookie: `cz_session=${token}; cz_csrf=c`, "X-Czerka-CSRF": "c" };
  };
  const call = (path, { headers = {}, method = "GET", body } = {}) => worker.fetch(new Request(`http://localhost:8788${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  }), env, {});
  return { db, env, as, call };
}

const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

test("GET /api/ops: guests get counts, members get names minus hidden", { skip }, async () => {
  const { call, as, db } = await setup();
  // Pin seeded signups to the NY week the handler computes (the seed uses the UTC week).
  const week = weekStartOf(null);
  db.prepare("UPDATE op_signups SET week_start = ? WHERE week_start = date('now','-6 days','weekday 1')").run(week);

  const anon = await (await call("/api/ops")).json();
  assert.equal(anon.weekStart, week);
  assert.deepEqual(anon.data.map((o) => o.id), [1, 2, 3, 4, 5]);
  assert.ok(anon.data.every((o) => o.attendees === null && o.mySignup === null));
  assert.equal(anon.data[4].goingCount, 1); // member 4 hides signups but still counts

  const mem = await (await call("/api/ops", { headers: await as(3) })).json();
  assert.deepEqual(mem.data[4].attendees, []);
  assert.deepEqual(mem.data[0].mySignup, { characterId: 4, status: "going", note: null });
  assert.equal(mem.data[1].attendees.length, 2);

  assert.equal((await call("/api/ops?week=nope")).status, 400);
});

test("signup: own character only, upsert changes character, past week refused, withdraw idempotent", { skip }, async () => {
  const { call, as } = await setup();
  const h = await as(3);
  const week = addDays(weekStartOf(null), 70); // clear of seeded weeks
  let res = await call("/api/ops/2/signup", { method: "POST", headers: h, body: { week, characterId: 4 } });
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).mySignup, { characterId: 4, status: "going", note: null });
  res = await call("/api/ops/2/signup", { method: "POST", headers: h, body: { week, characterId: 5, status: "tentative" } });
  const op = await res.json();
  assert.equal(op.mySignup.characterId, 5);
  assert.equal(op.tentativeCount, 1);

  res = await call("/api/ops/2/signup", { method: "POST", headers: h, body: { week, characterId: 1 } }); // member 1's character
  assert.equal(res.status, 422);
  res = await call("/api/ops/2/signup", { method: "POST", headers: h, body: { week: "2020-01-01" } });
  assert.deepEqual((await res.json()).error.details, { week: "past" });
  res = await call("/api/ops/2/signup", { method: "POST", headers: h, body: { week, extra: 1 } });
  assert.equal((await res.json()).error.details.extra, "not_allowed");

  assert.equal((await call(`/api/ops/2/signup?week=${week}`, { method: "DELETE", headers: h })).status, 204);
  assert.equal((await call(`/api/ops/2/signup?week=${week}`, { method: "DELETE", headers: h })).status, 204);
});

test("signup needs member role", { skip }, async () => {
  const { call, as, db } = await setup();
  db.prepare("INSERT INTO members (id, discord_id, discord_username, display_name, role) VALUES (9, 'g', 'g', 'Guest', 'guest')").run();
  const res = await call("/api/ops/2/signup", { method: "POST", headers: await as(9), body: { week: "2030-01-07" } });
  assert.equal(res.status, 403);
});

test("notices: audience filtering, expiry, unread", { skip }, async () => {
  const { call, as } = await setup();
  const anon = (await (await call("/api/notices")).json()).data;
  assert.deepEqual(anon.map((n) => n.audience), ["public"]);
  assert.equal(anon[0].isUnread, false);
  const h = await as(3);
  const mem = (await (await call("/api/notices", { headers: h })).json()).data;
  assert.deepEqual(mem.map((n) => n.audience), ["employees", "members", "public"]); // expired one absent
  assert.ok(mem.every((n) => n.isUnread));
  assert.equal((await call("/api/notices/seen", { method: "POST", headers: h })).status, 204);
  assert.ok((await (await call("/api/notices", { headers: h })).json()).data.every((n) => !n.isUnread));
});

test("notice create (lead) and service records", { skip }, async () => {
  const { call, as, db } = await setup();
  const lead = await as(2);
  let res = await call("/api/notices", { method: "POST", headers: lead, body: { audience: "employees", title: "T", body: "B" } });
  assert.equal(res.status, 201);
  assert.equal((await res.json()).authorLabel, "Security Lead");
  res = await call("/api/notices", { method: "POST", headers: await as(3), body: { audience: "public", title: "T", body: "B" } });
  assert.equal(res.status, 403);

  res = await call("/api/members/3/service-records", { method: "POST", headers: lead,
    body: { kind: "op_attended", title: "Heroic run", occurredOn: "2026-10-21", opId: 2 } });
  assert.equal(res.status, 201);
  res = await call("/api/members/2/service-records", { method: "POST", headers: lead, body: { kind: "mentor", title: "x", occurredOn: "2026-10-21" } });
  assert.equal(res.status, 403);
  const rec = await (await call("/api/me/service-record", { headers: await as(3) })).json();
  assert.equal(rec.stats.opsAttended, 2);
  assert.equal(rec.data[0].loggedBy, "Security Lead");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action IN ('notice.create','service_record.create')").get().n, 3);
});

test("orders: create, claim race, transitions", { skip }, async () => {
  const { call, as } = await setup();
  const a = await as(3), b = await as(4);
  let res = await call("/api/orders", { method: "POST", headers: a, body: { item: "Stim pack A", quantity: 5 } });
  assert.equal(res.status, 201);
  const order = await res.json();
  assert.equal(order.isMine, true);
  assert.equal((await call(`/api/orders/${order.id}/claim`, { method: "POST", headers: a })).status, 422);
  res = await call(`/api/orders/${order.id}/claim`, { method: "POST", headers: b });
  assert.equal((await res.json()).isClaimedByMe, true);
  assert.equal((await call(`/api/orders/${order.id}/claim`, { method: "POST", headers: await as(5) })).status, 409);
  assert.equal((await call(`/api/orders/${order.id}`, { method: "PUT", headers: a, body: { status: "done" } })).status, 403);
  res = await call(`/api/orders/${order.id}`, { method: "PUT", headers: b, body: { status: "done" } });
  assert.equal((await res.json()).status, "done");
  const open = (await (await call("/api/orders", { headers: a })).json()).data;
  assert.deepEqual(open.map((o) => o.status).sort(), ["claimed", "open"]);
  assert.equal((await call("/api/orders?status=bogus", { headers: a })).status, 400);
});

test("orders: a stale claimant cannot complete an order released and reclaimed meanwhile", { skip }, async () => {
  const { call, as, db, env } = await setup();
  const b = await as(4);
  const order = await (await call("/api/orders", { method: "POST", headers: await as(3), body: { item: "Stim pack B" } })).json();
  await call(`/api/orders/${order.id}/claim`, { method: "POST", headers: b });
  // After B's PUT reads the order, B releases it and member 5 reclaims it before B's write lands.
  const prepare = env.DB.prepare;
  env.DB.prepare = (sql) => {
    if (sql.startsWith("UPDATE member_orders SET status = ?")) {
      env.DB.prepare = prepare;
      db.prepare("UPDATE member_orders SET status = 'claimed', claimed_by = 5 WHERE id = ?").run(order.id);
    }
    return prepare(sql);
  };
  const res = await call(`/api/orders/${order.id}`, { method: "PUT", headers: b, body: { status: "done" } });
  assert.equal(res.status, 409);
  assert.deepEqual({ ...db.prepare("SELECT status, claimed_by FROM member_orders WHERE id = ?").get(order.id) }, { status: "claimed", claimed_by: 5 });
});
