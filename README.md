# Czerka Corporation

Guild site and member network for **Czerka Corp** on SWG Restoration.
*We don't pick sides. We take contracts.*

Two parts that deploy and fail independently:

| Part | What | Hosted |
|---|---|---|
| **Site** | Static HTML/CSS/JS in `public/`. No framework, no bundler. Copy lives in `public/content.js`. | GitHub Pages, `https://czerkacorp.org` |
| **Czerka Network API** | One Cloudflare Worker (`worker/`) + one D1 database. Discord sign-in, dossiers, ops sign-ups, applications, board console. | Cloudflare, `https://api.czerkacorp.org` |

Every page renders without the API. If the Worker is down, member panels say
"Network unavailable"; they never show made-up numbers.

```
public/              the site (deployed as-is)
  content.js         ALL static copy — the file you edit
  index.html …       pages; network/ holds sign-in and the member dashboard
  CNAME              tells GitHub Pages the custom domain
  assets/            css, js, original SVG art
worker/
  src/               Worker: index.js (router, CORS, CSRF), auth.js, routes/
  migrations/        D1 schema (applied locally by `npm run dev`, remotely by CI)
  seed.dev.sql       fictional dev data — local only, never production
  test/              node:test suites (`npm test`)
scripts/dev.mjs      one-command local stack
scripts/static.mjs   zero-dependency static server (pages only)
wrangler.toml        Worker config: public values only, never secrets
docs/                ARCHITECTURE.md, api.md, data-model.md
brand/               Discord icon, banner, splash, logo, credit glyph
extras/              the forum mockup, parked (see §9)
```

The forum is the existing ProBoards at
<https://czerkacorpswg.freeforums.net/>. Every "Forum" link points there.

---

## 1. Architecture

Full picture in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); the HTTP contract
is [docs/api.md](docs/api.md), the schema [docs/data-model.md](docs/data-model.md).
Short version:

- Pages call `https://api.czerkacorp.org/api/...` with `credentials: "include"`.
  On `localhost` they call `/api/...` on the same origin instead.
- Sign-in is Discord OAuth only (scopes `identify guilds.members.read`). Guild
  roles map to app roles: guest → applicant → member → lead → director.
- Sessions are opaque random tokens; D1 stores only an HMAC of them. Cookies are
  `HttpOnly; Secure; SameSite=Lax; Domain=.czerkacorp.org`. Every write needs the
  `X-Czerka-CSRF` header.
- The bot token is used for one thing: granting the member role (and one
  division role) when the board approves an application.

---

## 2. Local development

Needs Node 22+. Works on Windows, macOS and Linux.

```bash
npm install
npm run dev         # http://localhost:8788 — site + API on one origin
npm test            # Worker test suites (node:test + node:sqlite, no network)
npm run dev:static  # pages only, no API, no dependencies
```

**End-to-end checks** (against a running `npm run dev`; they write test rows to the
local D1). `node tests/e2e/api.mjs` needs nothing extra. `tests/e2e/browser.mjs`
(every page at 4 viewports, plus the sign-in, op, dossier, enlist→approve and Aurebesh
flows) needs Playwright, which is not a project dependency: run
`npx -y playwright@1.64.1 install chromium` once, then
`NODE_PATH=<npx cache>/node_modules node tests/e2e/browser.mjs`.

`npm run dev` does, in order:

1. Creates `.dev.vars` from `.dev.vars.example` if it is missing (gitignored),
   with `DEV_AUTH=1`, a random `SESSION_PEPPER` and placeholder Discord values.
2. Applies `worker/migrations` to the local D1 (stored in `.wrangler/`).
3. Loads `worker/seed.dev.sql` if the local `members` table is empty.
4. Runs `wrangler dev --port 8788`, serving `public/` and `/api/*`.

**Dev sign-in.** No Discord app needed. Use the dev sign-in on `/network/`, or:

```bash
curl -c jar -b jar http://localhost:8788/api/me    # sets the cz_csrf cookie
curl -c jar -b jar -X POST http://localhost:8788/api/auth/dev-login \
  -H "Content-Type: application/json" -H "X-Czerka-CSRF: <cz_csrf from jar>" \
  -d '{"role":"director"}'                          # guest|applicant|member|lead|director
```

`dev-login` exists only when `DEV_AUTH=1` **and** the host is `localhost` /
`127.0.0.1`; anywhere else it is a 404.

**Reset the local database:** stop the server, delete `.wrangler/state`, run
`npm run dev` again.

---

## 3. Deploying

Two workflows, both on push to `main`:

| Workflow | Runs when | Does |
|---|---|---|
| `.github/workflows/deploy.yml` | any push | uploads `public/` to GitHub Pages |
| `.github/workflows/api.yml` | `worker/**` or `wrangler.toml` changed (or manual run) | `npm test` → stops if `DEV_AUTH` is in `wrangler.toml` or set as a Worker secret → `wrangler d1 migrations apply czerka --remote` → `wrangler deploy` |

No build step for the site: the files in `public/` are the site exactly as they
are on disk.

**Pages one-time setup:** repo **Settings → Pages → Source → GitHub Actions**.
The workflow fails with "Pages not enabled" until you flip that once.

**Rollback.** Site: revert the commit and push. API: `npx wrangler rollback`
(previous Worker version, takes seconds), or revert and push. Migrations only go
forward; fix a bad one with a new migration. Before a risky one, take a backup:
`npx wrangler d1 export czerka --remote --output backup.sql`.

---

## 4. One-time API setup (Cloudflare + Discord)

Do this once, in order. None of it goes in the repo.

### 4.1 DNS on Cloudflare

A Worker can only answer on `api.czerkacorp.org` if the `czerkacorp.org` zone
is on Cloudflare. Add the site to Cloudflare (free plan) and, at Porkbun, change
the nameservers to the two Cloudflare gives you. Recreate the GitHub Pages
records from §5 in Cloudflare as **DNS only** (grey cloud) so Pages keeps
issuing its own certificate. Then add:

| Type | Name | Content | Proxy |
|---|---|---|---|
| AAAA | `api` | `100::` | Proxied (orange cloud) |

Then uncomment the `[[routes]]` block in `wrangler.toml`
(`pattern = "api.czerkacorp.org/*"`).

### 4.2 D1 database

```bash
npx wrangler login
npx wrangler d1 create czerka    # paste the printed database_id into wrangler.toml
```

CI applies the migrations. Never run `seed.dev.sql` with `--remote`.

### 4.3 Discord application

At <https://discord.com/developers/applications> → **New Application**:

- **OAuth2 → Redirects:** `https://api.czerkacorp.org/api/auth/callback`
  (add `http://localhost:8788/api/auth/callback` only to test real sign-in
  locally).
- **Scopes** the site requests: `identify guilds.members.read`. Nothing else.
- Copy the **Client ID** into `wrangler.toml` (`DISCORD_CLIENT_ID`). The
  **Client Secret** is a secret (§4.4).
- **Bot:** create it, turn off *Public Bot*, no privileged intents. Invite it
  with **Manage Roles** only:
  `https://discord.com/oauth2/authorize?client_id=<CLIENT_ID>&scope=bot&permissions=268435456`
- **Server Settings → Roles:** drag the bot's role **directly above** the Member
  role and the division roles, and **below** Lead and Director. Discord then lets
  it grant only those roles. The code also refuses any role other than the first
  `DISCORD_ROLE_MEMBER` ID and the applicant's division role.
- With Developer Mode on, right-click to copy the server ID and role IDs into
  `wrangler.toml`: `DISCORD_GUILD_ID`, `DISCORD_ROLE_APPLICANT`,
  `DISCORD_ROLE_MEMBER`, `DISCORD_ROLE_LEAD`, `DISCORD_ROLE_DIRECTOR`, and
  optionally `DISCORD_DIVISION_ROLES`. Then list the member role ID and the
  division role ID approvals may grant in `APPROVE_ROLE_IDS` (at most two);
  while it is empty, approvals grant no roles.

### 4.4 Worker secrets (once, from your machine)

```bash
npx wrangler secret put DISCORD_CLIENT_SECRET
npx wrangler secret put DISCORD_BOT_TOKEN
npx wrangler secret put SESSION_PEPPER    # paste the output of: openssl rand -base64 48
```

Never set `DEV_AUTH` in production; `api.yml` stops the deploy if it finds it.
Rotating `SESSION_PEPPER` signs everyone out.

### 4.5 GitHub repo secrets

**Settings → Secrets and variables → Actions:**

| Secret | Value |
|---|---|
| `CLOUDFLARE_API_TOKEN` | API token from the "Edit Cloudflare Workers" template, plus **D1: Edit** |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare dashboard → Workers & Pages → Account ID |

`api.yml` deploys through the `production` environment. Add required reviewers
there if you want to approve each API deploy by hand.

**Check it:** `curl https://api.czerkacorp.org/api/health` should return
`{"ok":true,"db":true,…}`.

---

## 5. DNS for the site

These records serve the static site. Until you move the zone to Cloudflare
(§4.1) they live at **Porkbun**; afterwards, create the same records in
Cloudflare as DNS only.

### czerkacorp.org — serves the site

Delete any parking A records first, then add:

| Type | Host | Answer |
|---|---|---|
| ALIAS | *(blank)* | `arronsnow.github.io` |
| CNAME | `www` | `arronsnow.github.io` |

Porkbun's ALIAS works at the apex where a CNAME isn't legal (Cloudflare does the
same with a CNAME at the apex). If you'd rather be explicit, four A records to
`185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153` do
the same job.

Then in the repo: **Settings → Pages → Custom domain** → `czerkacorp.org`, and
tick **Enforce HTTPS** once the certificate finishes provisioning. GitHub issues
it free through Let's Encrypt; it can take a few minutes after DNS resolves.

`public/CNAME` already holds the domain, so it survives every deploy. Don't
delete that file — Pages forgets the custom domain if it vanishes from the
artifact.

### czerkacorp.net — redirects to .org

Porkbun → `czerkacorp.net` → **URL Forwarding** → Add:

| Field | Value |
|---|---|
| Subdomain | *(blank, and repeat for `www`)* |
| Destination | `https://czerkacorp.org` |
| Type | Permanent (301) |
| Include path | Yes |
| Forward wildcard | Yes |

Redirecting rather than serving the same site twice is deliberate. Two live
copies split your search ranking between them, and search engines pick one as
canonical anyway — better that you choose which.

---

## 6. Editing the site

**Static copy is still all in `public/content.js`**, plain and commented. Status
panel, links, hero headline and buttons, HoloNet ticker, neutrality band,
charter clauses, all five divisions, the ops schedule fallback, board members,
enlist copy, theme music, footer. Edit it on github.com or locally:

```bash
git add public/content.js
git commit -m "Update ops schedule"
git push
```

Live in about a minute. Check the **Actions** tab if it seems slow.

`content.js` defines `window.CZERKA_DEFAULTS`, one object holding every static
string. Pages fill each `data-c="some.key"` element from it, so you never edit
HTML to change words.

What is **not** in `content.js`: anything members create (dossiers, characters,
sign-ups, applications, notices). That lives in D1 and is managed through the
Network pages; directors use the board console.

---

## 7. Troubleshooting

| Symptom | Cause |
|---|---|
| Actions run fails, "Pages not enabled" | Settings → Pages → Source → GitHub Actions, then re-run |
| Custom domain shows "DNS check unsuccessful" | DNS hasn't propagated yet; wait and hit Check again |
| Site loads on `.github.io` but not the domain | `public/CNAME` got deleted, or the ALIAS record is wrong |
| HTTPS unavailable / certificate error | Normal for the first few minutes after DNS resolves |
| `.net` doesn't redirect | Porkbun URL Forwarding needs a rule for both blank and `www` |
| Edits pushed but site unchanged | Hard refresh (Ctrl+F5) — Pages caches aggressively |
| `npm run dev`: port 8788 already in use | An old `wrangler dev` / `workerd` is still running; stop it |
| Network panels say "Network unavailable" | API down or not deployed yet; the rest of the site still works |
| Sign-in lands on `/network/?error=access_denied` | Not in the Discord server, or consent was declined |
| API deploy stops at the DEV_AUTH guard | `npx wrangler secret delete DEV_AUTH`, then re-run |
| API deploy fails at migrations | `database_id` in `wrangler.toml` is still all zeros (§4.2), or the token lacks D1: Edit |
| Music/Discord counts dead locally | Expected. `file://` fails CORS. Use `npm run dev`. |
| Theme button greyed out | Ad blocker eating the YouTube embed, or embedding disabled on that upload |

---

## 8. Security notes

- Secrets live only in Cloudflare (`wrangler secret put`) and your gitignored
  `.dev.vars`. `wrangler.toml` holds public values only.
- The Discord user token is used during sign-in and never stored.
- All SQL is parameterized, every request body is checked against an allowlist,
  and pages render API strings with `textContent`.
- CORS allows only `czerkacorp.org` and `www.czerkacorp.org`, never `*`.

---

## 9. What's in extras/

`forum-mockup.html` is the themed board index from earlier. It's **not** wired
into the site, because your real forum is ProBoards and running two things
called "the forum" confuses people.

Keep it if you ever move off ProBoards — it's a front-end only, with no posting,
accounts, or storage. Delete the folder otherwise.

---

## 10. Credits and disclaimer

**Czerka Corporation** is an unofficial, non-commercial fan community. It is not
affiliated with, endorsed or sponsored by Lucasfilm, Disney, Electronic Arts or
the SWG Restoration team. **Star Wars** and all related names, marks and imagery
belong to their respective owners.

**Art.** The SVG art in `public/assets/art/` is original to this project (see
its README). Don't drop in film stills, screenshots or ripped game assets.

**Aurebesh** by Pixel Sagas, under its freeware licence for non-commercial use.
Credited in the footer. Anything commercial — merch, paid anything — needs their
commercial licence.

**Music** plays through YouTube's official IFrame Player API, so playback stays
on YouTube and the rights holder still gets the view. Don't swap it for a
self-hosted MP3; that's straightforward infringement of a Lucasfilm-owned score.

**Tooling:** Cloudflare Workers and D1 via Wrangler (the only dev dependency),
and GitHub Pages.
