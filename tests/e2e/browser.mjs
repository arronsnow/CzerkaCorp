// Browser sweep + UI flows against the local stack (`npm run dev`, DEV_AUTH=1).
// Playwright is not a project dependency; run it from the npx cache, e.g.
//   npx -y playwright@1.64.1 install chromium        (once)
//   NODE_PATH=<npx cache>/node_modules node tests/e2e/browser.mjs
// Mutates the local D1 (signups, a character, privacy, an application): reset with "delete .wrangler/state".
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const BASE = process.env.BASE || "http://localhost:8788";
const VIEWPORTS = [[1920, 1080], [1280, 800], [768, 1024], [390, 844]];
let failed = 0;
const check = (ok, label, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${label}${extra ? "  " + extra : ""}`); if (!ok) failed++; };

const browser = await chromium.launch();

// A context signed in through the real dev-login endpoint (cookies land in the context).
async function ctxAs(role, viewport = { width: 1280, height: 800 }) {
  const ctx = await browser.newContext({ viewport });
  if (role) {
    const me = await ctx.request.get(BASE + "/api/me");
    const csrf = (await ctx.cookies()).find((c) => c.name === "cz_csrf")?.value;
    const r = await ctx.request.post(BASE + "/api/auth/dev-login", { data: { role }, headers: { "X-Czerka-CSRF": csrf } });
    if (!me.ok() || r.status() !== 200) throw new Error(`dev-login ${role}: ${r.status()}`);
  }
  return ctx;
}
function watch(page) {
  const errors = [], missing = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("response", (r) => { if (r.status() === 404) missing.push(r.url()); });
  return { errors, missing };
}
const settle = (page) => page.waitForLoadState("networkidle").catch(() => {});

// ---------- sweep: every page at every viewport ----------
const seedId = 3; // Pell Arrano, seeded member
const PAGES = ["index.html", "operations.html", "enlist.html", "personnel.html", `dossier.html?id=${seedId}`, "dossier-edit.html",
  "network/index.html", "network/dashboard.html", "network/board.html"];
for (const [width, height] of VIEWPORTS) {
  // director sees every page's signed-in state; network/index.html redirects signed-in users, so load it signed out.
  const signedIn = await ctxAs("director", { width, height });
  const signedOut = await browser.newContext({ viewport: { width, height } });
  for (const p of PAGES) {
    const page = await (p === "network/index.html" ? signedOut : signedIn).newPage();
    const w = watch(page);
    await page.goto(`${BASE}/${p}`); await settle(page); await page.waitForTimeout(300);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    // Tab twice (skip link, then first header control) and confirm the focused element draws a ring.
    const rings = [];
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press("Tab");
      rings.push(await page.evaluate(() => {
        const el = document.activeElement; if (!el || el === document.body) return null;
        const s = getComputedStyle(el);
        return (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none";
      }));
    }
    const tag = `${width}x${height} ${p}`;
    check(w.errors.length === 0, `${tag} console clean`, w.errors.slice(0, 3).join(" | "));
    check(w.missing.length === 0, `${tag} no 404s`, w.missing.slice(0, 3).join(" "));
    check(overflow <= 1, `${tag} no horizontal overflow`, overflow > 1 ? `${overflow}px` : "");
    check(rings.filter((r) => r !== null).length > 0 && rings.every((r) => r !== false), `${tag} visible focus ring`, JSON.stringify(rings));
    if (p === "index.html") {
      const ids = await page.evaluate(() => ["charter", "divisions", "operations", "board", "enlist"].filter((id) => !document.getElementById(id)));
      check(ids.length === 0, `${tag} legacy anchors present`, ids.join(","));
    }
    await page.close();
  }
  await signedIn.close(); await signedOut.close();
}

// ---------- flow: dev-login form on the sign-in page ----------
{
  const ctx = await browser.newContext(); const page = await ctx.newPage(); const w = watch(page);
  await page.goto(BASE + "/network/index.html"); await settle(page);
  await page.locator("#si-dev").waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
  check(await page.locator("#si-dev").isVisible(), "sign-in page shows DEV-ONLY form on localhost");
  await page.selectOption("#si-dev-role", "member");
  await Promise.all([page.waitForURL(/\/network\/dashboard/), page.locator("#si-dev [type=submit], #si-dev button").first().click()]);
  await settle(page);
  check(/\/network\/dashboard/.test(page.url()), "dev sign-in as member lands on dashboard");
  check(w.errors.length === 0, "sign-in -> dashboard console clean", w.errors.join(" | "));
  await ctx.close();
}

// ---------- flow: member signs up for an op -> dashboard next op -> withdraw ----------
{
  const ctx = await ctxAs("member"); const page = await ctx.newPage();
  const csrf = (await ctx.cookies()).find((c) => c.name === "cz_csrf").value;
  const ops = await (await ctx.request.get(BASE + "/api/ops")).json();
  const op = ops.data.find((o) => !o.startsAt || Date.parse(o.startsAt) > Date.now() + 60e3);
  const week = ops.weekStart;
  if (op) {
    const s = await ctx.request.post(`${BASE}/api/ops/${op.id}/signup`, { data: { week, status: "going" }, headers: { "X-Czerka-CSRF": csrf } });
    check(s.status() === 200, "member signs up for op", `${s.status()}`);
    await page.goto(BASE + "/network/dashboard.html"); await settle(page);
    const next = await page.locator("#nd-next").innerText();
    check(next.toLowerCase().includes(op.title.toLowerCase()), "dashboard shows next op", next.replace(/\s+/g, " ").slice(0, 80));
    const d = await ctx.request.delete(`${BASE}/api/ops/${op.id}/signup?week=${week}`, { headers: { "X-Czerka-CSRF": csrf } });
    check(d.status() === 204, "member withdraws from op", `${d.status()}`);
  } else check(false, "a future op exists this week");
  await ctx.close();
}

// ---------- flow: add character via dossier-edit, duplicate shows the error ----------
{
  const ctx = await ctxAs("member"); const page = await ctx.newPage(); const w = watch(page);
  const name = `UI Probe ${Date.now() % 100000}`;
  async function addChar() {
    await page.goto(BASE + "/dossier-edit.html"); await settle(page);
    await page.locator('[data-char="new"]').click();
    await page.fill("#f-name", name);
    await page.locator("#save").click(); await settle(page); await page.waitForTimeout(500);
  }
  await addChar();
  const chars = await (await ctx.request.get(BASE + "/api/me/characters")).json();
  check(chars.data.some((c) => c.name === name), "add character through dossier-edit");
  page.on("dialog", (d) => d.accept());
  await addChar();
  const err = (await page.locator("#e-name").innerText().catch(() => "")).trim();
  check(/already list/i.test(err), "duplicate name shows duplicate_character error on the name field", err.slice(0, 90));
  // Privacy: hide time zone via the aside radios.
  await page.goto(BASE + "/dossier-edit.html"); await settle(page);
  await page.locator('input[data-pv="timezone"][value="hidden"]').check(); await settle(page); await page.waitForTimeout(500);
  const priv = await (await ctx.request.get(BASE + "/api/me/dossier")).json();
  check(priv.privacy.timezone === "hidden", "time zone set Hidden from dossier-edit");
  const memberId = priv.member.id;
  const anon = await browser.newContext(); const p2 = await anon.newPage();
  await p2.goto(`${BASE}/dossier.html?id=${memberId}`); await settle(p2);
  check((await p2.locator("main").innerText()).includes("Hidden by member"), "signed-out dossier shows 'Hidden by member'");
  await anon.close();
  check(w.errors.filter((e) => !/409/.test(e)).length === 0, "dossier-edit console clean (except the expected 409)", w.errors.join(" | "));
  await ctx.close();
}

// ---------- flow: enlist through the UI, director approves in the board console ----------
const applicant = `UI Recruit ${Date.now() % 100000}`;
{
  const ctx = await browser.newContext(); const page = await ctx.newPage(); const w = watch(page);
  await page.goto(BASE + "/enlist.html"); await settle(page);
  for (let step = 0; step < 6 && !(await page.locator("#done").isVisible()); step++) {
    for (const input of await page.locator("[data-step]:not([hidden]) input[type=text]:visible, [data-step]:not([hidden]) textarea:visible").all()) {
      const id = await input.getAttribute("id");
      if (id === "f-website" || id === "f-about") continue;
      if (!(await input.inputValue())) await input.fill(id === "f-characterName" ? applicant : id === "f-discordHandle" ? "ui.recruit" : "Human");
    }
    for (const group of await page.locator("[data-step]:not([hidden]) [data-field]").all()) {
      const radios = group.locator("input[type=radio]");
      if (await radios.count() && !(await group.locator("input[type=radio]:checked").count())) await radios.first().check({ force: true });
    }
    for (const sel of await page.locator("[data-step]:not([hidden]) select:visible").all())
      if (!(await sel.inputValue())) await sel.selectOption({ index: 1 });
    const primary = page.locator('input[name="primaryDivision"]:visible');
    if (await primary.count() && !(await page.locator('input[name="primaryDivision"]:checked').count())) await primary.first().check({ force: true });
    await page.locator("#next").click(); await settle(page); await page.waitForTimeout(300);
  }
  const done = await page.locator("#done").isVisible();
  check(done, "enlist application submitted through the UI", done ? (await page.locator("#done").innerText()).replace(/\s+/g, " ").slice(0, 60) : (await page.locator("#err-summary").innerText().catch(() => "")).slice(0, 120));
  check(w.errors.length === 0, "enlist console clean", w.errors.join(" | "));
  await ctx.close();
}
{
  const ctx = await ctxAs("director"); const page = await ctx.newPage(); const w = watch(page);
  await page.goto(BASE + "/network/board.html"); await settle(page);
  const row = page.locator("tr, li, article").filter({ hasText: applicant }).locator("[data-review]").first();
  if (await row.count()) {
    await row.click();
    await page.locator("#dlg").waitFor({ state: "visible" });
    await page.locator('#dlg [data-decision="approve"]').click();
    await settle(page); await page.waitForTimeout(500);
    const apps = await (await ctx.request.get(BASE + "/api/board/applications?status=approved")).json();
    check(apps.data.some((a) => a.applicantName === applicant), "director approves the UI application in the board console");
  } else check(false, "UI application listed in board queue");
  check(w.errors.length === 0, "board console console clean", w.errors.join(" | "));
  await ctx.close();
}

// ---------- flow: Aurebesh immersion keeps English labels ----------
{
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  await page.goto(BASE + "/index.html"); await settle(page);
  const before = await page.locator("nav").first().innerText();
  await page.locator("[data-aure-toggle]").first().click();
  const on = await page.evaluate(() => document.documentElement.classList.contains("aure-on"));
  const after = await page.locator("nav").first().innerText();
  check(on && after.trim() === before.trim() && /\w{3,}/.test(after), "Aurebesh on keeps English nav labels");
  await page.reload(); await settle(page);
  check(await page.evaluate(() => document.documentElement.classList.contains("aure-on")), "Aurebesh setting persists on reload");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(overflow <= 1, "Aurebesh on: no horizontal overflow at 1280", `${overflow}px`);
  await ctx.close();
}

await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
