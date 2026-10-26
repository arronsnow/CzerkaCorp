# Czerka Network — D1 data model

Cloudflare D1 (SQLite). Migration: `worker/migrations/0001_init.sql`. Architecture context: [ARCHITECTURE.md](ARCHITECTURE.md).

## Conventions

- `INTEGER PRIMARY KEY` row ids. Discord snowflakes are `TEXT` (they exceed 2^53).
- Timestamps: `TEXT` ISO-8601 UTC, `YYYY-MM-DDTHH:MM:SSZ`, default `(strftime('%Y-%m-%dT%H:%M:%SZ','now'))` — written below as `NOW`. Dates: `TEXT` `YYYY-MM-DD`.
- Booleans: `INTEGER NOT NULL CHECK (x IN (0,1))`.
- JSON columns: `TEXT NOT NULL CHECK (json_valid(x))`.
- `PRAGMA foreign_keys = ON` is D1's default; every FK states its `ON DELETE`.
- Length limits are enforced in the Worker (422); the DB enforces keys, enums and uniqueness.
- SQL is `snake_case`; the API maps to `camelCase`.

## Shared enums (Worker constants; mirrored in `CHECK`s)

| Name | Values |
|---|---|
| role | `guest`, `applicant`, `member`, `lead`, `director` |
| division | `acquisitions`, `security`, `logistics`, `prospecting`, `frontier_ops` (the five in `content.js` `divisions.items`) |
| rank | `associate`, `senior_associate`, `specialist`, `supervisor`, `division_lead`, `director`, `chief_executive` |
| faction | `neutral`, `imperial`, `rebel` |
| faction_status | `covert`, `declared`, `on_leave` (nullable) |
| profession tier | `novice`, `journeyman`, `master`, `elite` (nullable) |
| game / server | slug `^[a-z0-9-]{2,32}$`, e.g. `swg` / `restoration`; display names live in `content.js` |
| privacy field | `characters`, `biography`, `discord`, `timezone`, `service_record`, `op_signups` |
| visibility | `public`, `members`, `hidden` |

## members

One row per Discord account that has signed in (or was pre-created by a board approval).

| Column | Type | Constraints |
|---|---|---|
| id | INTEGER | PK. Display employee number `CZ-` + zero-padded 4 digits, derived, not stored |
| discord_id | TEXT | NOT NULL UNIQUE |
| discord_username | TEXT | NOT NULL |
| avatar_hash | TEXT | NULL |
| display_name | TEXT | NOT NULL (≤40) — Discord global name at first sign-in, then member-editable |
| role | TEXT | NOT NULL DEFAULT `guest` CHECK role |
| roles_synced_at | TEXT | NOT NULL DEFAULT NOW |
| rank | TEXT | NULL CHECK rank — set by board on approval |
| title | TEXT | NULL (≤60), e.g. `Director of Security`; used as mentor label |
| primary_division | TEXT | NULL CHECK division |
| divisions | TEXT | JSON array of additional division codes, DEFAULT `'[]'` |
| activities | TEXT | JSON array of strings (≤10 × ≤30 chars), DEFAULT `'[]'` |
| timezone | TEXT | NULL, IANA name |
| biography | TEXT | NULL (≤2000) |
| is_listed | INTEGER | bool DEFAULT 1 — appears in the directory |
| mentor_member_id | INTEGER | NULL FK members(id) ON DELETE SET NULL |
| notices_seen_at | TEXT | NULL — unread = notices published after this |
| joined_at | TEXT | NULL — set when an application is approved |
| created_at, updated_at | TEXT | NOT NULL DEFAULT NOW |

Indexes: `(role)`, `(primary_division)`.

## sessions

| Column | Type | Constraints |
|---|---|---|
| id | INTEGER | PK — the public handle used by `DELETE /api/auth/sessions/:id` |
| token_hash | TEXT | NOT NULL UNIQUE — HMAC-SHA256(SESSION_PEPPER, token), hex |
| member_id | INTEGER | NOT NULL FK members(id) ON DELETE CASCADE |
| user_agent | TEXT | NULL (truncated to 200) |
| created_at | TEXT | NOT NULL DEFAULT NOW |
| last_seen_at | TEXT | NOT NULL DEFAULT NOW |
| expires_at | TEXT | NOT NULL |

Indexes: `(member_id)`, `(expires_at)`. Expired rows are deleted at sign-in and ignored on lookup (`WHERE expires_at > NOW`).

## characters

Multi-game. A member may have any number; at most one primary.

| Column | Type | Constraints |
|---|---|---|
| id | INTEGER | PK |
| member_id | INTEGER | NOT NULL FK members(id) ON DELETE CASCADE |
| game | TEXT | NOT NULL (slug) |
| server | TEXT | NOT NULL (slug) |
| name | TEXT | NOT NULL (≤40) |
| species | TEXT | NULL (≤30) |
| professions | TEXT | JSON array ≤8 of `{ "name": string≤40, "tier": tier\|null, "note": string≤60\|null }`, DEFAULT `'[]'` |
| faction | TEXT | NOT NULL DEFAULT `neutral` CHECK faction |
| faction_status | TEXT | NULL CHECK faction_status |
| home | TEXT | NULL (≤60), e.g. `Coronet, Corellia` |
| biography | TEXT | NULL (≤600) |
| is_primary | INTEGER | bool DEFAULT 0 |
| created_at, updated_at | TEXT | NOT NULL DEFAULT NOW |

Indexes:
- `UNIQUE (game, server, name COLLATE NOCASE)` — one claimant per in-game name (ADR-006; implies unique per member + game).
- `UNIQUE (member_id) WHERE is_primary = 1` — partial index: one primary per member. Setting a new primary clears the old one in the same `batch()`.
- `(member_id)`.

## dossier_fields_privacy

Absent row = default visibility.

| Column | Type | Constraints |
|---|---|---|
| member_id | INTEGER | NOT NULL FK members(id) ON DELETE CASCADE |
| field | TEXT | NOT NULL CHECK privacy field |
| visibility | TEXT | NOT NULL CHECK visibility |
| | | PRIMARY KEY (member_id, field) |

Defaults: `characters` public, `biography` public, `discord` members, `timezone` members, `service_record` members, `op_signups` members.

**Filtering rule (Worker, `members.js`).** Viewer level: owner → sees all; `member`/`lead`/`director` → `members`; anyone else → `public`. A field is returned iff `visibility = public`, or `visibility = members` and viewer level is `members`, or viewer is owner. Exception: directors always see `discord` and `timezone` (mentor scheduling). Withheld fields are returned as `null` plus listed in `hiddenFields` so the UI can print "Hidden by member". Always visible on a listed member: `id`, `displayName`, `avatarUrl`, `rank`, `title`, `primaryDivision`, `divisions`, `activities`, `joinedAt`, `mentor`.

Members with `is_listed = 0` or role below `member` are absent from the directory and 404 on `GET /api/dossiers/:id` for viewers below `member`.

## applications

Form CZ-114. Anonymous submissions allowed.

| Column | Type | Constraints |
|---|---|---|
| id | INTEGER | PK |
| status | TEXT | NOT NULL DEFAULT `new` CHECK IN (`new`,`needs_reply`,`approved`,`declined`) |
| applicant_name | TEXT | NOT NULL (≤40) — what to call them |
| discord_id | TEXT | NULL — set when submitted with a session |
| discord_handle | TEXT | NULL (≤40) |
| character_name | TEXT | NOT NULL (≤40) |
| species | TEXT | NULL (≤30) |
| professions | TEXT | JSON array ≤8 of profession objects (as characters) |
| faction | TEXT | NOT NULL CHECK faction |
| game | TEXT | NOT NULL DEFAULT `swg` |
| server | TEXT | NOT NULL DEFAULT `restoration` |
| primary_division | TEXT | NOT NULL CHECK division |
| other_divisions | TEXT | JSON array of division codes, DEFAULT `'[]'` |
| availability | TEXT | JSON array ⊆ `weekday_evenings`,`weekend_evenings`,`daytime`,`late_night` |
| experience | TEXT | NOT NULL CHECK IN (`brand_new`,`played_a_bit`,`returning_veteran`,`never_logged_off`) |
| timezone | TEXT | NULL, IANA |
| about | TEXT | NULL (≤1000) |
| mentor_member_id | INTEGER | NULL FK members(id) ON DELETE SET NULL |
| starting_rank | TEXT | NULL CHECK rank |
| decided_by | INTEGER | NULL FK members(id) ON DELETE SET NULL |
| decided_at | TEXT | NULL |
| decision_note | TEXT | NULL (≤500) |
| member_id | INTEGER | NULL FK members(id) ON DELETE SET NULL — dossier created/linked on approval |
| ip_hash | TEXT | NULL — HMAC(SESSION_PEPPER, client IP); rate limit only; set NULL when decided |
| created_at, updated_at | TEXT | NOT NULL DEFAULT NOW |

Indexes: `(status, created_at)`, `(ip_hash, created_at)`, `UNIQUE (discord_id) WHERE status IN ('new','needs_reply')` — one open application per Discord account.

Rate limit: reject when ≥3 rows share `ip_hash` in the last 24 h (`429 RATE_LIMITED`).

## ops

The weekly roster, seeded from `content.js` `ops.items` (`day`→`day_of_week`, `op`→`title`, `div`→`division`, `note`, `hot`→`is_featured`). Recurring every week (ADR-005).

| Column | Type | Constraints |
|---|---|---|
| id | INTEGER | PK |
| slug | TEXT | NOT NULL UNIQUE, e.g. `heroic-run` |
| title | TEXT | NOT NULL (≤80) |
| division | TEXT | NOT NULL CHECK division |
| day_of_week | INTEGER | NOT NULL CHECK BETWEEN 1 AND 7 (ISO, Monday = 1) |
| start_time | TEXT | NULL `HH:MM`, America/New_York; NULL = "time TBA" (content.js has no times — seed leaves NULL unless a director supplied one) |
| duration_minutes | INTEGER | NOT NULL DEFAULT 120 |
| location | TEXT | NULL (≤80) |
| note | TEXT | NULL (≤280) |
| is_featured | INTEGER | bool DEFAULT 0 |
| is_active | INTEGER | bool DEFAULT 1 |
| sort_order | INTEGER | NOT NULL DEFAULT 0 |

## op_signups

| Column | Type | Constraints |
|---|---|---|
| op_id | INTEGER | NOT NULL FK ops(id) ON DELETE CASCADE |
| week_start | TEXT | NOT NULL — Monday date `YYYY-MM-DD` (America/New_York) of the occurrence |
| member_id | INTEGER | NOT NULL FK members(id) ON DELETE CASCADE |
| character_id | INTEGER | NULL FK characters(id) ON DELETE SET NULL |
| status | TEXT | NOT NULL DEFAULT `going` CHECK IN (`going`,`tentative`) |
| note | TEXT | NULL (≤60), e.g. `crafter on call` |
| created_at, updated_at | TEXT | NOT NULL DEFAULT NOW |
| | | PRIMARY KEY (op_id, week_start, member_id) |

Index: `(member_id, week_start)`. Withdrawal deletes the row.

## notices

| Column | Type | Constraints |
|---|---|---|
| id | INTEGER | PK |
| audience | TEXT | NOT NULL CHECK IN (`public`,`members`,`employees`) |
| title | TEXT | NOT NULL (≤120) |
| body | TEXT | NOT NULL (≤1000), plain text |
| author_member_id | INTEGER | NULL FK members(id) ON DELETE SET NULL |
| author_label | TEXT | NOT NULL (≤60), e.g. `Director of Logistics`, `Board` |
| published_at | TEXT | NOT NULL DEFAULT NOW |
| expires_at | TEXT | NULL |

Index: `(published_at)`. Audience → minimum role: `public` anyone; `members` any signed-in account (`guest`+, shown as "All members"); `employees` `member`+ (shown as "Employees only").

## service_records

Logged by leads and directors; never self-written.

| Column | Type | Constraints |
|---|---|---|
| id | INTEGER | PK |
| member_id | INTEGER | NOT NULL FK members(id) ON DELETE CASCADE |
| kind | TEXT | NOT NULL CHECK IN (`commendation`,`op_attended`,`mentor`,`promotion`,`milestone`) |
| title | TEXT | NOT NULL (≤120) |
| detail | TEXT | NULL (≤280) |
| op_id | INTEGER | NULL FK ops(id) ON DELETE SET NULL |
| occurred_on | TEXT | NOT NULL date |
| logged_by | INTEGER | NULL FK members(id) ON DELETE SET NULL |
| logged_by_label | TEXT | NOT NULL (≤60) — snapshot, survives logger deletion |
| created_at | TEXT | NOT NULL DEFAULT NOW |

Index: `(member_id, occurred_on)`. "Ops attended" = `COUNT(*) WHERE kind = 'op_attended'`.

## member_orders

Logistics queue: members request crafted goods; any member may claim.

| Column | Type | Constraints |
|---|---|---|
| id | INTEGER | PK |
| requester_member_id | INTEGER | NOT NULL FK members(id) ON DELETE CASCADE |
| item | TEXT | NOT NULL (≤120) |
| quantity | INTEGER | NOT NULL DEFAULT 1 CHECK BETWEEN 1 AND 999 |
| notes | TEXT | NULL (≤500) |
| materials_supplied | INTEGER | bool DEFAULT 0 |
| due_on | TEXT | NULL date |
| status | TEXT | NOT NULL DEFAULT `open` CHECK IN (`open`,`claimed`,`done`,`cancelled`) |
| claimed_by | INTEGER | NULL FK members(id) ON DELETE SET NULL |
| claimed_at | TEXT | NULL |
| created_at, updated_at | TEXT | NOT NULL DEFAULT NOW |

Index: `(status, created_at)`. Claim is `UPDATE … SET status='claimed', claimed_by=? WHERE id=? AND status='open'`; zero changes → `409 ALREADY_CLAIMED`.

## audit_log

Append-only. The Worker never issues `UPDATE` or `DELETE` on it.

| Column | Type | Constraints |
|---|---|---|
| id | INTEGER | PK |
| actor_member_id | INTEGER | NULL FK members(id) ON DELETE SET NULL |
| actor_label | TEXT | NOT NULL — display name snapshot |
| action | TEXT | NOT NULL — `application.approve`, `application.decline`, `application.needs_reply`, `discord.role_grant`, `dossier.create`, `service_record.create`, `notice.create`, `member.delete` |
| target_type | TEXT | NOT NULL — `application`, `member`, `notice`, … |
| target_id | TEXT | NOT NULL |
| detail | TEXT | JSON object, DEFAULT `'{}'`; never contains tokens or secrets |
| created_at | TEXT | NOT NULL DEFAULT NOW |

Index: `(created_at)`, `(target_type, target_id)`.

## Account deletion

`DELETE /api/me` deletes the `members` row. CASCADE removes sessions, characters, privacy rows, signups, service records and orders requested; SET NULL detaches applications, notices and audit entries (their label snapshots remain). One `audit_log` row `member.delete` with `target_id` = the old id and no personal data.

## Dev seed

Seed data (Database Engineer) must be clearly fictional and only applied to the local D1 (`wrangler d1 execute --local`). Production gets only the `ops` roster rows.
