# Czerka Corporation

Guild site for **Czerka Corp** on SWG Restoration, with an admin panel that
edits every word on the page.

```
public/
  index.html      the site — renders from content, no hardcoded copy
  admin.html      admin panel
  content.js      ALL site copy (the defaults / fallback)
  members.html    optional Discord-gated member area
  favicon.png
worker/index.js   Cloudflare Worker — admin auth, content API, Discord OAuth
brand/            Discord icon, banner, splash, logo, credit glyph
extras/           the forum mockup, parked (see §9)
wrangler.toml     config — public values only
```

The forum is your existing ProBoards at
<https://czerkacorpswg.freeforums.net/>. Every "Forum" link points there.

---

## 1. Get it live

Needs **Node 18+**, **git**, a free **Cloudflare account**, and your two domains.

If you don't own the domains yet, buy them at **Cloudflare Registrar** — at-cost
pricing, no renewal markup, and they arrive already configured. If they're
elsewhere, point the nameservers at the pair Cloudflare gives you.

### Push to GitHub

```bash
cd czerkacorp
git init
git add .
git commit -m "Czerka Corporation"
git branch -M main
gh repo create czerkacorp --private --source=. --push
```

No `gh` CLI? Make an empty repo on github.com, then:

```bash
git remote add origin https://github.com/YOURNAME/czerkacorp.git
git push -u origin main
```

There are no secrets in this repo — `.gitignore` keeps `.dev.vars` out — so
public or private both work. Private is the better habit.

### Deploy

```bash
npm install
npx wrangler login

npx wrangler kv namespace create CONTENT
# paste the printed id into wrangler.toml, replacing PASTE_KV_NAMESPACE_ID

npx wrangler deploy
```

### Set the secrets

```bash
npx wrangler secret put ADMIN_PASSWORD     # choose a strong one
npx wrangler secret put SESSION_SECRET     # openssl rand -base64 32
```

Secrets are encrypted at Cloudflare and never appear in the repo, the page
source, or `wrangler.toml`.

### Attach the domains

**czerkacorp.org** — dashboard → **Workers & Pages** → `czerkacorp` →
**Settings → Domains & Routes** → **Add custom domain**. SSL is automatic.

**czerkacorp.net** — redirect it rather than serving it. **Rules → Redirect
Rules → Create**:

| Field | Value |
|---|---|
| When | Hostname equals `czerkacorp.net` or `www.czerkacorp.net` |
| Then | Dynamic → `concat("https://czerkacorp.org", http.request.uri.path)` |
| Status | 301 |
| Preserve query string | Yes |

Serving one site on two domains splits your search ranking, and once logins
exist it splits your session cookies — people end up signed in on one domain
and not the other.

---

## 2. The admin panel

**Triple-click the Czerka logo in the top-left.** That opens `/admin.html`.
Password: whatever you set as the `ADMIN_PASSWORD` secret.

You can also just go to `/admin.html` directly. The triple-click is a shortcut,
not a secret door.

### What you can edit

Everything. Status panel, all links, hero headline and buttons, HoloNet ticker,
neutrality band, charter heading and every clause, all five divisions and their
bullets, the ops schedule, every board member, the enlist copy, the theme music
video and volume, and the footer.

Lists let you add, remove, and reorder entries. **Save & publish** writes it
live — no redeploy, no git push.

**Revert to defaults** throws away every saved edit and restores `content.js`.
It publishes immediately, so it asks first.

---

## 3. About that password — read this bit

**The password is checked on the server, not in the browser.** That distinction
is the whole ballgame. A password compared in page JavaScript is visible to
anyone who opens View Source; it stops nobody. Here the password lives as an
encrypted Cloudflare secret, and the browser only ever receives a signed
session cookie.

What protects the panel:

- Password compared **server-side**, in constant time, so response timing leaks
  nothing about how much of a guess was right
- Session cookie signed with **HMAC-SHA256**. Forging one without
  `SESSION_SECRET` isn't feasible — I tested that a tampered cookie is rejected
- Cookie is **HttpOnly**, so page JavaScript can't read it even if an XSS bug
  ever shipped
- Sessions expire after **6 hours**
- **Rate limited** to 8 attempts a minute per IP
- `/api/content` **PUT** re-checks the session on every single save. The gate is
  at the write, not at the page

**Never put the real password in this repo.** It lives in exactly one place —
the encrypted Cloudflare secret. Not in `README.md`, not in `wrangler.toml`, not
in `.dev.vars.example`. Set it, and change it, with:

```bash
npx wrangler secret put ADMIN_PASSWORD
```

Takes effect immediately, no redeploy.

---

## 4. How content flows

1. `content.js` ships with the site and holds every default string
2. On load the page renders those defaults **immediately** — no blank flash
3. It then fetches `/api/content`; if KV holds saved edits, they're layered on
   top and the page re-renders
4. Admin saves write to KV

So `content.js` is your safety net. If KV is empty, wiped, or briefly
unreachable, the site still renders exactly as written there. Editing
`content.js` and pushing moves the *baseline*; the admin panel moves the *live
override*.

Every save also stashes the previous version at the KV key `site:previous`, so
a bad edit is one command from undone:

```bash
npx wrangler kv key get --binding=CONTENT "site:previous" > rollback.json
npx wrangler kv key put --binding=CONTENT "site" --path=rollback.json
```

---

## 5. Auto-deploy on push (optional)

`.github/workflows/deploy.yml` deploys every push to `main`. Add two repo
secrets under **Settings → Secrets and variables → Actions**:

- `CLOUDFLARE_API_TOKEN` — Cloudflare → My Profile → API Tokens → **Create
  Token** → *Edit Cloudflare Workers*
- `CLOUDFLARE_ACCOUNT_ID` — right-hand side of your Workers overview

Note this only redeploys code. Admin edits are already live and aren't affected.

---

## 6. The member area (optional, off by default)

`members.html` gates content behind **Discord roles** — people sign in with
Discord, the Worker checks their roles in your server, and the member threads
are only sent to browsers that pass. It's off until you fill in the Discord
values.

To turn it on:

1. <https://discord.com/developers/applications> → New Application
2. OAuth2 tab → copy Client ID and Client Secret
3. Add redirect: `https://czerkacorp.org/auth/callback` — exact, no trailing slash
4. Discord → Settings → Advanced → **Developer Mode** on. Right-click the server
   for its ID, right-click roles for theirs
5. Fill `DISCORD_CLIENT_ID`, `DISCORD_GUILD_ID`, `MEMBER_ROLE_IDS`,
   `OFFICER_ROLE_IDS` in `wrangler.toml`
6. `npx wrangler secret put DISCORD_CLIENT_SECRET`
7. `npx wrangler deploy`

Scopes are `identify` and `guilds.members.read` only — the site cannot read
messages, other servers, or email. Sessions last 8 hours, and roles are checked
at login, so removing someone's role takes up to 8 hours to bite.

---

## 7. Editing without the admin panel

Everything is in `public/content.js`, plain and commented. Edit, commit, push.
Useful for bulk changes or when you want edits in version control.

If KV already holds a saved override for a field, that wins over `content.js`.
Hit **Revert to defaults** in the admin panel to clear the override.

---

## 8. Troubleshooting

| Symptom | Cause |
|---|---|
| Admin login says "Incorrect password" | `ADMIN_PASSWORD` secret never got set |
| Save fails with 500 | KV namespace id still says `PASTE_KV_NAMESPACE_ID` |
| Edits save but don't show | Hard refresh; Cloudflare may be caching `/api/content` |
| Site renders but nothing is editable | Worker not deployed — you're seeing static assets only |
| Music/Discord counts dead locally | Expected. `file://` fails CORS. Test deployed. |
| Theme button greyed out | Ad blocker eating the YouTube embed, or embedding disabled on that upload |

Live logs: `npx wrangler tail`

---

## 9. What's in extras/

`forum-mockup.html` is the themed board index from earlier. It's **not** wired
into the site, because your real forum is ProBoards and running two things
called "the forum" confuses people.

Keep it if you ever move off ProBoards — it's a front-end only, with no posting,
accounts, or storage. Delete the folder otherwise.

---

## 10. Credits

**Aurebesh** by Pixel Sagas, under its freeware licence for non-commercial use.
Credited in the footer. Anything commercial — merch, paid anything — needs their
commercial licence.

**Music** plays through YouTube's official IFrame Player API, so playback stays
on YouTube and the rights holder still gets the view. Don't swap it for a
self-hosted MP3; that's straightforward infringement of a Lucasfilm-owned score.

**Star Wars** and all related marks belong to their respective owners.
Unaffiliated fan project.
