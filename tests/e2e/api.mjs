// API smoke + auth-boundary checks against the local stack. No dependencies (Node 22 fetch).
// Run: `npm run dev` in one terminal, then `node tests/e2e/api.mjs` (BASE=http://localhost:8788 by default).
// Mutates the local D1 (signups, a character, an application): reset with "delete .wrangler/state".
const BASE = process.env.BASE || "http://localhost:8788";
let failed = 0;
const check = (ok, label, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${label}${extra ? "  " + extra : ""}`); if (!ok) failed++; };

function client() {
  const jar = {};
  return async function call(method, path, body, { csrf = true } = {}) {
    const headers = { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; ") };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (csrf && method !== "GET" && jar.cz_csrf) headers["x-czerka-csrf"] = jar.cz_csrf;
    const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    for (const c of res.headers.getSetCookie()) { const [kv] = c.split(";"); const i = kv.indexOf("="); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    const text = await res.text();
    let data = null; try { data = JSON.parse(text); } catch {}
    return { status: res.status, data };
  };
}
async function signedIn(role) { const c = client(); await c("GET", "/api/me"); const r = await c("POST", "/api/auth/dev-login", { role }); if (r.status !== 200) throw new Error(`dev-login ${role}: ${r.status}`); return c; }

const anon = client();
await anon("GET", "/api/me");
for (const p of ["/api/me/dossier", "/api/me/characters", "/api/me/service-record", "/api/auth/sessions", "/api/orders"])
  { const r = await anon("GET", p); check(r.status === 401, `signed-out GET ${p} -> 401`, `got ${r.status}`); }
{ const r = await anon("POST", "/api/auth/dev-login", { role: "member" }, { csrf: false }); check(r.status === 403 && r.data?.error?.code === "CSRF_FAILED", "POST without CSRF header -> 403 CSRF_FAILED", `got ${r.status} ${r.data?.error?.code}`); }

const member = await signedIn("member");
{ const r = await member("GET", "/api/board/applications"); check(r.status === 403, "member GET /api/board/applications -> 403", `got ${r.status}`); }
{ const r = await member("POST", "/api/board/applications/1/decision", { decision: "decline" }); check(r.status === 403, "member POST decision -> 403", `got ${r.status}`); }

// Ops: sign up then withdraw on the first future occurrence (this or next week).
let op, week;
for (const w of [undefined, new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)]) {
  const r = await member("GET", "/api/ops" + (w ? `?week=${w}` : ""));
  op = r.data.data.find((o) => !o.startsAt || Date.parse(o.startsAt) > Date.now() + 60e3); week = r.data.weekStart;
  if (op) break;
}
check(!!op, "a future op exists to sign up for", op ? `${op.title} ${op.date}` : "");
if (op) {
  const s = await member("POST", `/api/ops/${op.id}/signup`, { week, status: "going" });
  check(s.status === 200 && s.data.mySignup?.status === "going", "member signs up for op", `got ${s.status}`);
  const d = await member("DELETE", `/api/ops/${op.id}/signup?week=${week}`);
  const after = await member("GET", `/api/ops?week=${week}`);
  check(d.status === 204 && after.data.data.find((o) => o.id === op.id).mySignup === null, "member withdraws from op", `got ${d.status}`);
}

// Characters: the same member re-adding a name on the same game -> 409 duplicate_character.
const name = `QA Probe ${Date.now() % 100000}`;
{ const r = await member("POST", "/api/me/characters", { game: "swg", server: "restoration", name, faction: "neutral" }); check(r.status === 201, "add character", `got ${r.status}`); }
{ const r = await member("POST", "/api/me/characters", { game: "swg", server: "restoration", name, faction: "neutral" }); check(r.status === 409 && r.data?.error?.code === "duplicate_character", "duplicate character name -> 409 duplicate_character", `got ${r.status} ${r.data?.error?.code}`); }

// Privacy: hide timezone, then signed-out dossier lists it as hidden.
const me = (await member("GET", "/api/me")).data.member;
{ const r = await member("PUT", "/api/me/privacy", { timezone: "hidden" }); check(r.status === 200 && r.data.timezone === "hidden", "set timezone privacy to hidden", `got ${r.status}`); }
{ const r = await client()("GET", `/api/dossiers/${me.id}`); check(r.status === 200 && r.data.hiddenFields.includes("timezone") && r.data.member.timezone?.hidden === true, "signed-out dossier hides timezone", `got ${r.status} ${JSON.stringify(r.data?.hiddenFields)}`); }

// Application -> director approves -> audit row; Discord grant fails locally but is recorded, not a crash.
const applicant = await signedIn("guest");
const app = await applicant("POST", "/api/applications", { applicantName: "QA Applicant", discordHandle: "qa.applicant", characterName: `QA Recruit ${Date.now() % 100000}`, faction: "neutral", primaryDivision: "security", experience: "returning_veteran", website: "" });
check(app.status === 201 || app.status === 409, "submit application", `got ${app.status} ${JSON.stringify(app.data)}`);
const director = await signedIn("director");
const queue = await director("GET", "/api/board/applications");
check(queue.status === 200, "director reads board queue", `got ${queue.status}`);
const target = queue.data?.data?.find((a) => a.applicantName === "QA Applicant");
if (target) {
  const dec = await director("POST", `/api/board/applications/${target.id}/decision`, { decision: "approve", startingRank: "associate", grantRoles: true, createDossier: true });
  check(dec.status === 200 && dec.data.application.status === "approved", "director approves application", `got ${dec.status}`);
  // dev-login ids aren't Discord snowflakes, so the grant is "skipped"; the real failure path
  // (audit status role_grant_failed) is covered by worker/test/board.test.mjs.
  check(["failed", "skipped"].includes(dec.data?.roleGrant?.status), "role grant outcome reported, decision kept", JSON.stringify(dec.data?.roleGrant));
} else check(false, "QA application visible in director queue");

{ const r = await anon("POST", "/api/auth/logout", {}); check(r.status < 300, "logout anon no-op", `got ${r.status}`); }
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
