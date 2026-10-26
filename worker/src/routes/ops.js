// Ops + signups, notices, service records, member orders (docs/api.md "Operations").
// Business rules are pure exported functions (tested in worker/test/ops.test.mjs); handlers do I/O.

import { HttpError, json, noContent, readJson, isoNow } from "../lib/http.js";
import { roleAtLeast } from "../lib/roles.js";

export const OPS_TZ = "America/New_York";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86400000;

// ---------- pure helpers ----------

export function isDate(s) {
  if (typeof s !== "string" || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

// Calendar date (YYYY-MM-DD) of an instant in a time zone.
export function dateInZone(ms, tz = OPS_TZ) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
}

// Monday of the week containing `date`. null/undefined → the current week in America/New_York.
export function weekStartOf(date, nowMs = Date.now()) {
  const d = date == null ? dateInZone(nowMs) : date;
  if (!isDate(d)) return null;
  const dow = new Date(`${d}T00:00:00Z`).getUTCDay() || 7; // ISO: Monday = 1 … Sunday = 7
  return addDays(d, 1 - dow);
}

// Local wall-clock time in `tz` → UTC ms (two passes settle DST transitions).
export function zonedToUtc(date, time, tz = OPS_TZ) {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  const offset = (ms) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    }).formatToParts(ms).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - ms;
  };
  let utc = wall - offset(wall);
  utc = wall - offset(utc);
  return utc;
}

const isoMs = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

// One occurrence of a weekly op. `cutoffMs`: signups close here (start time, or end of the day when time is TBA).
export function occurrence(op, weekStart) {
  const date = addDays(weekStart, op.day_of_week - 1);
  const startsMs = op.start_time ? zonedToUtc(date, op.start_time) : null;
  const cutoffMs = startsMs ?? zonedToUtc(addDays(date, 1), "00:00");
  return { date, startsAt: startsMs === null ? null : isoMs(startsMs), cutoffMs };
}

// Attendee names are for members+ only; a member hiding op signups is left out (counts still include them),
// except the viewer always sees themselves.
export function visibleAttendees(signups, viewer) {
  if (!viewer || !viewer.member || !roleAtLeast(viewer.role, "member")) return null;
  return signups
    .filter((s) => s.visibility !== "hidden" || s.memberId === viewer.member.id)
    .map(({ memberId, displayName, characterName, status, note }) => ({ memberId, displayName, characterName, status, note }));
}

// Notice audience → minimum role (data-model.md "notices").
const AUDIENCE_MIN = { public: "anonymous", members: "guest", employees: "member" };
export const NOTICE_AUDIENCES = Object.keys(AUDIENCE_MIN);
export function noticeAudiencesFor(role) {
  return NOTICE_AUDIENCES.filter((a) => roleAtLeast(role || "anonymous", AUDIENCE_MIN[a]));
}

// PUT /api/orders/:id: requester may cancel an open/claimed order; the claimer may finish or release it.
// Returns the column changes, or throws 403/409.
export function orderTransition(order, memberId, status) {
  const isRequester = order.requester_member_id === memberId;
  const isClaimer = order.status === "claimed" && order.claimed_by === memberId;
  if (status === "cancelled" && isRequester) {
    if (order.status !== "open" && order.status !== "claimed") throw new HttpError(409, "CONFLICT", "Order is already closed.");
    return { status: "cancelled" };
  }
  if (status === "done" && isClaimer) return { status: "done" };
  if (status === "open" && isClaimer) return { status: "open", claimed_by: null, claimed_at: null };
  throw new HttpError(403, "FORBIDDEN", "You cannot make that change to this order.");
}

// ---------- small validation helpers ----------

function rejectUnknown(body, allowed, details) {
  for (const k of Object.keys(body)) if (!allowed.includes(k)) details[k] = "not_allowed";
}
function optText(body, key, max, details, { required = false } = {}) {
  const v = body[key];
  if (v === undefined || v === null || (typeof v === "string" && !v.trim())) {
    if (required) details[key] = "required";
    return null;
  }
  if (typeof v !== "string") { details[key] = "invalid"; return null; }
  const t = v.trim();
  if (t.length > max) details[key] = "too_long";
  return t;
}
function fail(details) {
  if (Object.keys(details).length) throw new HttpError(422, "VALIDATION_ERROR", "Invalid request.", details);
}
function idParam(v, what = "Resource") {
  if (!/^\d{1,15}$/.test(v)) throw new HttpError(404, "NOT_FOUND", `${what} not found.`);
  return Number(v);
}

// ---------- ops ----------

async function loadWeek(env, weekStart, viewer, opId) {
  const ops = (await env.DB.prepare(
    `SELECT * FROM ops WHERE is_active = 1 ${opId ? "AND id = ?" : ""} ORDER BY day_of_week, start_time, sort_order`
  ).bind(...(opId ? [opId] : [])).all()).results;
  const { results: signups } = await env.DB.prepare(
    `SELECT s.op_id, s.member_id, s.character_id, s.status, s.note, m.display_name, c.name AS character_name,
            COALESCE(p.visibility, 'members') AS visibility
       FROM op_signups s JOIN members m ON m.id = s.member_id
       LEFT JOIN characters c ON c.id = s.character_id
       LEFT JOIN dossier_fields_privacy p ON p.member_id = s.member_id AND p.field = 'op_signups'
      WHERE s.week_start = ? ORDER BY s.created_at, s.member_id`
  ).bind(weekStart).all();
  const me = viewer.member ? viewer.member.id : null;
  return ops.map((op) => {
    const mine = signups.filter((s) => s.op_id === op.id);
    const { date, startsAt } = occurrence(op, weekStart);
    const own = mine.find((s) => s.member_id === me);
    return {
      id: op.id, slug: op.slug, title: op.title, division: op.division, date, startTime: op.start_time,
      timezone: OPS_TZ, startsAt, durationMinutes: op.duration_minutes, location: op.location, note: op.note,
      isFeatured: op.is_featured === 1,
      goingCount: mine.filter((s) => s.status === "going").length,
      tentativeCount: mine.filter((s) => s.status === "tentative").length,
      attendees: visibleAttendees(mine.map((s) => ({
        memberId: s.member_id, displayName: s.display_name, characterName: s.character_name,
        status: s.status, note: s.note, visibility: s.visibility,
      })), viewer),
      mySignup: own ? { characterId: own.character_id, status: own.status, note: own.note } : null,
    };
  });
}

function weekParam(raw, required) {
  if ((raw === null || raw === "") && !required) return weekStartOf(null);
  const w = weekStartOf(raw ?? "");
  if (!w) throw new HttpError(400, "BAD_REQUEST", "Invalid week.");
  return w;
}

async function listOps(request, env, _ctx, viewer) {
  const weekStart = weekParam(new URL(request.url).searchParams.get("week"), false);
  return json({ weekStart, data: await loadWeek(env, weekStart, viewer) });
}

async function activeOp(env, id) {
  const op = await env.DB.prepare("SELECT * FROM ops WHERE id = ? AND is_active = 1").bind(id).first();
  if (!op) throw new HttpError(404, "NOT_FOUND", "Operation not found.");
  return op;
}

async function signup(request, env, _ctx, viewer, params) {
  const opId = idParam(params.id, "Operation");
  const body = await readJson(request);
  const details = {};
  rejectUnknown(body, ["week", "characterId", "status", "note"], details);
  let weekStart = null;
  if (body.week === undefined || body.week === null) details.week = "required";
  else if (!isDate(body.week)) details.week = "invalid";
  else weekStart = weekStartOf(body.week);
  const status = body.status ?? "going";
  if (status !== "going" && status !== "tentative") details.status = "invalid";
  const characterId = body.characterId ?? null;
  if (characterId !== null && !Number.isSafeInteger(characterId)) details.characterId = "invalid";
  const note = optText(body, "note", 60, details);
  fail(details);

  const op = await activeOp(env, opId);
  if (occurrence(op, weekStart).cutoffMs <= Date.now()) fail({ week: "past" });
  if (characterId !== null) {
    const own = await env.DB.prepare("SELECT id FROM characters WHERE id = ? AND member_id = ?")
      .bind(characterId, viewer.member.id).first();
    if (!own) fail({ characterId: "invalid" });
  }
  const now = isoNow();
  await env.DB.prepare(
    `INSERT INTO op_signups (op_id, week_start, member_id, character_id, status, note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(op_id, week_start, member_id) DO UPDATE SET character_id = excluded.character_id,
       status = excluded.status, note = excluded.note, updated_at = excluded.updated_at`
  ).bind(opId, weekStart, viewer.member.id, characterId, status, note, now, now).run();
  const [updated] = await loadWeek(env, weekStart, viewer, opId);
  return json(updated);
}

async function withdraw(request, env, _ctx, viewer, params) {
  const opId = idParam(params.id, "Operation");
  const weekStart = weekParam(new URL(request.url).searchParams.get("week"), true);
  await env.DB.prepare("DELETE FROM op_signups WHERE op_id = ? AND week_start = ? AND member_id = ?")
    .bind(opId, weekStart, viewer.member.id).run();
  return noContent();
}

// ---------- notices ----------

const noticeOut = (n, seenAt, signedIn) => ({
  id: n.id, audience: n.audience, title: n.title, body: n.body, authorLabel: n.author_label,
  publishedAt: n.published_at, isUnread: signedIn && (!seenAt || n.published_at > seenAt),
});

async function listNotices(_request, env, _ctx, viewer) {
  const audiences = noticeAudiencesFor(viewer.role);
  const { results } = await env.DB.prepare(
    `SELECT * FROM notices WHERE audience IN (${audiences.map(() => "?").join(",")})
       AND (expires_at IS NULL OR expires_at > ?) ORDER BY published_at DESC, id DESC LIMIT 20`
  ).bind(...audiences, isoNow()).all();
  const signedIn = !!viewer.member;
  return json({ data: results.map((n) => noticeOut(n, signedIn ? viewer.member.notices_seen_at : null, signedIn)) });
}

async function noticesSeen(_request, env, _ctx, viewer) {
  await env.DB.prepare("UPDATE members SET notices_seen_at = ? WHERE id = ?").bind(isoNow(), viewer.member.id).run();
  return noContent();
}

const actorLabel = (m) => m.title || m.display_name;

async function audit(env, viewer, action, targetType, targetId, detail) {
  await env.DB.prepare(
    "INSERT INTO audit_log (actor_member_id, actor_label, action, target_type, target_id, detail) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(viewer.member.id, viewer.member.display_name, action, targetType, String(targetId), JSON.stringify(detail)).run();
}

function expiresParam(body, details) {
  const v = body.expiresAt;
  if (v === undefined || v === null) return null;
  if (typeof v !== "string" || Number.isNaN(Date.parse(v))) { details.expiresAt = "invalid"; return null; }
  return isoMs(Date.parse(v));
}

async function createNotice(request, env, _ctx, viewer) {
  const body = await readJson(request);
  const details = {};
  rejectUnknown(body, ["audience", "title", "body", "expiresAt"], details);
  if (body.audience === undefined) details.audience = "required";
  else if (!NOTICE_AUDIENCES.includes(body.audience)) details.audience = "invalid";
  const title = optText(body, "title", 120, details, { required: true });
  const text = optText(body, "body", 1000, details, { required: true });
  const expiresAt = expiresParam(body, details);
  fail(details);
  const label = actorLabel(viewer.member).slice(0, 60);
  const row = await env.DB.prepare(
    `INSERT INTO notices (audience, title, body, author_member_id, author_label, published_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *`
  ).bind(body.audience, title, text, viewer.member.id, label, isoNow(), expiresAt).first();
  await audit(env, viewer, "notice.create", "notice", row.id, { audience: row.audience });
  return json(noticeOut(row, null, false), 201);
}

// ---------- service records ----------

const recordOut = (r) => ({
  id: r.id, kind: r.kind, title: r.title, detail: r.detail, occurredOn: r.occurred_on, loggedBy: r.logged_by_label, opId: r.op_id,
});
export const RECORD_KINDS = ["commendation", "op_attended", "mentor", "promotion", "milestone"];

async function myServiceRecord(_request, env, _ctx, viewer) {
  const { results } = await env.DB.prepare(
    "SELECT * FROM service_records WHERE member_id = ? ORDER BY occurred_on DESC, id DESC"
  ).bind(viewer.member.id).all();
  return json({ data: results.map(recordOut), stats: { opsAttended: results.filter((r) => r.kind === "op_attended").length } });
}

async function createServiceRecord(request, env, _ctx, viewer, params) {
  const subjectId = idParam(params.id, "Member");
  const body = await readJson(request);
  const details = {};
  rejectUnknown(body, ["kind", "title", "detail", "occurredOn", "opId"], details);
  if (body.kind === undefined) details.kind = "required";
  else if (!RECORD_KINDS.includes(body.kind)) details.kind = "invalid";
  const title = optText(body, "title", 120, details, { required: true });
  const detail = optText(body, "detail", 280, details);
  if (body.occurredOn === undefined) details.occurredOn = "required";
  else if (!isDate(body.occurredOn)) details.occurredOn = "invalid";
  const opId = body.opId ?? null;
  if (opId !== null && !Number.isSafeInteger(opId)) details.opId = "invalid";
  fail(details);

  if (subjectId === viewer.member.id) throw new HttpError(403, "FORBIDDEN", "Leads cannot log their own service record.");
  const subject = await env.DB.prepare("SELECT id, role FROM members WHERE id = ?").bind(subjectId).first();
  if (!subject) throw new HttpError(404, "NOT_FOUND", "Member not found.");
  if (!roleAtLeast(subject.role, "member")) fail({ member: "invalid" });
  if (opId !== null && !(await env.DB.prepare("SELECT id FROM ops WHERE id = ?").bind(opId).first())) fail({ opId: "invalid" });

  const row = await env.DB.prepare(
    `INSERT INTO service_records (member_id, kind, title, detail, op_id, occurred_on, logged_by, logged_by_label)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`
  ).bind(subjectId, body.kind, title, detail, opId, body.occurredOn, viewer.member.id, actorLabel(viewer.member).slice(0, 60)).first();
  await audit(env, viewer, "service_record.create", "member", subjectId, { recordId: row.id, kind: row.kind });
  return json(recordOut(row), 201);
}

// ---------- member orders ----------

const ORDER_SELECT = `SELECT o.*, r.display_name AS requester_name, r.primary_division AS requester_division,
       c.display_name AS claimer_name
  FROM member_orders o JOIN members r ON r.id = o.requester_member_id
  LEFT JOIN members c ON c.id = o.claimed_by`;

const orderOut = (o, me) => ({
  id: o.id, item: o.item, quantity: o.quantity, notes: o.notes, materialsSupplied: o.materials_supplied === 1,
  dueOn: o.due_on, status: o.status,
  requester: { id: o.requester_member_id, displayName: o.requester_name, primaryDivision: o.requester_division },
  claimedBy: o.claimed_by ? { id: o.claimed_by, displayName: o.claimer_name } : null,
  isMine: o.requester_member_id === me, isClaimedByMe: o.claimed_by === me, createdAt: o.created_at,
});

async function loadOrder(env, id) {
  const o = await env.DB.prepare(`${ORDER_SELECT} WHERE o.id = ?`).bind(id).first();
  if (!o) throw new HttpError(404, "NOT_FOUND", "Order not found.");
  return o;
}

const ORDER_FILTERS = { open: ["open"], claimed: ["claimed"], done: ["done"], all: ["open", "claimed", "done", "cancelled"] };

async function listOrders(request, env, _ctx, viewer) {
  const raw = new URL(request.url).searchParams.get("status");
  const statuses = raw === null || raw === "" ? ["open", "claimed"] : ORDER_FILTERS[raw];
  if (!statuses) throw new HttpError(400, "BAD_REQUEST", "Invalid status.");
  const { results } = await env.DB.prepare(
    `${ORDER_SELECT} WHERE o.status IN (${statuses.map(() => "?").join(",")}) ORDER BY o.created_at, o.id`
  ).bind(...statuses).all();
  return json({ data: results.map((o) => orderOut(o, viewer.member.id)) });
}

async function createOrder(request, env, _ctx, viewer) {
  const body = await readJson(request);
  const details = {};
  rejectUnknown(body, ["item", "quantity", "notes", "materialsSupplied", "dueOn"], details);
  const item = optText(body, "item", 120, details, { required: true });
  const quantity = body.quantity ?? 1;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) details.quantity = "invalid";
  const notes = optText(body, "notes", 500, details);
  const materials = body.materialsSupplied ?? false;
  if (typeof materials !== "boolean") details.materialsSupplied = "invalid";
  const dueOn = body.dueOn ?? null;
  if (dueOn !== null && !isDate(dueOn)) details.dueOn = "invalid";
  fail(details);
  const now = isoNow();
  const row = await env.DB.prepare(
    `INSERT INTO member_orders (requester_member_id, item, quantity, notes, materials_supplied, due_on, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
  ).bind(viewer.member.id, item, quantity, notes, materials ? 1 : 0, dueOn, now, now).first();
  return json(orderOut(await loadOrder(env, row.id), viewer.member.id), 201);
}

async function claimOrder(_request, env, _ctx, viewer, params) {
  const id = idParam(params.id, "Order");
  const order = await loadOrder(env, id);
  if (order.requester_member_id === viewer.member.id) fail({ order: "not_allowed" });
  const now = isoNow();
  const res = await env.DB.prepare(
    "UPDATE member_orders SET status = 'claimed', claimed_by = ?, claimed_at = ?, updated_at = ? WHERE id = ? AND status = 'open'"
  ).bind(viewer.member.id, now, now, id).run();
  if (!res.meta.changes) throw new HttpError(409, "ALREADY_CLAIMED", "Order is no longer open.");
  return json(orderOut(await loadOrder(env, id), viewer.member.id));
}

async function updateOrder(request, env, _ctx, viewer, params) {
  const id = idParam(params.id, "Order");
  const body = await readJson(request);
  const details = {};
  rejectUnknown(body, ["status"], details);
  if (!["done", "cancelled", "open"].includes(body.status)) details.status = body.status === undefined ? "required" : "invalid";
  fail(details);
  const order = await loadOrder(env, id);
  const change = orderTransition(order, viewer.member.id, body.status);
  const sets = Object.keys(change).map((k) => `${k} = ?`).join(", ");
  // Guard on the status and claimant we read, so a release-and-reclaim in between is not overwritten.
  const res = await env.DB.prepare(`UPDATE member_orders SET ${sets}, updated_at = ? WHERE id = ? AND status = ? AND claimed_by IS ?`)
    .bind(...Object.values(change), isoNow(), id, order.status, order.claimed_by).run();
  if (!res.meta.changes) throw new HttpError(409, "CONFLICT", "Order changed; reload and try again.");
  return json(orderOut(await loadOrder(env, id), viewer.member.id));
}

export const routes = [
  { method: "GET", path: "/api/ops", role: "anonymous", handler: listOps },
  { method: "POST", path: "/api/ops/:id/signup", role: "member", handler: signup },
  { method: "DELETE", path: "/api/ops/:id/signup", role: "member", handler: withdraw },
  { method: "GET", path: "/api/notices", role: "anonymous", handler: listNotices },
  { method: "POST", path: "/api/notices/seen", role: "guest", handler: noticesSeen },
  { method: "POST", path: "/api/notices", role: "lead", handler: createNotice },
  { method: "GET", path: "/api/me/service-record", role: "guest", handler: myServiceRecord },
  { method: "POST", path: "/api/members/:id/service-records", role: "lead", handler: createServiceRecord },
  { method: "GET", path: "/api/orders", role: "member", handler: listOrders },
  { method: "POST", path: "/api/orders", role: "member", handler: createOrder },
  { method: "POST", path: "/api/orders/:id/claim", role: "member", handler: claimOrder },
  { method: "PUT", path: "/api/orders/:id", role: "member", handler: updateOrder },
];
