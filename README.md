# Czerka Corporation

Guild site for **Czerka Corp** on SWG Restoration. Static, hosted free on
GitHub Pages, with all copy in one editable file.

```
public/
  index.html      the site — renders from content, no hardcoded copy
  content.js      ALL site copy — this is the file you edit
  CNAME           tells GitHub Pages the custom domain
  admin.html      admin panel — inactive on static hosting (see §6)
  members.html    Discord-gated member area — inactive on static hosting
  favicon.png
worker/index.js   Cloudflare Worker — only used if you do the §6 upgrade
brand/            Discord icon, banner, splash, logo, credit glyph
extras/           the forum mockup, parked (see §7)
wrangler.toml     Worker config — only used for the §6 upgrade
```

The forum is your existing ProBoards at
<https://czerkacorpswg.freeforums.net/>. Every "Forum" link points there.

---

## 1. How it's deployed

Pushing to `main` publishes the site. That's the whole loop.

`.github/workflows/deploy.yml` uploads `public/` to GitHub Pages on every push.
No build step, no bundler — the files in `public/` are the site exactly as they
are on disk.

**One-time setup**, in the repo on github.com:

**Settings → Pages → Source → GitHub Actions**

That's it. The workflow fails with "Pages not enabled" until you flip that once.
Watch the run under the **Actions** tab; it takes about a minute.

---

## 2. DNS

Both domains stay at **Porkbun**. Nothing moves, no nameserver changes.

### czerkacorp.org — serves the site

Porkbun → `czerkacorp.org` → **DNS**. Delete any parking A records first, then
add:

| Type | Host | Answer |
|---|---|---|
| ALIAS | *(blank)* | `arronsnow.github.io` |
| CNAME | `www` | `arronsnow.github.io` |

Porkbun's ALIAS works at the apex where a CNAME isn't legal. If you'd rather be
explicit, four A records to `185.199.108.153`, `185.199.109.153`,
`185.199.110.153`, `185.199.111.153` do the same job.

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

## 3. Editing the site

**Everything is in `public/content.js`**, plain and commented. Status panel,
links, hero headline and buttons, HoloNet ticker, neutrality band, charter
clauses, all five divisions, ops schedule, board members, enlist copy, theme
music, footer.

```bash
git add public/content.js
git commit -m "Update ops schedule"
git push
```

Live in about a minute. Check the **Actions** tab if it seems slow.

`index.html` renders from `content.js` and holds no copy of its own, so you
never edit HTML to change words.

---

## 4. How content flows

1. `content.js` ships with the site and holds every string
2. The page renders those immediately — no blank flash
3. It then tries `/api/content`. On static hosting nothing answers, the fetch
   returns 404, and the code ignores it silently and keeps the defaults

That third step is why the Worker is optional. `public/index.html` guards the
response with `r.ok ? r.json() : null`, so a missing API is a no-op rather than
an error. Nothing in the browser console, nothing visible to a visitor.

---

## 5. Troubleshooting

| Symptom | Cause |
|---|---|
| Actions run fails, "Pages not enabled" | Settings → Pages → Source → GitHub Actions, then re-run |
| Custom domain shows "DNS check unsuccessful" | DNS hasn't propagated yet; wait and hit Check again |
| Site loads on `.github.io` but not the domain | `public/CNAME` got deleted, or the ALIAS record is wrong |
| HTTPS unavailable / certificate error | Normal for the first few minutes after DNS resolves |
| `.net` doesn't redirect | Porkbun URL Forwarding needs a rule for both blank and `www` |
| Edits pushed but site unchanged | Hard refresh (Ctrl+F5) — Pages caches aggressively |
| Music/Discord counts dead locally | Expected. `file://` fails CORS. Test deployed. |
| Theme button greyed out | Ad blocker eating the YouTube embed, or embedding disabled on that upload |

---

## 6. Optional: the admin panel

`admin.html` and `members.html` are still in the repo but **do nothing on static
hosting**. Both need a server: the admin panel checks a password and writes
saved content, and the member area verifies Discord roles. GitHub Pages serves
files and nothing else.

They're kept because `worker/index.js` is complete and tested. If you later want
browser-based editing — changing the site with no git — that means deploying the
Cloudflare Worker in this repo, which requires moving both domains' nameservers
from Porkbun to Cloudflare, since a Worker custom domain only binds to a zone
Cloudflare hosts.

The trade is browser editing in exchange for a second service in the stack. Not
worth it unless someone who won't touch git needs to edit the site.

If you never want that, delete `worker/`, `wrangler.toml`, `public/admin.html`,
`public/members.html`, and the triple-click handler near `index.html:780`.

---

## 7. What's in extras/

`forum-mockup.html` is the themed board index from earlier. It's **not** wired
into the site, because your real forum is ProBoards and running two things
called "the forum" confuses people.

Keep it if you ever move off ProBoards — it's a front-end only, with no posting,
accounts, or storage. Delete the folder otherwise.

---

## 8. Credits

**Aurebesh** by Pixel Sagas, under its freeware licence for non-commercial use.
Credited in the footer. Anything commercial — merch, paid anything — needs their
commercial licence.

**Music** plays through YouTube's official IFrame Player API, so playback stays
on YouTube and the rights holder still gets the view. Don't swap it for a
self-hosted MP3; that's straightforward infringement of a Lucasfilm-owned score.

**Star Wars** and all related marks belong to their respective owners.
Unaffiliated fan project.
