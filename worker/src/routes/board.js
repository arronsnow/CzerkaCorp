// Applications (Form CZ-114), board queue and decisions, Discord role grant (docs/api.md "Board").
// Business rules are pure exported functions (tested in worker/test/board.test.mjs); handlers do I/O.
// DISCORD_BOT_TOKEN is read only in grantRole() and never logged, audited or returned.

import { HttpError, json, readJson, isoNow, parsePage, pagination } from "../lib/http.js";
import { hmacHex } from "../lib/crypto.js";

const DISCORD_API = "https://discord.com/api/v10";
export const DIVISIONS = ["acquisitions", "security", "logistics", "prospecting", "frontier_ops"];
export const FACTIONS = ["neutral", "imperial", "rebel"];
export const RANKS = ["associate", "senior_associate", "specialist", "supervisor", "division_lead", "director", "chief_executive"];
export const EXPERIENCE = ["brand_new", "played_a_bit", "returning_veteran", "never_logged_off"];
export const AVAILABILITY = ["weekday_evenings", "weekend_evenings", "daytime", "late_night"];
export const TIERS = ["novice", "journeyman", "master", "elite"];
const SLUG_RE = /^[a-z0-9-]{2,32}$/;
const RATE_LIMIT = 3;
const RATE_WINDOW_MS = 24 * 3600 * 1000;
const APP_FIELDS = ["applicantName", "discordHandle", "characterName", "species", "professions", "faction", "game", "server",
  "primaryDivision", "otherDivisions", "availability", "experience", "timezone", "about", "website"];

let zones;
const isTimeZone = (tz) => (zones ||= new Set(Intl.supportedValuesOf("timeZone"))).has(tz) || tz === "UTC";

// ---------- pure helpers ----------

function text(body, key, max, details, required = false) {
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

function codeList(body, key, allowed, max, details) {
  const v = body[key];
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > max || v.some((x) => !allowed.includes(x)) || new Set(v).size !== v.length) {
    details[key] = "invalid";
    return [];
  }
  return v;
}

function professionList(v, details) {
  if (v === undefined || v === null) return [];
  const ok = Array.isArray(v) && v.length <= 8 && v.every((p) =>
    p && typeof p === "object" && !Array.isArray(p)
    && Object.keys(p).every((k) => ["name", "tier", "note"].includes(k))
    && typeof p.name === "string" && p.name.trim() && p.name.trim().length <= 40
    && (p.tier == null || TIERS.includes(p.tier))
    && (p.note == null || (typeof p.note === "string" && p.note.length <= 60)));
  if (!ok) { details.professions = "invalid"; return []; }
  return v.map((p) => ({ name: p.name.trim(), tier: p.tier ?? null, note: p.note?.trim() || null }));
}

// Form CZ-114 body → { value, details }. details empty = valid. `website` is the honeypot, checked by the handler.
export function validateApplication(body) {
  const details = {};
  for (const k of Object.keys(body)) if (!APP_FIELDS.includes(k)) details[k] = "not_allowed";
  const value = {
    applicantName: text(body, "applicantName", 40, details, true),
    discordHandle: text(body, "discordHandle", 40, details),
    characterName: text(body, "characterName", 40, details, true),
    species: text(body, "species", 30, details),
    professions: professionList(body.professions, details),
    faction: body.faction,
    game: body.game ?? "swg",
    server: body.server ?? "restoration",
    primaryDivision: body.primaryDivision,
    otherDivisions: codeList(body, "otherDivisions", DIVISIONS, 4, details),
    availability: codeList(body, "availability", AVAILABILITY, AVAILABILITY.length, details),
    experience: body.experience,
    timezone: text(body, "timezone", 64, details),
    about: text(body, "about", 1000, details),
  };
  for (const [key, allowed] of [["faction", FACTIONS], ["primaryDivision", DIVISIONS], ["experience", EXPERIENCE]]) {
    if (value[key] === undefined || value[key] === null || value[key] === "") details[key] = "required";
    else if (!allowed.includes(value[key])) details[key] = "invalid";
  }
  for (const key of ["game", "server"]) if (typeof value[key] !== "string" || !SLUG_RE.test(value[key])) details[key] = "invalid";
  if (value.timezone && !details.timezone && !isTimeZone(value.timezone)) details.timezone = "invalid";
  if (value.otherDivisions.includes(value.primaryDivision)) details.otherDivisions = "invalid";
  return { value, details };
}

export function validateDecision(body) {
  const details = {};
  for (const k of Object.keys(body)) {
    if (!["decision", "mentorId", "startingRank", "grantRoles", "createDossier", "welcome", "note"].includes(k)) details[k] = "not_allowed";
  }
  if (!["approve", "decline", "needs_reply"].includes(body.decision)) details.decision = body.decision === undefined ? "required" : "invalid";
  const approve = body.decision === "approve";
  const startingRank = body.startingRank ?? null;
  if (startingRank !== null && !RANKS.includes(startingRank)) details.startingRank = "invalid";
  if (approve && startingRank === null) details.startingRank = "required";
  // undefined = "use the division lead"; null = no mentor.
  if (body.mentorId !== undefined && body.mentorId !== null && !Number.isSafeInteger(body.mentorId)) details.mentorId = "invalid";
  for (const k of ["grantRoles", "createDossier", "welcome"]) {
    if (body[k] !== undefined && typeof body[k] !== "boolean") details[k] = "invalid";
  }
  const note = text(body, "note", 500, details);
  return {
    details,
    value: {
      decision: body.decision, startingRank: approve ? startingRank : null, mentorId: approve ? body.mentorId : null,
      grantRoles: approve && body.grantRoles === true, createDossier: approve && body.createDossier === true,
      welcome: approve && body.welcome === true, note,
    },
  };
}

const ids = (v) => String(v || "").split(",").map((s) => s.trim()).filter(Boolean);

// Which Discord roles an approval may grant: the member role (first DISCORD_ROLE_MEMBER id) and the
// primary division's role (DISCORD_DIVISION_ROLES), each only if listed in APPROVE_ROLE_IDS.
// APPROVE_ROLE_IDS with more than two ids is a misconfiguration and grants nothing.
export function planRoleGrant(env, division) {
  const allow = ids(env.APPROVE_ROLE_IDS);
  const divisionRoles = Object.fromEntries(ids(env.DISCORD_DIVISION_ROLES).map((p) => p.split(":").map((s) => s.trim())));
  const wanted = [["member", ids(env.DISCORD_ROLE_MEMBER)[0]], [division, divisionRoles[division]]].filter(([, id]) => id);
  const grant = [], refused = [];
  for (const [label, id] of wanted) {
    if (allow.length <= 2 && allow.includes(id) && /^\d{5,25}$/.test(id) && grant.length < 2) grant.push({ label, id });
    else refused.push(label);
  }
  return { grant, refused };
}

export const labelOf = (code) => (code || "").split("_").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");

// Copy-to-clipboard texts for the board dialog; the bot never sends messages.
export function decisionMessages(app, decision, { rank = null, mentorName = null, welcome = false, appUrl = "" } = {}) {
  const name = app.applicant_name;
  let dm;
  if (decision === "approve") {
    dm = `Welcome to Czerka Corporation, ${name}. Your Form CZ-114 was approved: you start as ${labelOf(rank)}, ${labelOf(app.primary_division)} division.`
      + (mentorName ? ` Your mentor is ${mentorName}; they will reach out.` : "")
      + ` Sign in at ${appUrl}/network/ to finish your dossier.`;
  } else if (decision === "decline") {
    dm = `Thank you for applying to Czerka Corporation, ${name}. The board cannot offer you a contract at this time.`;
  } else {
    dm = `Hello ${name}, the board has a question about your Form CZ-114 before it can decide. Please reply to this message.`;
  }
  const post = decision === "approve" && welcome
    ? `Please welcome ${name} to the ${labelOf(app.primary_division)} division as our newest ${labelOf(rank)}.`
    : null;
  return { dm, welcome: post };
}

// ---------- shared ----------

function fail(details, message = "Invalid request.") {
  if (Object.keys(details).length) throw new HttpError(422, "VALIDATION_ERROR", message, details);
}

const APP_SELECT = `SELECT a.*, m.display_name AS mentor_name, m.title AS mentor_title, d.display_name AS decider_name
  FROM applications a LEFT JOIN members m ON m.id = a.mentor_member_id LEFT JOIN members d ON d.id = a.decided_by`;

const parseList = (s) => { try { return JSON.parse(s); } catch { return []; } };

export const applicationOut = (a) => ({
  id: a.id, status: a.status, applicantName: a.applicant_name, discordHandle: a.discord_handle, hasDiscordId: !!a.discord_id,
  characterName: a.character_name, species: a.species, professions: parseList(a.professions), faction: a.faction,
  game: a.game, server: a.server, primaryDivision: a.primary_division, otherDivisions: parseList(a.other_divisions),
  availability: parseList(a.availability), experience: a.experience, timezone: a.timezone, about: a.about,
  mentor: a.mentor_member_id ? { id: a.mentor_member_id, displayName: a.mentor_name, title: a.mentor_title } : null,
  startingRank: a.starting_rank, decidedBy: a.decided_by ? { id: a.decided_by, displayName: a.decider_name } : null,
  decidedAt: a.decided_at, decisionNote: a.decision_note, memberId: a.member_id, createdAt: a.created_at,
});

async function audit(env, viewer, action, targetType, targetId, detail) {
  await env.DB.prepare(
    "INSERT INTO audit_log (actor_member_id, actor_label, action, target_type, target_id, detail) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(viewer.member.id, viewer.member.display_name, action, targetType, String(targetId), JSON.stringify(detail)).run();
}

// ---------- POST /api/applications ----------

async function submitApplication(request, env, _ctx, viewer) {
  const body = await readJson(request);
  // Honeypot: pretend success, store nothing.
  if (body.website !== undefined && body.website !== null && body.website !== "") {
    return json({ id: 1000 + Math.floor(Math.random() * 9000), status: "new" }, 201);
  }
  const { value: v, details } = validateApplication(body);
  fail(details, "Please check the highlighted fields.");

  const ipHash = await hmacHex(env.SESSION_PEPPER, `ip:${request.headers.get("CF-Connecting-IP") || "unknown"}`);
  const since = new Date(Date.now() - RATE_WINDOW_MS).toISOString().replace(/\.\d{3}Z$/, "Z");
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n, MIN(created_at) AS oldest FROM applications WHERE ip_hash = ? AND created_at > ?")
    .bind(ipHash, since).first();
  if (recent.n >= RATE_LIMIT) {
    const retry = Math.max(60, Math.ceil((Date.parse(recent.oldest) + RATE_WINDOW_MS - Date.now()) / 1000));
    throw new HttpError(429, "RATE_LIMITED", "Too many applications from this network. Try again later.", undefined, { "Retry-After": String(retry) });
  }

  const discordId = viewer.member ? viewer.member.discord_id : null; // from the session, never the body
  const open = "SELECT id FROM applications WHERE discord_id = ? AND status IN ('new','needs_reply')";
  if (discordId && await env.DB.prepare(open).bind(discordId).first()) {
    throw new HttpError(409, "APPLICATION_OPEN", "You already have an application under review.");
  }
  const now = isoNow();
  let row;
  try {
    row = await env.DB.prepare(
      `INSERT INTO applications (applicant_name, discord_id, discord_handle, character_name, species, professions, faction,
         game, server, primary_division, other_divisions, availability, experience, timezone, about, ip_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id, status`
    ).bind(v.applicantName, discordId, v.discordHandle, v.characterName, v.species, JSON.stringify(v.professions), v.faction,
      v.game, v.server, v.primaryDivision, JSON.stringify(v.otherDivisions), JSON.stringify(v.availability), v.experience,
      v.timezone, v.about, ipHash, now, now).first();
  } catch (err) {
    if (/UNIQUE/i.test(String(err && err.message))) throw new HttpError(409, "APPLICATION_OPEN", "You already have an application under review.");
    throw err;
  }
  return json({ id: row.id, status: row.status }, 201);
}

// ---------- GET /api/board/applications ----------

const STATUS_FILTERS = { open: ["new", "needs_reply"], new: ["new"], needs_reply: ["needs_reply"], approved: ["approved"], declined: ["declined"] };

async function listApplications(request, env) {
  const url = new URL(request.url);
  const raw = url.searchParams.get("status") || "open";
  const statuses = STATUS_FILTERS[raw];
  if (!statuses) throw new HttpError(400, "BAD_REQUEST", "Invalid status.");
  const { page, pageSize, offset } = parsePage(url);
  const marks = statuses.map(() => "?").join(",");
  const order = raw === "open" || raw === "new" || raw === "needs_reply" ? "ASC" : "DESC";
  const [rows, total, counts, mentors] = await env.DB.batch([
    env.DB.prepare(`${APP_SELECT} WHERE a.status IN (${marks}) ORDER BY a.created_at ${order}, a.id ${order} LIMIT ? OFFSET ?`)
      .bind(...statuses, pageSize, offset),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM applications WHERE status IN (${marks})`).bind(...statuses),
    env.DB.prepare(`SELECT SUM(status IN ('new','needs_reply')) AS open, SUM(status = 'approved') AS approved,
                           SUM(status = 'declined') AS declined FROM applications`),
    env.DB.prepare("SELECT id, display_name, title, primary_division FROM members WHERE role IN ('lead','director') ORDER BY display_name"),
  ]);
  const c = counts.results[0] || {};
  return json({
    data: rows.results.map(applicationOut),
    pagination: pagination(page, pageSize, total.results[0].n),
    counts: { open: c.open || 0, approved: c.approved || 0, declined: c.declined || 0 },
    mentors: mentors.results.map((m) => ({ id: m.id, displayName: m.display_name, title: m.title, primaryDivision: m.primary_division })),
  });
}

// ---------- POST /api/board/applications/:id/decision ----------

// One PUT per role. Returns "ok" | "NOT_IN_GUILD" | "DISCORD_ERROR"; never throws.
async function grantRole(env, discordId, roleId) {
  try {
    const res = await fetch(`${DISCORD_API}/guilds/${env.DISCORD_GUILD_ID}/members/${discordId}/roles/${roleId}`, {
      method: "PUT",
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, "X-Audit-Log-Reason": "Czerka board approval" },
    });
    if (res.ok) return "ok";
    if (res.status === 404) return "NOT_IN_GUILD";
    console.error("discord role grant failed:", res.status);
    return "DISCORD_ERROR";
  } catch (err) {
    console.error("discord role grant failed:", err && err.name);
    return "DISCORD_ERROR";
  }
}

async function grantRoles(env, viewer, app) {
  const discordId = app.discord_id;
  if (!discordId || !/^\d{5,25}$/.test(discordId)) return { status: "skipped", roles: [], reason: "NO_DISCORD_ID" };
  const { grant, refused } = planRoleGrant(env, app.primary_division);
  let result;
  if (!grant.length) {
    result = { status: "skipped", roles: [], reason: "NOT_ALLOWED" };
  } else if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_GUILD_ID) {
    result = { status: "failed", roles: [], reason: "DISCORD_ERROR" };
  } else {
    const granted = [];
    let reason = null;
    for (const r of grant) {
      const out = await grantRole(env, discordId, r.id);
      if (out === "ok") granted.push(r.label);
      else reason ||= out;
    }
    const status = granted.length === grant.length ? "granted" : granted.length ? "partial" : "failed";
    result = { status, roles: granted, reason };
  }
  await audit(env, viewer, "discord.role_grant", "application", app.id, {
    status: result.status === "failed" ? "role_grant_failed" : result.status,
    granted: result.roles, refused, reason: result.reason,
  });
  return result;
}

async function createDossier(env, viewer, app, mentorId, rank) {
  if (!app.discord_id) return { status: "skipped", memberId: null, reason: "NO_DISCORD_ID" };
  const now = isoNow();
  const existing = await env.DB.prepare("SELECT id FROM members WHERE discord_id = ?").bind(app.discord_id).first();
  let memberId, status;
  if (existing) {
    memberId = existing.id;
    status = "exists";
    await env.DB.prepare(
      "UPDATE members SET rank = ?, primary_division = ?, mentor_member_id = ?, joined_at = ?, updated_at = ? WHERE id = ?"
    ).bind(rank, app.primary_division, mentorId, now, now, memberId).run();
  } else {
    status = "created";
    const row = await env.DB.prepare(
      `INSERT INTO members (discord_id, discord_username, display_name, rank, primary_division, divisions, mentor_member_id, timezone, joined_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
    ).bind(app.discord_id, app.discord_handle || app.applicant_name, app.applicant_name, rank, app.primary_division,
      app.other_divisions, mentorId, app.timezone, now).first();
    memberId = row.id;
  }
  // Character from the form, also for members who already signed in. Primary only if they have none;
  // skipped silently if the name is already claimed or they are at the 20-character cap.
  await env.DB.prepare(
    `INSERT INTO characters (member_id, game, server, name, species, professions, faction, is_primary)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, NOT EXISTS (SELECT 1 FROM characters WHERE member_id = ?1 AND is_primary = 1)
     WHERE (SELECT COUNT(*) FROM characters WHERE member_id = ?1) < 20
     ON CONFLICT DO NOTHING`
  ).bind(memberId, app.game, app.server, app.character_name, app.species, app.professions, app.faction).run();
  await env.DB.prepare("UPDATE applications SET member_id = ? WHERE id = ?").bind(memberId, app.id).run();
  await audit(env, viewer, "dossier.create", "member", memberId, { applicationId: app.id, status });
  return { status, memberId, reason: null };
}

async function decide(request, env, _ctx, viewer, params) {
  if (!/^\d{1,15}$/.test(params.id)) throw new HttpError(404, "NOT_FOUND", "Application not found.");
  const id = Number(params.id);
  const { value: d, details } = validateDecision(await readJson(request));
  fail(details);

  const before = await env.DB.prepare(`${APP_SELECT} WHERE a.id = ?`).bind(id).first();
  if (!before) throw new HttpError(404, "NOT_FOUND", "Application not found.");
  if (before.status !== "new" && before.status !== "needs_reply") throw new HttpError(409, "ALREADY_DECIDED", "This application was already decided.");

  let mentorId = null;
  if (d.decision === "approve") {
    if (d.mentorId === undefined) {
      const lead = await env.DB.prepare("SELECT id FROM members WHERE role = 'lead' AND primary_division = ? ORDER BY id LIMIT 1")
        .bind(before.primary_division).first();
      mentorId = lead ? lead.id : null;
    } else if (d.mentorId !== null) {
      const m = await env.DB.prepare("SELECT id FROM members WHERE id = ? AND role IN ('lead','director')").bind(d.mentorId).first();
      if (!m) fail({ mentorId: "invalid" });
      mentorId = m.id;
    }
  }

  const status = { approve: "approved", decline: "declined", needs_reply: "needs_reply" }[d.decision];
  const final = status !== "needs_reply";
  const now = isoNow();
  const res = await env.DB.prepare(
    `UPDATE applications SET status = ?, mentor_member_id = ?, starting_rank = ?, decision_note = ?,
       decided_by = ?, decided_at = ?, ip_hash = CASE WHEN ? THEN NULL ELSE ip_hash END, updated_at = ?
     WHERE id = ? AND status IN ('new','needs_reply')`
  ).bind(status, mentorId, d.startingRank, d.note, final ? viewer.member.id : null, final ? now : null, final ? 1 : 0, now, id).run();
  if (!res.meta.changes) throw new HttpError(409, "ALREADY_DECIDED", "This application was already decided.");
  await audit(env, viewer, `application.${d.decision}`, "application", id, {
    before: { status: before.status, mentorId: before.mentor_member_id, startingRank: before.starting_rank },
    after: { status, mentorId, startingRank: d.startingRank, grantRoles: d.grantRoles, createDossier: d.createDossier },
    note: d.note,
  });

  // The decision is committed; failures below are reported, never rolled back.
  let dossier = { status: "skipped", memberId: null, reason: null };
  if (d.createDossier) {
    try {
      dossier = await createDossier(env, viewer, before, mentorId, d.startingRank);
    } catch (err) {
      console.error("dossier create failed:", err && err.message);
      dossier = { status: "failed", memberId: null, reason: "DB_ERROR" };
    }
  }
  const roleGrant = d.grantRoles ? await grantRoles(env, viewer, before) : { status: "skipped", roles: [], reason: null };

  const after = await env.DB.prepare(`${APP_SELECT} WHERE a.id = ?`).bind(id).first();
  return json({
    application: applicationOut(after),
    dossier,
    roleGrant,
    messages: decisionMessages(before, d.decision, {
      rank: d.startingRank, mentorName: after.mentor_name, welcome: d.welcome, appUrl: env.APP_URL || "",
    }),
  });
}

export const routes = [
  { method: "POST", path: "/api/applications", role: "anonymous", handler: submitApplication },
  { method: "GET", path: "/api/board/applications", role: "director", handler: listApplications },
  { method: "POST", path: "/api/board/applications/:id/decision", role: "director", handler: decide },
];
