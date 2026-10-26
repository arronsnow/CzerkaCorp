# Czerka Corporation — Architecture

Companion docs: [data-model.md](data-model.md) (D1 schema), [api.md](api.md) (HTTP contract).

## 1. Components

| Component | What it is | Where it runs |
|---|---|---|
| **Public site** | Static HTML/CSS/JS in `public/`. No framework, no bundler. Static copy (charter, divisions, roster, board, enlist notes, footer) lives in `public/content.js` as `window.CZERKA_DEFAULTS`. | GitHub Pages, `https://czerkacorp.org` (`.github/workflows/deploy.yml` uploads `./public`) |
| **Czerka Network pages** | Same static bundle; pages under `public/network/` plus the member-aware public pages. They call the API with `fetch(..., { credentials: "include" })`. | GitHub Pages |
| **API Worker** | One Cloudflare Worker, `worker/src/index.js`. JSON API only in production. | Cloudflare, `https://api.czerkacorp.org/*` |
| **D1 database** | One D1 database bound as `DB`. Schema in `worker/migrations/`. | Cloudflare |
| **Discord** | OAuth2 identity, guild role source, and (bot) a narrow role grant. | discord.com |

Nothing else: no KV, no queues, no cron, no second Worker.

### Worker module layout

```
wrangler.toml                  name, main = worker/src/index.js, D1 binding DB, assets = ./public (dev only, see §2)
worker/
  migrations/0001_init.sql     D1 schema (data-model.md)
  src/index.js                 router, CORS, CSRF, JSON body parsing/size cap, error envelope, session lookup, role guard
  src/auth.js                  Discord OAuth, role mapping, sessions, cookies, dev login
  src/routes/members.js        /api/me, dossier, characters, privacy, account delete, /api/directory, /api/dossiers/:id
  src/routes/ops.js            /api/ops + signups, /api/notices, service records, member orders
  src/routes/board.js          /api/board/applications, decisions, Discord bot role grant, audit_log writes, POST /api/applications
```

Route handlers receive `(request, env, ctx, viewer)` where `viewer = { member | null, role, sessionId | null }` is resolved once in `index.js`. Handlers never read cookies themselves.

## 2. Hosting and routing

**Production.** Pages are served by GitHub Pages at `czerkacorp.org`. The Worker is routed only on `api.czerkacorp.org/*`. Pages call `https://api.czerkacorp.org/api/...`.

**Local dev.** `wrangler dev` (port 8787) serves `public/` as static assets **and** `/api/*` from the same origin, so there is no CORS and no cookie domain in dev. `wrangler.toml` sets `[assets] directory = "./public"`, `binding = "ASSETS"`, `run_worker_first = true`; `index.js` handles `/api/*` itself and passes everything else to `env.ASSETS.fetch(request)` **only when the request host is `localhost` / `127.0.0.1`**. On `api.czerkacorp.org` non-API paths return 404, so the site is never duplicated on the API host.

**API base in the browser.** One rule, used by every page: `API = (location.hostname === "localhost" || location.hostname === "127.0.0.1") ? "" : "https://api.czerkacorp.org"`.

### Pages

| Path | Purpose | Data source |
|---|---|---|
| `index.html` | Cinematic homepage, charter, divisions, board | `content.js`; header asks `GET /api/me` for sign-in state |
| `operations.html` | Weekly roster | `GET /api/ops`; falls back to `content.js` `ops` if the API is unreachable |
| `enlist.html` | Form CZ-114, four steps | `content.js` notes; submits `POST /api/applications`; "generate text for forum" fallback stays |
| `personnel.html` | Personnel directory | `GET /api/directory` |
| `dossier.html?id=N` | One member's dossier | `GET /api/dossiers/:id` |
| `dossier-edit.html` | Own dossier, characters, privacy, sessions | `/api/me/*`, `/api/auth/sessions` |
| `network/index.html` | Corporate Network sign-in | links to `GET /api/auth/login?next=/network/dashboard.html` |
| `network/dashboard.html` | Member dashboard | `/api/me`, `/api/me/dossier`, `/api/ops`, `/api/notices`, `/api/orders`, `/api/me/service-record` |
| `network/board.html` | Director console: applications queue and decision dialog | `/api/board/applications` |

Every page must render without the API (GitHub Pages and the Worker fail independently). When an API call fails, the panel shows an explicit "Network unavailable" state — never placeholder numbers.

## 3. Authentication

### Discord OAuth2 (authorization code + state)

1. `GET /api/auth/login?next=/path` — validates `next` (must start with `/`, not `//`, no `\`; default `/network/dashboard.html`). Generates a 32-byte random `state`, sets cookie `cz_oauth=<state>.<next>` (HttpOnly, Secure, SameSite=Lax, Path=/api/auth, Max-Age=600), 302s to `https://discord.com/oauth2/authorize?response_type=code&client_id=…&scope=identify%20guilds.members.read&state=…&redirect_uri={API_URL}/api/auth/callback&prompt=none`.
2. `GET /api/auth/callback?code&state` — constant-time compares `state` with the cookie, clears the cookie. Exchanges `code` (server-side, with `DISCORD_CLIENT_SECRET`). With the user token: `GET /users/@me`, then `GET /users/@me/guilds/{DISCORD_GUILD_ID}/member` (404 = not in guild). **The Discord user token is used in this request only and never stored.**
3. Maps guild roles → app role (below), upserts `members` (`role`, `roles_synced_at`, `discord_username`, `avatar_hash`), deletes this member's expired sessions, creates a session, sets cookies, 302s to `{APP_URL}{next}`. On any failure 302s to `{APP_URL}/network/?error=<code>` (`access_denied`, `state_mismatch`, `discord_unavailable`).

Scopes are exactly `identify guilds.members.read`. No `email`, no `guilds`, no `bot` on the user flow.

### Sessions

- Token: 32 random bytes, base64url. Stored as `token_hash = HMAC-SHA256(SESSION_PEPPER, token)` in `sessions`; the raw token exists only in the cookie.
- Cookie `cz_session=<token>`: `HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`; plus `Domain=.czerkacorp.org` in production (omitted on localhost). `czerkacorp.org` and `api.czerkacorp.org` are same-site, so Lax cookies flow on credentialed `fetch`.
- 30-day sliding expiry: on each authenticated request, if `last_seen_at` is older than 1 hour, set `last_seen_at = now`, `expires_at = now + 30d` and re-issue the cookie. (Hourly throttle keeps D1 writes low.)
- Logout deletes the row and clears both cookies. Logout-all deletes every session of the member. Members can list and revoke individual sessions.

### Role freshness

`members.role` is a snapshot taken at sign-in. For `lead`/`director` routes the guard also requires `roles_synced_at` within 24 h, else `401 REAUTH_REQUIRED`; the page then sends the user through `/api/auth/login` again (Discord skips the consent screen with `prompt=none`). A demoted director therefore loses power within a day, without the Worker storing Discord user tokens.

### CSRF

- Cookie `cz_csrf=<random 32 bytes>`: **not** HttpOnly, Secure, SameSite=Lax, Path=/, same Domain rule as the session. Issued on sign-in and by `GET /api/me` whenever absent (including anonymous visitors, so `POST /api/applications` works).
- Every non-GET/HEAD/OPTIONS `/api/*` request must send header `X-Czerka-CSRF` equal to the cookie (constant-time compare), else `403 CSRF_FAILED`. No exemptions (dev-login included; the dev page calls `/api/me` first).
- The custom header also forces a CORS preflight, which the allowlist below rejects for foreign origins.

### CORS

Allowlist: `https://czerkacorp.org`, `https://www.czerkacorp.org`, and in dev `http://localhost:8787`, `http://127.0.0.1:8787` (from env `CORS_ORIGINS`, comma-separated). For an allowed `Origin`, respond with that exact origin, `Access-Control-Allow-Credentials: true`, `Allow-Methods: GET, POST, PUT, DELETE`, `Allow-Headers: Content-Type, X-Czerka-CSRF`, `Max-Age: 600`, `Vary: Origin`. Unknown origins get no CORS headers. Never `*`.

### Dev-only login

`POST /api/auth/dev-login` exists only when **both** `env.DEV_AUTH === "1"` **and** the request URL host is `localhost` or `127.0.0.1`. Otherwise the route returns `404 NOT_FOUND` (indistinguishable from absent). `DEV_AUTH` is set only in the gitignored `.dev.vars`, never in `wrangler.toml` or production secrets.

## 4. Role model

Roles are ordered; a guard `requireRole(x)` admits `x` and everything above it.

| Role | Who | Source |
|---|---|---|
| `anonymous` | No session | — |
| `guest` | Signed in; not in the guild or no mapped role | default |
| `applicant` | Has the applicant role | `DISCORD_ROLE_APPLICANT` |
| `member` | Czerka employee | `DISCORD_ROLE_MEMBER` |
| `lead` | Division lead | `DISCORD_ROLE_LEAD` |
| `director` | Board of directors | `DISCORD_ROLE_DIRECTOR` |

Each `DISCORD_ROLE_*` var is a comma-separated list of role IDs; the highest matching role wins. Ranks (Associate, Senior Associate…) and titles (Director of Security…) are display data on `members`, not permissions.

**Bot role grant.** `DISCORD_BOT_TOKEN` is used only in `routes/board.js`, only on an approve decision, only for `PUT /guilds/{guild}/members/{user}/roles/{role}`. A grant applies at most two role IDs: `DISCORD_ROLE_MEMBER`'s first ID, plus the primary division's role from `DISCORD_DIVISION_ROLES` if configured. Any other role ID is refused in code. In Discord the bot gets only **Manage Roles**, and its highest role sits directly above the member/division roles and below lead/director. The bot never DMs or posts (the "message by DM" and "welcome in #general" options in the board design are rendered as copy-to-clipboard text, not bot actions).

## 5. Configuration

| Name | Kind | Notes |
|---|---|---|
| `DISCORD_CLIENT_ID` | var | |
| `DISCORD_CLIENT_SECRET` | **secret** | `wrangler secret put` |
| `DISCORD_BOT_TOKEN` | **secret** | role grant only |
| `DISCORD_GUILD_ID` | var | |
| `DISCORD_ROLE_APPLICANT`, `DISCORD_ROLE_MEMBER`, `DISCORD_ROLE_LEAD`, `DISCORD_ROLE_DIRECTOR` | var | comma-separated role IDs |
| `DISCORD_DIVISION_ROLES` | var | `acquisitions:ID,security:ID,logistics:ID,prospecting:ID,frontier_ops:ID` (optional) |
| `APPROVE_ROLE_IDS` | var | the only role IDs an approval may grant, at most two; empty = no grants |
| `SESSION_PEPPER` | **secret** | ≥32 random bytes; rotating it signs everyone out |
| `APP_URL` | var | `https://czerkacorp.org` (dev: `http://localhost:8787`) |
| `API_URL` | var | `https://api.czerkacorp.org` (dev: `http://localhost:8787`) |
| `CORS_ORIGINS` | var | see §3 |
| `DEV_AUTH` | `.dev.vars` only | `1` enables dev login on localhost |

Secrets are never logged, never returned, never placed in `wrangler.toml` or `public/`. `.dev.vars` is gitignored; a `.dev.vars.example` with placeholders is committed.

## 6. Cross-cutting rules

- **Honesty.** No invented stats, counts, or activity. Every number on a page is a count of real D1 rows or comes from `content.js` written by a human. Missing data shows an empty/unavailable state.
- **Static content stays in `content.js`.** The API serves only member-generated or operational data. The ops roster is mirrored into D1 by seed (same shape) so signups have something to reference.
- **Validation at the boundary.** Every handler validates its JSON body against an allowlist of fields, lengths and enums and returns `422 VALIDATION_ERROR` with per-field details. Body cap 16 KB (`413`). All SQL is parameterized (`env.DB.prepare(...).bind(...)`).
- **Output.** Pages render API strings with `textContent`, never `innerHTML`.
- **Privacy.** Dossier fields are filtered server-side per viewer (data-model.md §privacy); the client never receives a field it should not see.
- **Errors.** One envelope, `{ "error": { "code", "message", "details"? } }`. 500s return a generic message; details go to `console.error` only.
- **Security headers** on every API response: `Content-Type: application/json; charset=utf-8`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`.

## 7. Decisions (ADRs)

**ADR-001 — Static site on GitHub Pages, one Worker + D1 for the API.** *Accepted.* The public site already deploys to Pages and must keep working if the API is down. A single Worker with D1 covers sessions, dossiers, ops and applications with no servers to run. Rejected: moving the whole site back onto the Worker (couples public uptime to the API; reverses commit 4979acb), a separate auth service, KV (D1 already gives uniqueness and joins).

**ADR-002 — Discord OAuth only, no passwords.** *Accepted.* Every member is already in the guild; Discord roles are the membership source of truth. Scopes `identify guilds.members.read` read the caller's own roles without a privileged bot intent. Rejected: email/password (credential storage liability), bot-based role lookup per request (needs the bot for reads and widens its use).

**ADR-003 — Opaque server-side sessions in D1, hashed with a pepper.** *Accepted.* Revocable (logout-all, session list) which signed JWT cookies are not. A DB leak alone does not yield usable tokens. Cost: one indexed D1 read per authenticated request.

**ADR-004 — Double-submit CSRF header + strict CORS allowlist.** *Accepted.* Works across `czerkacorp.org` → `api.czerkacorp.org` with no server-side token store. SameSite=Lax alone is insufficient because the two hosts are same-site.

**ADR-005 — Recurring weekly ops, signups keyed by week.** *Accepted.* The roster is a weekly schedule. Storing one row per recurring op plus `week_start` on signups means the schedule never "runs out" and needs no cron. One-off ops can be added later with a nullable date column.

**ADR-006 — Character names unique per game + server, case-insensitive, across all members.** *Accepted.* Matches in-game reality (names are unique per server) and the dossier-edit design ("Another member already lists this name…"). This also satisfies "unique per member + game". A conflict returns `409 NAME_TAKEN`; Personnel resolves disputes manually.

**ADR-007 — Bot grants at most two allow-listed roles and does nothing else.** *Accepted.* Least privilege: a leaked bot token can at worst hand out the member role and a division role. DMs and channel posts were rejected for the same reason.

## 8. Not in v1

Creating or editing ops from the UI (seeded and edited via `wrangler d1 execute`), forum, image uploads (avatars come from Discord CDN), email, notifications beyond the unread notice count, multi-guild support.
