# Czerka Network — API contract

Base URL: `https://api.czerkacorp.org` in production, same origin (`""`) on localhost. All paths start with `/api`. Context: [ARCHITECTURE.md](ARCHITECTURE.md), schema: [data-model.md](data-model.md).

## Conventions

- Requests and responses are JSON, `camelCase`. The browser always sends `credentials: "include"`.
- Every non-GET request carries header `X-Czerka-CSRF: <value of cz_csrf cookie>`. Missing or mismatched → `403 CSRF_FAILED`.
- Row ids are numbers. Discord ids are strings. Timestamps are ISO-8601 UTC strings; dates are `YYYY-MM-DD`.
- Lists return `{ "data": [...] }`. Paginated lists add `"pagination": { "page", "pageSize", "totalItems", "totalPages" }`; query `page` (default 1) and `pageSize` (default 24, max 100).
- Unknown body fields are rejected (`422`). Request bodies over 16 KB → `413`.
- `PUT` on a resource is a partial update: only fields present change; `null` clears a nullable field.

### Roles

`anonymous < guest < applicant < member < lead < director` ([ARCHITECTURE.md §4](ARCHITECTURE.md#4-role-model)). "Auth" below is the minimum role. `lead`/`director` routes also require roles synced within 24 h, else `401 REAUTH_REQUIRED`.

### Errors

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Character name is required.", "details": { "name": "required" } } }
```

| Status | `code` | When |
|---|---|---|
| 400 | `BAD_REQUEST` | Malformed JSON, bad query param |
| 401 | `UNAUTHENTICATED` | No/expired session |
| 401 | `REAUTH_REQUIRED` | Lead/director route with role snapshot older than 24 h |
| 403 | `FORBIDDEN` | Role too low or not the owner |
| 403 | `CSRF_FAILED` | CSRF header missing/mismatched |
| 404 | `NOT_FOUND` | Unknown route or resource, or resource hidden from this viewer |
| 409 | `NAME_TAKEN`, `ALREADY_DECIDED`, `ALREADY_CLAIMED`, `APPLICATION_OPEN` | Conflicts (see endpoints) |
| 413 | `TOO_LARGE` | Body > 16 KB |
| 422 | `VALIDATION_ERROR` | Field errors; `details` maps field → reason (`required`, `too_long`, `invalid`, `not_allowed`) |
| 429 | `RATE_LIMITED` | Header `Retry-After` in seconds |
| 500 | `INTERNAL` | Generic message only |
| 502 | `DISCORD_UNAVAILABLE` | Discord API failed where the call cannot proceed without it |

## Shared objects

**MemberSummary**
```json
{ "id": 417, "employeeNo": "CZ-0417", "displayName": "Vessa Kothari", "avatarUrl": "https://cdn.discordapp.com/avatars/…png" | null,
  "rank": "senior_associate" | null, "title": "Director of Logistics" | null,
  "primaryDivision": "logistics" | null, "divisions": ["prospecting"],
  "primaryCharacter": { "name": "Vessa Kothari", "game": "swg", "server": "restoration", "faction": "neutral",
                        "professions": [{ "name": "Weaponsmith", "tier": "master", "note": null }] } | null }
```

**Character**
```json
{ "id": 12, "game": "swg", "server": "restoration", "name": "Vessa Kothari", "species": "Human",
  "professions": [{ "name": "Weaponsmith", "tier": "master", "note": "Elite · heavy weapons" }],
  "faction": "neutral", "factionStatus": "covert" | "declared" | "on_leave" | null,
  "home": "Coronet, Corellia" | null, "biography": "…" | null, "isPrimary": true,
  "createdAt": "…", "updatedAt": "…" }
```
Character input (POST/PUT) = same fields minus `id`, `createdAt`, `updatedAt`. Required on POST: `game`, `server`, `name`, `faction`.

**Privacy** — `{ "characters": "public", "biography": "public", "discord": "members", "timezone": "members", "serviceRecord": "members", "opSignups": "members" }`, each `public|members|hidden`.

**ServiceRecordEntry**
```json
{ "id": 9, "kind": "commendation", "title": "Logistics commendation", "detail": "40 member orders filled at cost",
  "occurredOn": "2026-10-12", "loggedBy": "Director of Logistics", "opId": null }
```

**Op**
```json
{ "id": 2, "slug": "heroic-run", "title": "Heroic run", "division": "acquisitions",
  "date": "2026-10-28", "startTime": "20:00" | null, "timezone": "America/New_York",
  "startsAt": "2026-10-29T00:00:00Z" | null, "durationMinutes": 120,
  "location": "Coronet guild hall" | null, "note": "Rotating instance. New hires welcome — we'll carry you.",
  "isFeatured": true, "goingCount": 9, "tentativeCount": 2,
  "attendees": [{ "memberId": 417, "displayName": "Vessa Kothari", "characterName": "Vessa Kothari", "status": "going", "note": "crafter on call" }] | null,
  "mySignup": { "characterId": 12, "status": "going", "note": "crafter on call" } | null }
```
`attendees` is `null` for viewers below `member`; for members it excludes people whose `opSignups` privacy hides them (counts still include them). `mySignup` is `null` when signed out or not signed up.

**Notice**
```json
{ "id": 31, "audience": "employees", "title": "Material budget for November is open",
  "body": "Submit reimbursement…", "authorLabel": "Director of Logistics", "publishedAt": "…", "isUnread": true }
```

**Order**
```json
{ "id": 5, "item": "Composite armour set", "quantity": 3, "notes": null, "materialsSupplied": true, "dueOn": null,
  "status": "open", "requester": { "id": 388, "displayName": "Rook Tallin", "primaryDivision": "security" },
  "claimedBy": { "id": 417, "displayName": "Vessa Kothari" } | null, "isMine": false, "isClaimedByMe": false, "createdAt": "…" }
```

**Application**
```json
{ "id": 77, "status": "new", "applicantName": "Rook Tallin", "discordHandle": "rook.tallin" | null, "hasDiscordId": true,
  "characterName": "Rook Tallin", "species": "Zabrak", "professions": [{ "name": "Commando", "tier": null, "note": null }],
  "faction": "neutral", "game": "swg", "server": "restoration",
  "primaryDivision": "security", "otherDivisions": ["acquisitions"],
  "availability": ["weekend_evenings"], "experience": "returning_veteran", "timezone": "America/Chicago" | null, "about": null,
  "mentor": { "id": 3, "displayName": "…", "title": "Director of Security" } | null, "startingRank": null,
  "decidedBy": null, "decidedAt": null, "decisionNote": null, "memberId": null, "createdAt": "…" }
```

---

## System

### `GET /api/health` — anonymous
`200 { "ok": true, "db": true, "time": "2026-10-25T21:40:00Z" }`. If the D1 probe (`SELECT 1`) fails: `503 { "ok": false, "db": false, "time": "…" }`. No env or version data, except `"devLogin": true` when dev-login is enabled (localhost + `DEV_AUTH=1` only).

## Auth — `worker/src/auth.js`

### `GET /api/auth/login?next=/network/dashboard.html` — anonymous
`302` to Discord authorize (see ARCHITECTURE §3). Invalid `next` silently becomes `/network/dashboard.html`.

### `GET /api/auth/callback?code&state` — anonymous
Success: sets `cz_session` + `cz_csrf`, `302 {APP_URL}{next}`. Failure: `302 {APP_URL}/network/?error=access_denied|state_mismatch|discord_unavailable`. Never returns JSON.

### `POST /api/auth/logout` — anonymous (no-op without session)
`204`. Deletes current session; clears `cz_session` and `cz_csrf`.

### `POST /api/auth/logout-all` — guest
`204`. Deletes every session of the member, clears cookies.

### `GET /api/auth/sessions` — guest
```json
{ "data": [{ "id": 51, "isCurrent": true, "userAgent": "Mozilla/5.0 …", "createdAt": "…", "lastSeenAt": "…", "expiresAt": "…" }] }
```
Ordered by `lastSeenAt` desc.

### `DELETE /api/auth/sessions/:id` — guest
`204`. Only the caller's own sessions; another member's id → `404`. Deleting the current session also clears cookies.

### `POST /api/auth/dev-login` — dev only
Exists only when `DEV_AUTH=1` **and** host is `localhost`/`127.0.0.1`; otherwise `404 NOT_FOUND`.
Body: `{ "role": "guest|applicant|member|lead|director", "displayName": "Dev Director" }` (`displayName` optional).
Upserts member `discord_id = "dev-<role>"` with that role and `roles_synced_at = now`, creates a session, sets cookies. `200` with the `GET /api/me` body.

## Members — `worker/src/routes/members.js`

### `GET /api/me` — anonymous
Issues `cz_csrf` if absent. Signed out: `200 { "authenticated": false }`. Signed in:
```json
{ "authenticated": true, "role": "member",
  "member": { …MemberSummary, "discordUsername": "vessa.k", "timezone": "America/New_York" | null, "joinedAt": "2026-03-14T…Z" | null },
  "unreadNotices": 3,
  "application": { "id": 77, "status": "new" } | null }
```
`application` is the caller's most recent application matched by `discord_id`.

### `DELETE /api/me` — guest
Body `{ "confirm": "DELETE" }` (else `422`). `204`; deletes the account (data-model.md "Account deletion") and clears cookies.

### `GET /api/me/dossier` — guest
```json
{ "member": { …MemberSummary, "discordUsername": "vessa.k", "timezone": "America/New_York" | null, "biography": "…" | null,
              "activities": ["Base busts"], "isListed": true, "joinedAt": "…" | null,
              "mentor": { "id": 3, "displayName": "…", "title": "Director of Security" } | null },
  "characters": [Character],
  "privacy": Privacy,
  "stats": { "opsAttended": 23 },
  "completeness": { "percent": 72, "missing": ["timezone", "altCharacters", "biography"] } }
```
`completeness` is computed from 7 checks: primary character, primary division, biography, timezone, activities non-empty, at least one alt character, at least one profession on primary. `percent = round(done / 7 * 100)`.

### `PUT /api/me/dossier` — guest
Body (all optional): `displayName` (1–40), `biography` (≤2000), `timezone` (valid IANA via `Intl.supportedValuesOf('timeZone')`), `primaryDivision` (division|null), `divisions` (division[] ≤5, excluding primary), `activities` (string[] ≤10, each ≤30), `isListed` (bool).
Not member-editable: `rank`, `title`, `role`, `mentor`, `joinedAt` (`422 not_allowed`). `200` with the `GET /api/me/dossier` body.

### `GET /api/me/characters` — guest
`{ "data": [Character] }`, primary first, then by `createdAt`.

### `POST /api/me/characters` — guest
Body: character input. `201` with Character. First character becomes primary automatically. `isPrimary: true` demotes the existing primary (same batch). Name already claimed on that game+server → `409 NAME_TAKEN`; the caller already lists that name for the game → `409 duplicate_character`. Max 20 characters per member → `422`.

### `PUT /api/me/characters/:id` — guest (owner)
Partial character input. `200` with Character. Not owner → `404`. `NAME_TAKEN` as above. `isPrimary: false` on the primary is `422` (promote another instead).

### `DELETE /api/me/characters/:id` — guest (owner)
`204`. Deleting the primary promotes the oldest remaining character. Signups referencing it keep the row with `characterId: null`.

### `PUT /api/me/privacy` — guest
Body: partial `Privacy`. `200` with full `Privacy`.

### `GET /api/directory?q&division&profession&faction&game&page&pageSize` — anonymous
Lists members with `role ≥ member` and `isListed`. Filters (all optional, AND-ed):
- `q` — case-insensitive substring of `displayName` or any visible character name (≥2 chars, ≤40).
- `division` — matches primary or additional division.
- `profession`, `faction`, `game` — match any of the member's characters **whose `characters` field is visible to the viewer** (no filtering on hidden data).
```json
{ "data": [{ …MemberSummary, "characterCount": 2 }],
  "pagination": { "page": 1, "pageSize": 24, "totalItems": 41, "totalPages": 2 } }
```
`primaryCharacter` and `characterCount` are `null` when the viewer may not see `characters`. Ordered by `displayName`. Zero results → `200` with empty `data` (the page shows the empty state).

### `GET /api/dossiers/:id` — anonymous
Privacy-filtered by viewer (data-model.md "Filtering rule"). Unlisted or below-`member` subject → `404` unless viewer is `member+` or the owner.
```json
{ "member": { …MemberSummary, "discordUsername": "rook.tallin" | null, "timezone": null, "biography": "…" | null,
              "activities": ["Base busts"], "joinedAt": "…", "mentor": { "id": 3, "displayName": "…", "title": "Director of Security" } | null },
  "characters": [Character] | null,
  "serviceRecord": [ServiceRecordEntry] | null,
  "stats": { "opsAttended": 18 } | null,
  "hiddenFields": ["timezone"],
  "isOwner": false }
```
`stats` follows `serviceRecord` visibility.

## Operations — `worker/src/routes/ops.js`

### `GET /api/ops?week=YYYY-MM-DD` — anonymous
`week` is any date; normalized to the Monday of its week in America/New_York. Default: current week. Invalid → `400`.
```json
{ "weekStart": "2026-10-26", "data": [Op] }
```
Active ops only, ordered by `day_of_week`, `start_time`, `sort_order`.

### `POST /api/ops/:id/signup` — member
Body: `{ "week": "2026-10-26", "characterId": 12 | null, "status": "going" | "tentative", "note": "crafter on call" | null }` (`week` required; `status` default `going`). Upsert: also used for "change character". `characterId` must be the caller's (else `422`). Occurrence already started (`startsAt` < now; ops with no time count as started at end of that day) → `422 { details: { week: "past" } }`. `200` with the updated Op.

### `DELETE /api/ops/:id/signup?week=YYYY-MM-DD` — member
`204`. Idempotent (no signup → still `204`).

### `GET /api/notices` — anonymous
Notices whose audience the viewer may see and not expired, newest first, max 20.
`{ "data": [Notice] }`. `isUnread` is `false` for signed-out viewers.

### `POST /api/notices/seen` — guest
`204`. Sets `notices_seen_at = now`.

### `POST /api/notices` — lead
Body: `{ "audience": "public|members|employees", "title": "…", "body": "…", "expiresAt": "…" | null }`. `authorLabel` = caller's `title` or `displayName`. `201` with Notice. Writes `audit_log` `notice.create`.

### `GET /api/me/service-record` — guest
`{ "data": [ServiceRecordEntry], "stats": { "opsAttended": 23 } }`, newest first.

### `POST /api/members/:id/service-records` — lead
Body: `{ "kind": "commendation|op_attended|mentor|promotion|milestone", "title": "…", "detail": "…" | null, "occurredOn": "YYYY-MM-DD", "opId": 2 | null }`. Leads may not log for themselves (`403`). Subject below `member` → `422`. `201` with ServiceRecordEntry. Writes `audit_log` `service_record.create`.

### `GET /api/orders?status=open|claimed|done|all` — member
Default `status` = `open,claimed` together. `{ "data": [Order] }`, oldest first.

### `POST /api/orders` — member
Body: `{ "item": "…", "quantity": 1, "notes": null, "materialsSupplied": false, "dueOn": null }`. `201` with Order.

### `POST /api/orders/:id/claim` — member
`200` with Order. Not `open` → `409 ALREADY_CLAIMED`. Requester cannot claim own order → `422`.

### `PUT /api/orders/:id` — member (requester or claimer)
Body: `{ "status": "done" | "cancelled" | "open" }`. Requester may `cancelled`; claimer may `done` or `open` (release). Anything else `403`. `200` with Order.

## Board — `worker/src/routes/board.js`

### `POST /api/applications` — anonymous, rate-limited
Body:
```json
{ "applicantName": "Rook Tallin", "discordHandle": "rook.tallin", "characterName": "Rook Tallin", "species": "Zabrak",
  "professions": [{ "name": "Commando", "tier": null, "note": null }], "faction": "neutral",
  "game": "swg", "server": "restoration", "primaryDivision": "security", "otherDivisions": ["acquisitions"],
  "availability": ["weekend_evenings"], "experience": "returning_veteran", "timezone": "America/Chicago", "about": null,
  "website": "" }
```
Required: `applicantName`, `characterName`, `faction`, `primaryDivision`, `experience`. `website` is a honeypot: non-empty → `201` with a fake id and nothing stored. If a session exists, `discordId` is taken from it (never from the body). Rate limit: ≥3 applications from the same IP hash in 24 h → `429`. Session already has an open application → `409 APPLICATION_OPEN`.
Response `201 { "id": 77, "status": "new" }`.

### `GET /api/board/applications?status=new|needs_reply|approved|declined|open&page&pageSize` — director
Default `status=open` (= `new` + `needs_reply`). Oldest first for open, newest first otherwise.
```json
{ "data": [Application],
  "pagination": { … },
  "counts": { "open": 3, "approved": 41, "declined": 2 },
  "mentors": [{ "id": 3, "displayName": "…", "title": "Director of Security", "primaryDivision": "security" }] }
```
`mentors` = members with role `lead` or `director`.

### `POST /api/board/applications/:id/decision` — director
Body:
```json
{ "decision": "approve" | "decline" | "needs_reply",
  "mentorId": 3 | null, "startingRank": "associate" | null,
  "grantRoles": true, "createDossier": true, "note": "…" | null }
```
- `approve` requires `startingRank`; `mentorId` must be a lead/director (default: none). `grantRoles`/`createDossier` default `false` and are ignored for other decisions.
- The status change is an atomic `UPDATE … WHERE id = ? AND status IN ('new','needs_reply')`; zero rows → `409 ALREADY_DECIDED`. `needs_reply` keeps it open.
- `createDossier` (needs the application's `discordId`): upserts `members` by `discord_id` with `rank`, `primary_division`, `divisions`, `mentor_member_id`, `timezone`, `joined_at = now`, and the application's character as primary (skipped if that name is already claimed). Existing member: only rank/division/mentor/joinedAt are set.
- `grantRoles` (needs `discordId`): bot adds the member role and the primary division's role (if configured) — at most two allow-listed ids.
- Discord failure does not roll back the decision; it is reported and audited.
- Audit rows: `application.<decision>` always; `dossier.create` and `discord.role_grant` when attempted.
```json
{ "application": Application,
  "dossier": { "status": "created" | "exists" | "skipped", "memberId": 388 | null, "reason": "NO_DISCORD_ID" | null },
  "roleGrant": { "status": "granted" | "partial" | "failed" | "skipped", "roles": ["member", "security"], "reason": "NO_DISCORD_ID" | "NOT_IN_GUILD" | "DISCORD_ERROR" | null } }
```

---

## Route table

| Method & path | Auth | Module |
|---|---|---|
| GET `/api/health` | anonymous | index.js |
| GET `/api/auth/login` | anonymous | auth.js |
| GET `/api/auth/callback` | anonymous | auth.js |
| POST `/api/auth/logout` | anonymous | auth.js |
| POST `/api/auth/logout-all` | guest | auth.js |
| GET `/api/auth/sessions` | guest | auth.js |
| DELETE `/api/auth/sessions/:id` | guest | auth.js |
| POST `/api/auth/dev-login` | dev only | auth.js |
| GET `/api/me` | anonymous | members.js |
| DELETE `/api/me` | guest | members.js |
| GET, PUT `/api/me/dossier` | guest | members.js |
| GET, POST `/api/me/characters` | guest | members.js |
| PUT, DELETE `/api/me/characters/:id` | guest (owner) | members.js |
| PUT `/api/me/privacy` | guest | members.js |
| GET `/api/directory` | anonymous | members.js |
| GET `/api/dossiers/:id` | anonymous (filtered) | members.js |
| GET `/api/ops` | anonymous | ops.js |
| POST, DELETE `/api/ops/:id/signup` | member | ops.js |
| GET `/api/notices` | anonymous (filtered) | ops.js |
| POST `/api/notices/seen` | guest | ops.js |
| POST `/api/notices` | lead | ops.js |
| GET `/api/me/service-record` | guest | ops.js |
| POST `/api/members/:id/service-records` | lead | ops.js |
| GET, POST `/api/orders` | member | ops.js |
| POST `/api/orders/:id/claim` | member | ops.js |
| PUT `/api/orders/:id` | member (requester/claimer) | ops.js |
| POST `/api/applications` | anonymous, rate-limited | board.js |
| GET `/api/board/applications` | director | board.js |
| POST `/api/board/applications/:id/decision` | director | board.js |
| OPTIONS `*` | — | index.js (CORS preflight) |
