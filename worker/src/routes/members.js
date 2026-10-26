// Members, dossiers, characters, privacy, directory (docs/api.md "Members", data-model.md "Filtering rule").
// Handler contract: handler(request, env, ctx, viewer, params) -> Response
//   viewer = { member: raw members row | null, role, sessionId | null }; params = path params (strings).
//   index.js already enforced `role`, CSRF and the body-size header. Members only ever write rows WHERE member_id = viewer.member.id.
// Validation and privacy filtering are pure exported functions (worker/test/members.test.mjs).

import { HttpError, json, noContent, readJson, parsePage, pagination, isoNow } from "../lib/http.js";
import { roleAtLeast } from "../lib/roles.js";
import { clearCookies } from "../auth.js";

// ---------- enums & limits ----------

export const DIVISIONS = ["acquisitions", "security", "logistics", "prospecting", "frontier_ops"];
export const FACTIONS = ["neutral", "imperial", "rebel"];
export const FACTION_STATUSES = ["covert", "declared", "on_leave"];
export const TIERS = ["novice", "journeyman", "master", "elite"];
export const VISIBILITIES = ["public", "members", "hidden"];
// API key → DB `field` value.
export const PRIVACY_FIELDS = {
  characters: "characters", biography: "biography", discord: "discord",
  timezone: "timezone", serviceRecord: "service_record", opSignups: "op_signups",
};
export const DEFAULT_PRIVACY = {
  characters: "public", biography: "public", discord: "members",
  timezone: "members", serviceRecord: "members", opSignups: "members",
};
export const HIDDEN = Object.freeze({ hidden: true });
const MAX_CHARACTERS = 20;
const SLUG = /^[a-z0-9-]{2,32}$/;
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/; // \t and \n allowed (biographies)
const ID = /^\d{1,15}$/;

let zones;
const isTimeZone = (tz) => {
  zones ||= new Set([...Intl.supportedValuesOf("timeZone"), "UTC"]);
  return zones.has(tz);
};

// ---------- validation helpers ----------

const fail = (details, message = "Some fields are invalid.") => {
  throw new HttpError(422, "VALIDATION_ERROR", message, details);
};

function rejectUnknown(body, allowed, details) {
  for (const k of Object.keys(body)) if (!allowed.includes(k)) details[k] = "not_allowed";
}

// Trimmed string ≤ max. Returns undefined when absent; null for null/"" on nullable fields.
function text(details, key, v, max, { required = false, nullable = true, multiline = false } = {}) {
  if (v === undefined) { if (required) details[key] = "required"; return undefined; }
  if (v === null) { if (!nullable) details[key] = required ? "required" : "invalid"; return null; }
  if (typeof v !== "string") { details[key] = "invalid"; return undefined; }
  const s = v.trim();
  if (!s) { if (!nullable) details[key] = "required"; return null; }
  if (s.length > max) { details[key] = "too_long"; return undefined; }
  if (CONTROL.test(s) || (!multiline && /[\n\t]/.test(s))) { details[key] = "invalid"; return undefined; }
  return s;
}

function oneOf(details, key, v, values, { nullable = false, required = false } = {}) {
  if (v === undefined) { if (required) details[key] = "required"; return undefined; }
  if (v === null && nullable) return null;
  if (!values.includes(v)) { details[key] = v === null && required ? "required" : "invalid"; return undefined; }
  return v;
}

function bool(details, key, v) {
  if (v === undefined) return undefined;
  if (typeof v !== "boolean") { details[key] = "invalid"; return undefined; }
  return v;
}

// PUT /api/me/dossier body → { column: value } (JSON columns already stringified).
// `current` is the members row, used to keep `divisions` free of the primary division.
export function validateDossier(body, current = {}) {
  const details = {};
  rejectUnknown(body, ["displayName", "biography", "timezone", "primaryDivision", "divisions", "activities", "isListed"], details);
  const set = {};
  const displayName = text(details, "displayName", body.displayName, 40, { nullable: false });
  if (displayName !== undefined) set.display_name = displayName;
  const biography = text(details, "biography", body.biography, 2000, { multiline: true });
  if (biography !== undefined) set.biography = biography;

  if (body.timezone !== undefined) {
    if (body.timezone === null || body.timezone === "") set.timezone = null;
    else if (typeof body.timezone === "string" && body.timezone.length <= 64 && isTimeZone(body.timezone)) set.timezone = body.timezone;
    else details.timezone = "invalid";
  }

  const primary = oneOf(details, "primaryDivision", body.primaryDivision, DIVISIONS, { nullable: true });
  if (primary !== undefined) set.primary_division = primary;

  let divisions;
  if (body.divisions !== undefined) {
    if (!Array.isArray(body.divisions) || body.divisions.some((d) => !DIVISIONS.includes(d))) details.divisions = "invalid";
    else divisions = [...new Set(body.divisions)];
  }
  // Keep additional divisions disjoint from the (possibly new) primary.
  const effectivePrimary = primary !== undefined ? primary : current.primary_division ?? null;
  if (divisions === undefined && primary !== undefined && current.divisions) divisions = parseJson(current.divisions, []);
  if (divisions !== undefined) {
    divisions = divisions.filter((d) => d !== effectivePrimary);
    if (divisions.length > 5) details.divisions = "too_long";
    else set.divisions = JSON.stringify(divisions);
  }

  if (body.activities !== undefined) {
    if (!Array.isArray(body.activities)) details.activities = "invalid";
    else if (body.activities.length > 10) details.activities = "too_long";
    else {
      const sub = {};
      const items = body.activities.map((a, i) => text(sub, i, a, 30, { nullable: false }));
      if (Object.keys(sub).length) details.activities = Object.values(sub)[0];
      else set.activities = JSON.stringify([...new Set(items)]);
    }
  }

  const isListed = bool(details, "isListed", body.isListed);
  if (isListed !== undefined) set.is_listed = isListed ? 1 : 0;

  if (Object.keys(details).length) fail(details);
  return set;
}

function professions(details, v) {
  if (v === undefined) return undefined;
  if (v === null) return [];
  if (!Array.isArray(v)) { details.professions = "invalid"; return undefined; }
  if (v.length > 8) { details.professions = "too_long"; return undefined; }
  const out = [];
  for (const p of v) {
    const sub = {};
    if (!p || typeof p !== "object" || Array.isArray(p)) { details.professions = "invalid"; return undefined; }
    rejectUnknown(p, ["name", "tier", "note"], sub);
    const name = text(sub, "name", p.name, 40, { required: true, nullable: false });
    const tier = oneOf(sub, "tier", p.tier ?? null, TIERS, { nullable: true });
    const note = text(sub, "note", p.note, 60);
    if (Object.keys(sub).length) { details.professions = Object.values(sub)[0]; return undefined; }
    out.push({ name, tier, note: note ?? null });
  }
  return out;
}

// Character input → { column: value }. partial = PUT (only present fields).
export function validateCharacter(body, { partial = false } = {}) {
  const details = {};
  rejectUnknown(body, ["game", "server", "name", "species", "professions", "faction", "factionStatus", "home", "biography", "isPrimary"], details);
  const required = !partial;
  const set = {};
  for (const key of ["game", "server"]) {
    const v = body[key];
    if (v === undefined) { if (required) details[key] = "required"; continue; }
    const s = typeof v === "string" ? v.trim().toLowerCase() : null;
    if (s === null || !SLUG.test(s)) details[key] = s === "" || v === null ? "required" : "invalid";
    else set[key] = s;
  }
  const put = (col, v) => { if (v !== undefined) set[col] = v; };
  put("name", text(details, "name", body.name, 40, { required, nullable: false }));
  put("species", text(details, "species", body.species, 30));
  const profs = professions(details, body.professions);
  if (profs !== undefined) set.professions = JSON.stringify(profs);
  put("faction", oneOf(details, "faction", body.faction, FACTIONS, { required }));
  put("faction_status", oneOf(details, "factionStatus", body.factionStatus, FACTION_STATUSES, { nullable: true }));
  put("home", text(details, "home", body.home, 60));
  put("biography", text(details, "biography", body.biography, 600, { multiline: true }));
  const isPrimary = bool(details, "isPrimary", body.isPrimary);
  if (isPrimary !== undefined) set.is_primary = isPrimary ? 1 : 0;
  if (Object.keys(details).length) fail(details, details.name === "required" ? "Character name is required." : undefined);
  return set;
}

// PUT /api/me/privacy body → { apiKey: visibility }.
export function validatePrivacy(body) {
  const details = {};
  rejectUnknown(body, Object.keys(PRIVACY_FIELDS), details);
  const out = {};
  for (const k of Object.keys(PRIVACY_FIELDS)) {
    if (body[k] === undefined) continue;
    if (VISIBILITIES.includes(body[k])) out[k] = body[k];
    else details[k] = "invalid";
  }
  if (Object.keys(details).length) fail(details);
  return out;
}

const bad = (message) => new HttpError(400, "BAD_REQUEST", message);

// GET /api/directory query → filters. Bad values are 400 (query params, not a body).
export function parseDirectoryQuery(url) {
  const sp = url.searchParams;
  const get = (k) => { const v = (sp.get(k) || "").trim(); return v || null; };
  const f = { q: get("q"), division: get("division"), profession: get("profession"), faction: get("faction"), game: get("game") };
  if (f.q && (f.q.length < 2 || f.q.length > 40)) throw bad("Search must be 2–40 characters.");
  if (f.division && !DIVISIONS.includes(f.division)) throw bad("Unknown division.");
  if (f.faction && !FACTIONS.includes(f.faction)) throw bad("Unknown faction.");
  if (f.game && !SLUG.test(f.game)) throw bad("Unknown game.");
  if (f.profession && f.profession.length > 40) throw bad("Profession filter too long.");
  for (const k of ["q", "profession"]) if (f[k] && CONTROL.test(f[k])) throw bad(`Invalid ${k}.`);
  return { ...f, ...parsePage(url) };
}

// ---------- privacy (pure) ----------

export function privacyFromRows(rows) {
  const out = { ...DEFAULT_PRIVACY };
  const byDb = Object.fromEntries(Object.entries(PRIVACY_FIELDS).map(([k, v]) => [v, k]));
  for (const r of rows || []) if (byDb[r.field] && VISIBILITIES.includes(r.visibility)) out[byDb[r.field]] = r.visibility;
  return out;
}

// owner → everything; member/lead/director → "members"; anyone else → "public".
export function viewerLevel(viewer, subjectId) {
  if (viewer && viewer.member && viewer.member.id === subjectId) return "owner";
  return viewer && roleAtLeast(viewer.role, "member") ? "members" : "public";
}

export function canSee(visibility, level) {
  return level === "owner" || visibility === "public" || (visibility === "members" && level === "members");
}

// Privacy-filters a full dossier for `viewer`. Withheld values become { hidden: true } and are listed in hiddenFields.
export function filterDossier({ member, characters, serviceRecord, stats, privacy }, viewer) {
  const level = viewerLevel(viewer, member.id);
  const director = viewer && viewer.role === "director";
  const sees = (k) => canSee(privacy[k], level) || (director && (k === "discord" || k === "timezone"));
  const hiddenFields = [];
  const pick = (k, v) => (sees(k) ? v : (hiddenFields.push(k), HIDDEN));
  const out = {
    member: {
      ...member,
      primaryCharacter: sees("characters") ? member.primaryCharacter : HIDDEN,
      discordUsername: pick("discord", member.discordUsername),
      timezone: pick("timezone", member.timezone),
      biography: pick("biography", member.biography),
    },
    characters: pick("characters", characters),
    serviceRecord: pick("serviceRecord", serviceRecord),
    stats: sees("serviceRecord") ? stats : HIDDEN, // stats follow serviceRecord visibility
    hiddenFields,
    isOwner: level === "owner",
  };
  return out;
}

// 7 checks (docs/api.md GET /api/me/dossier).
export function completeness(member, characters) {
  const primary = characters.find((c) => c.isPrimary);
  const checks = {
    primaryCharacter: !!primary,
    primaryDivision: !!member.primaryDivision,
    biography: !!member.biography,
    timezone: !!member.timezone,
    activities: member.activities.length > 0,
    altCharacters: characters.some((c) => !c.isPrimary),
    primaryProfession: !!primary && primary.professions.length > 0,
  };
  const missing = Object.keys(checks).filter((k) => !checks[k]);
  return { percent: Math.round(((7 - missing.length) / 7) * 100), missing };
}

// ---------- row mappers ----------

function parseJson(s, fallback) {
  try { return JSON.parse(s); } catch { return fallback; }
}

export const employeeNo = (id) => `CZ-${String(id).padStart(4, "0")}`;
const avatarUrl = (m) => (m.avatar_hash ? `https://cdn.discordapp.com/avatars/${m.discord_id}/${m.avatar_hash}.png` : null);

export function characterOut(r) {
  return {
    id: r.id, game: r.game, server: r.server, name: r.name, species: r.species,
    professions: parseJson(r.professions, []), faction: r.faction, factionStatus: r.faction_status,
    home: r.home, biography: r.biography, isPrimary: !!r.is_primary, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function memberSummary(m, primary) {
  return {
    id: m.id, employeeNo: employeeNo(m.id), displayName: m.display_name, avatarUrl: avatarUrl(m),
    rank: m.rank, title: m.title, primaryDivision: m.primary_division, divisions: parseJson(m.divisions, []),
    primaryCharacter: primary
      ? { name: primary.name, game: primary.game, server: primary.server, faction: primary.faction, professions: primary.professions }
      : null,
  };
}

// ---------- data access ----------

async function loadCharacters(env, memberId) {
  const { results } = await env.DB.prepare(
    "SELECT * FROM characters WHERE member_id = ? ORDER BY is_primary DESC, created_at, id"
  ).bind(memberId).all();
  return results.map(characterOut);
}

async function loadPrivacy(env, memberId) {
  const { results } = await env.DB.prepare("SELECT field, visibility FROM dossier_fields_privacy WHERE member_id = ?")
    .bind(memberId).all();
  return privacyFromRows(results);
}

async function loadMentor(env, mentorId) {
  if (!mentorId) return null;
  const m = await env.DB.prepare("SELECT id, display_name, title FROM members WHERE id = ?").bind(mentorId).first();
  return m ? { id: m.id, displayName: m.display_name, title: m.title } : null;
}

async function opsAttended(env, memberId) {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM service_records WHERE member_id = ? AND kind = 'op_attended'")
    .bind(memberId).first();
  return r ? r.n : 0;
}

// Full, unfiltered dossier parts for a members row.
async function loadDossier(env, m) {
  const [characters, privacy, mentor, attended] = await Promise.all([
    loadCharacters(env, m.id), loadPrivacy(env, m.id), loadMentor(env, m.mentor_member_id), opsAttended(env, m.id),
  ]);
  const primary = characters.find((c) => c.isPrimary) || null;
  const member = {
    ...memberSummary(m, primary), discordUsername: m.discord_username, timezone: m.timezone, biography: m.biography,
    activities: parseJson(m.activities, []), isListed: !!m.is_listed, joinedAt: m.joined_at, mentor,
  };
  return { member, characters, privacy, stats: { opsAttended: attended } };
}

const loadMember = (env, id) => env.DB.prepare("SELECT * FROM members WHERE id = ?").bind(id).first();
const isUnique = (err) => /UNIQUE constraint failed/i.test(String(err && err.message));

// Map a dynamic { column: value } object (columns come only from the validators' allowlists) to SET.
function setClause(set) {
  const cols = Object.keys(set);
  return { sql: cols.map((c) => `${c} = ?`).join(", "), binds: cols.map((c) => set[c]) };
}

// ---------- handlers: /api/me ----------

async function getMe(_request, env, _ctx, viewer) {
  if (!viewer.member) return json({ authenticated: false });
  const m = viewer.member;
  const audiences = roleAtLeast(viewer.role, "member") ? ["public", "members", "employees"] : ["public", "members"];
  const now = isoNow();
  const [primaryRow, unread, application] = await Promise.all([
    env.DB.prepare("SELECT * FROM characters WHERE member_id = ? AND is_primary = 1").bind(m.id).first(),
    env.DB.prepare(
      `SELECT COUNT(*) AS n FROM notices
        WHERE audience IN (SELECT value FROM json_each(?)) AND (expires_at IS NULL OR expires_at > ?)
          AND (? IS NULL OR published_at > ?)`
    ).bind(JSON.stringify(audiences), now, m.notices_seen_at, m.notices_seen_at).first(),
    env.DB.prepare("SELECT id, status FROM applications WHERE discord_id = ? ORDER BY created_at DESC, id DESC LIMIT 1")
      .bind(m.discord_id).first(),
  ]);
  return json({
    authenticated: true,
    role: viewer.role,
    member: {
      ...memberSummary(m, primaryRow ? characterOut(primaryRow) : null),
      discordUsername: m.discord_username, timezone: m.timezone, joinedAt: m.joined_at,
    },
    unreadNotices: unread ? unread.n : 0,
    application: application ? { id: application.id, status: application.status } : null,
  });
}

async function deleteMe(request, env, _ctx, viewer) {
  const body = await readJson(request);
  const details = {};
  rejectUnknown(body, ["confirm"], details);
  if (body.confirm !== "DELETE") details.confirm = body.confirm === undefined ? "required" : "invalid";
  if (Object.keys(details).length) fail(details, 'Type "DELETE" to confirm.');
  const id = viewer.member.id;
  // Audit row carries no personal data (data-model.md "Account deletion").
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO audit_log (actor_member_id, actor_label, action, target_type, target_id) VALUES (NULL, 'Member (self)', 'member.delete', 'member', ?)"
    ).bind(String(id)),
    env.DB.prepare("DELETE FROM members WHERE id = ?").bind(id),
  ]);
  const res = noContent();
  for (const c of clearCookies(new URL(request.url).hostname)) res.headers.append("Set-Cookie", c);
  return res;
}

async function ownDossierBody(env, memberId) {
  const m = await loadMember(env, memberId);
  if (!m) throw new HttpError(401, "UNAUTHENTICATED", "Sign in required.");
  const d = await loadDossier(env, m);
  return { member: d.member, characters: d.characters, privacy: d.privacy, stats: d.stats, completeness: completeness(d.member, d.characters) };
}

async function getMyDossier(_request, env, _ctx, viewer) {
  return json(await ownDossierBody(env, viewer.member.id));
}

async function putMyDossier(request, env, _ctx, viewer) {
  const body = await readJson(request);
  const current = await loadMember(env, viewer.member.id);
  const set = validateDossier(body, current || {});
  if (Object.keys(set).length) {
    const { sql, binds } = setClause({ ...set, updated_at: isoNow() });
    await env.DB.prepare(`UPDATE members SET ${sql} WHERE id = ?`).bind(...binds, viewer.member.id).run();
  }
  return json(await ownDossierBody(env, viewer.member.id));
}

// ---------- handlers: characters ----------

// Same member + game + name → duplicate_character; another member on the same game + server → NAME_TAKEN (ADR-006).
async function assertNameFree(env, memberId, { game, server, name }, excludeId = 0) {
  const { results } = await env.DB.prepare(
    "SELECT member_id, server FROM characters WHERE game = ? AND name = ? COLLATE NOCASE AND id != ?"
  ).bind(game, name, excludeId).all();
  if (results.some((r) => r.member_id === memberId)) {
    throw new HttpError(409, "duplicate_character",
      `You already list a character named "${name}" for this game. Edit that character instead of adding it again.`,
      { name: "duplicate" });
  }
  if (results.some((r) => r.server === server)) {
    throw new HttpError(409, "NAME_TAKEN",
      `Another member already lists "${name}" on this server. If it's yours, contact Personnel to resolve it.`,
      { name: "taken" });
  }
}

const nameConflict = () => new HttpError(409, "NAME_TAKEN", "That character name is already listed on this server.", { name: "taken" });

async function loadOwnCharacter(env, viewer, rawId) {
  if (!ID.test(rawId)) throw new HttpError(404, "NOT_FOUND", "Character not found.");
  const row = await env.DB.prepare("SELECT * FROM characters WHERE id = ? AND member_id = ?")
    .bind(Number(rawId), viewer.member.id).first();
  if (!row) throw new HttpError(404, "NOT_FOUND", "Character not found.");
  return row;
}

async function listMyCharacters(_request, env, _ctx, viewer) {
  return json({ data: await loadCharacters(env, viewer.member.id) });
}

async function createCharacter(request, env, _ctx, viewer) {
  const memberId = viewer.member.id;
  const set = validateCharacter(await readJson(request));
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM characters WHERE member_id = ?").bind(memberId).first();
  // shortcut: count-then-insert can race past 20 under concurrent posts by one member; harmless soft cap.
  if (n >= MAX_CHARACTERS) fail({ characters: "too_long" }, `You can list at most ${MAX_CHARACTERS} characters.`);
  await assertNameFree(env, memberId, set);
  if (n === 0) set.is_primary = 1;
  const now = isoNow();
  const row = { professions: "[]", is_primary: 0, ...set, member_id: memberId, created_at: now, updated_at: now };
  const cols = Object.keys(row);
  const insert = env.DB.prepare(
    `INSERT INTO characters (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")}) RETURNING *`
  ).bind(...cols.map((c) => row[c]));
  let results;
  try {
    results = row.is_primary
      ? await env.DB.batch([
        env.DB.prepare("UPDATE characters SET is_primary = 0, updated_at = ? WHERE member_id = ? AND is_primary = 1").bind(now, memberId),
        insert,
      ])
      : [await insert.all()];
  } catch (err) {
    if (isUnique(err)) throw nameConflict();
    throw err;
  }
  return json(characterOut(results[results.length - 1].results[0]), 201);
}

async function updateCharacter(request, env, _ctx, viewer, params) {
  const memberId = viewer.member.id;
  const current = await loadOwnCharacter(env, viewer, params.id);
  const set = validateCharacter(await readJson(request), { partial: true });
  if (set.is_primary === 0 && current.is_primary) {
    fail({ isPrimary: "invalid" }, "Promote another character to primary instead.");
  }
  if (set.is_primary === 0 || (set.is_primary === 1 && current.is_primary)) delete set.is_primary;
  if (set.name !== undefined || set.game !== undefined || set.server !== undefined) {
    await assertNameFree(env, memberId, { game: current.game, server: current.server, name: current.name, ...set }, current.id);
  }
  if (!Object.keys(set).length) return json(characterOut(current));
  const now = isoNow();
  const { sql, binds } = setClause({ ...set, updated_at: now });
  const stmts = [];
  if (set.is_primary === 1) {
    stmts.push(env.DB.prepare("UPDATE characters SET is_primary = 0, updated_at = ? WHERE member_id = ? AND is_primary = 1").bind(now, memberId));
  }
  stmts.push(env.DB.prepare(`UPDATE characters SET ${sql} WHERE id = ? AND member_id = ? RETURNING *`).bind(...binds, current.id, memberId));
  let results;
  try {
    results = await env.DB.batch(stmts);
  } catch (err) {
    if (isUnique(err)) throw nameConflict();
    throw err;
  }
  return json(characterOut(results[results.length - 1].results[0]));
}

async function deleteCharacter(_request, env, _ctx, viewer, params) {
  const memberId = viewer.member.id;
  const current = await loadOwnCharacter(env, viewer, params.id);
  // Signups referencing it keep their row (FK ON DELETE SET NULL). Promote the oldest remaining if no primary is left.
  await env.DB.batch([
    env.DB.prepare("DELETE FROM characters WHERE id = ? AND member_id = ?").bind(current.id, memberId),
    env.DB.prepare(
      `UPDATE characters SET is_primary = 1, updated_at = ?
        WHERE id = (SELECT id FROM characters WHERE member_id = ? ORDER BY created_at, id LIMIT 1)
          AND NOT EXISTS (SELECT 1 FROM characters WHERE member_id = ? AND is_primary = 1)`
    ).bind(isoNow(), memberId, memberId),
  ]);
  return noContent();
}

// ---------- handlers: privacy ----------

async function putPrivacy(request, env, _ctx, viewer) {
  const memberId = viewer.member.id;
  const changes = validatePrivacy(await readJson(request));
  const stmts = Object.entries(changes).map(([k, vis]) => env.DB.prepare(
    `INSERT INTO dossier_fields_privacy (member_id, field, visibility) VALUES (?, ?, ?)
     ON CONFLICT(member_id, field) DO UPDATE SET visibility = excluded.visibility`
  ).bind(memberId, PRIVACY_FIELDS[k], vis));
  if (stmts.length) await env.DB.batch(stmts);
  return json(await loadPrivacy(env, memberId));
}

// ---------- handlers: directory & public dossiers ----------

const CHAR_VIS = "COALESCE((SELECT p.visibility FROM dossier_fields_privacy p WHERE p.member_id = m.id AND p.field = 'characters'), 'public')";
const likeArg = (s) => `%${s.replace(/[\\%_]/g, "\\$&")}%`;

// Builds the directory WHERE clause. Character filters only look at characters the viewer may see.
export function directoryWhere(f, level, viewerId) {
  const binds = [];
  const visible = level === "members" ? "('public','members')" : "('public')";
  const charsVisible = () => { binds.push(viewerId || 0); return `(${CHAR_VIS} IN ${visible} OR m.id = ?)`; };
  const where = ["m.role IN ('member','lead','director')", "m.is_listed = 1"];
  if (f.division) {
    where.push("(m.primary_division = ? OR EXISTS (SELECT 1 FROM json_each(m.divisions) WHERE value = ?))");
    binds.push(f.division, f.division);
  }
  if (f.q) {
    binds.push(likeArg(f.q));
    const v = charsVisible();
    binds.push(likeArg(f.q));
    where.push(`(m.display_name LIKE ? ESCAPE '\\' OR (${v} AND EXISTS (SELECT 1 FROM characters c WHERE c.member_id = m.id AND c.name LIKE ? ESCAPE '\\')))`);
  }
  const conds = [], condBinds = [];
  if (f.game) { conds.push("c.game = ?"); condBinds.push(f.game); }
  if (f.faction) { conds.push("c.faction = ?"); condBinds.push(f.faction); }
  if (f.profession) {
    conds.push("EXISTS (SELECT 1 FROM json_each(c.professions) j WHERE json_extract(j.value, '$.name') LIKE ? ESCAPE '\\')");
    condBinds.push(likeArg(f.profession));
  }
  if (conds.length) {
    const v = charsVisible();
    binds.push(...condBinds);
    where.push(`(${v} AND EXISTS (SELECT 1 FROM characters c WHERE c.member_id = m.id AND ${conds.join(" AND ")}))`);
  }
  return { sql: where.join(" AND "), binds };
}

async function directory(request, env, _ctx, viewer) {
  const f = parseDirectoryQuery(new URL(request.url));
  const viewerId = viewer.member ? viewer.member.id : 0;
  const level = viewer.member && roleAtLeast(viewer.role, "member") ? "members" : "public";
  const { sql, binds } = directoryWhere(f, level, viewerId);
  const [{ n: total }, { results: rows }] = await Promise.all([
    env.DB.prepare(`SELECT COUNT(*) AS n FROM members m WHERE ${sql}`).bind(...binds).first(),
    env.DB.prepare(
      `SELECT m.*, ${CHAR_VIS} AS char_vis FROM members m WHERE ${sql}
        ORDER BY (m.role = 'director') DESC, m.display_name COLLATE NOCASE, m.id LIMIT ? OFFSET ?`
    ).bind(...binds, f.pageSize, f.offset).all(),
  ]);
  const chars = new Map();
  if (rows.length) {
    const { results } = await env.DB.prepare(
      "SELECT * FROM characters WHERE member_id IN (SELECT value FROM json_each(?)) ORDER BY is_primary DESC, created_at, id"
    ).bind(JSON.stringify(rows.map((r) => r.id))).all();
    for (const c of results) {
      if (!chars.has(c.member_id)) chars.set(c.member_id, []);
      chars.get(c.member_id).push(characterOut(c));
    }
  }
  const data = rows.map((m) => {
    const own = chars.get(m.id) || [];
    const visible = canSee(m.char_vis, m.id === viewerId ? "owner" : level);
    return {
      ...memberSummary(m, visible ? own.find((c) => c.isPrimary) || null : null),
      characterCount: visible ? own.length : null,
    };
  });
  return json({ data, pagination: pagination(f.page, f.pageSize, total) });
}

async function getDossier(_request, env, _ctx, viewer, params) {
  const notFound = () => new HttpError(404, "NOT_FOUND", "Dossier not found.");
  if (!ID.test(params.id)) throw notFound();
  const m = await loadMember(env, Number(params.id));
  if (!m) throw notFound();
  const isOwner = !!viewer.member && viewer.member.id === m.id;
  const listed = m.is_listed && roleAtLeast(m.role, "member");
  if (!listed && !isOwner && !roleAtLeast(viewer.role, "member")) throw notFound();
  const [d, records] = await Promise.all([
    loadDossier(env, m),
    env.DB.prepare(
      `SELECT id, kind, title, detail, occurred_on, logged_by_label, op_id FROM service_records
        WHERE member_id = ? ORDER BY occurred_on DESC, id DESC`
    ).bind(m.id).all(),
  ]);
  const serviceRecord = records.results.map((r) => ({
    id: r.id, kind: r.kind, title: r.title, detail: r.detail, occurredOn: r.occurred_on, loggedBy: r.logged_by_label, opId: r.op_id,
  }));
  const { isListed: _l, ...member } = d.member; // isListed is the owner's setting; not part of the public shape
  return json(filterDossier({ member, characters: d.characters, serviceRecord, stats: d.stats, privacy: d.privacy }, viewer));
}

export const routes = [
  { method: "GET", path: "/api/me", role: "anonymous", handler: getMe },
  { method: "DELETE", path: "/api/me", role: "guest", handler: deleteMe },
  { method: "GET", path: "/api/me/dossier", role: "guest", handler: getMyDossier },
  { method: "PUT", path: "/api/me/dossier", role: "guest", handler: putMyDossier },
  { method: "GET", path: "/api/me/characters", role: "guest", handler: listMyCharacters },
  { method: "POST", path: "/api/me/characters", role: "guest", handler: createCharacter },
  { method: "PUT", path: "/api/me/characters/:id", role: "guest", handler: updateCharacter },
  { method: "DELETE", path: "/api/me/characters/:id", role: "guest", handler: deleteCharacter },
  { method: "PUT", path: "/api/me/privacy", role: "guest", handler: putPrivacy },
  { method: "GET", path: "/api/directory", role: "anonymous", handler: directory },
  { method: "GET", path: "/api/dossiers/:id", role: "anonymous", handler: getDossier },
];
