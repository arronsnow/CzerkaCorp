# Czerka Corporation

Guild site for **Czerka Corp** on SWG Restoration. Static, hosted free on
GitHub Pages, with all copy in one editable file.

```
public/
  index.html      the site — renders from content.js, no hardcoded copy
  content.js      ALL site copy — this is the file you edit
  CNAME           tells GitHub Pages the custom domain
  favicon.png
brand/            Discord icon, banner, splash, logo, credit glyph
extras/           the forum mockup, parked (see §7)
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

`content.js` defines `window.CZERKA_DEFAULTS`, one object holding every string
on the site. `index.html` loads it, then `render()` walks the DOM filling each
`data-c="some.key"` element from it.

There is no database, no API, and no build step. The file you edit is the file
the browser downloads. That's the whole reason this runs on free static hosting
and needs nothing else.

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

## 6. What this site deliberately doesn't do

There's no login, no database, and no server — so there's nothing to patch, no
credentials to leak, and no bill that can surprise you. A static site is the
right shape for a guild page that a handful of people edit occasionally.

An earlier version carried a Cloudflare Worker with a password-protected admin
panel and a Discord-role-gated member area. Both were removed in favour of
editing `content.js` on github.com, which does the same job with one less
service to run.

If you ever genuinely need role-gated content, that requires a real backend —
checking someone's Discord roles needs a secret, and a secret can't live in a
public page. It's in the git history: `git log --diff-filter=D --name-only`.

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
