/* ------------------------------------------------------------------
   Czerka Network — network/index.html (sign-in) and network/dashboard.html.

   Sign-in: Discord OAuth is the only way in (GET /api/auth/login). On
   localhost, a DEV-ONLY role sign-in appears when POST /api/auth/dev-login
   answers 422 to an empty body (the route 404s everywhere else).
   Dashboard: GET /api/me, then dossier, ops (this + next week), notices,
   service record and (member+) orders. 401 -> sign-in. Unreachable API ->
   an honest offline state. Every mutation goes through CzerkaAPI (CSRF).
   ------------------------------------------------------------------ */
(function () {
  "use strict";
  const { C, esc, fmt, url, render, toast } = window.Czerka;
  const API = window.CzerkaAPI;
  const N = C.network || {}, D = C.dossier || {};
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  // shortcut: network.enabled is false until the Worker ships; localhost still talks to `wrangler dev`.
  const live = !!API && (N.enabled || local);
  const $ = id => document.getElementById(id);

  // shortcut: dashboard strings content.js doesn't carry yet; network.dashboard overrides them.
  const T = Object.assign({
    eyebrow: "Employee terminal · Session verified",
    morning: "Good morning,", afternoon: "Good afternoon,", evening: "Good evening,",
    nextOp: "Your next operation", signedUp: "Signed up", noNext: "You're not signed up for anything in the next two weeks.",
    browseOps: "Pick an operation below", changeChar: "Change character", withdraw: "Withdraw",
    youAre: "You're down as: {who}.", inDays: "In {n} days", today: "Today", tomorrow: "Tomorrow",
    thisWeek: "This week", fullSchedule: "Full schedule", signUp: "Sign up", going: "Going",
    goingCount: "{n} going", yourDivision: "your division", noOps: "Nothing else scheduled this week.",
    membersOnly: "Sign-ups open to members",
    characters: "Your characters", primary: "Primary", edit: "Edit", addChar: "+ Add a character, any game or server",
    noChars: "No characters on file yet.",
    noticesTitle: "Corporate notices", aud: { employees: "Employees only", members: "All members", public: "Public" },
    noNotices: "No notices posted.",
    ordersTitle: "Member orders · Logistics queue", open: "{n} open", claim: "Claim", markDone: "Mark done", release: "Release",
    unclaimed: "Unclaimed", claimedByYou: "Claimed by you", claimedBy: "Claimed by {name}", yourRequest: "Your request",
    pieces: "{n} pieces", forWho: "For {name}", supplied: "materials supplied", due: "due {date}",
    recordMeta: "Logged by division leads",
    dossierPct: "Dossier {n}% complete", missing: "Missing:", complete: "Every field filled in.",
    division: "Division", faction: "Faction", chars: "Characters", joined: "Joined", opsAttended: "Ops attended",
    onServer: "{n} on {server}", days: "{n} days", logged: "{n} logged by leads",
    listed: "Listed", unlisted: "Unlisted", viewCard: "View public card",
    linked: "Linked", roles: "Roles: {roles}",
    role: { guest: "Guest", applicant: "Applicant", member: "Member", lead: "Lead", director: "Director" },
    board: "Board", contracts: "Contracts",
    changeTitle: "Change character for {op}", charLabel: "Character", none: "No character", save: "Save", cancel: "Cancel",
    saved: "Saved.", signedUpFor: "Signed up for {op}.", withdrew: "Withdrew from {op}.", claimed: "Order claimed.",
    failed: "That didn't go through: {msg}", loadFailed: "Couldn't load this panel.",
    offTitle: "Czerka Network unreachable", publicSite: "Back to the public site",
    missingLabels: { primaryCharacter: "primary character", primaryDivision: "primary division", biography: "biography",
      timezone: "time zone", activities: "preferred activities", altCharacters: "alt characters", professions: "professions" }
  }, N.dashboard);

  const divName = id => (C.divisions?.items || []).find(d => d.id === id)?.name || id || "";
  const initials = s => String(s || "?").split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase();
  const avatar = (m, cls = "") => `<span class="avatar ${cls}" aria-hidden="true">${m.avatarUrl
    ? `<img src="${esc(m.avatarUrl)}" alt="" width="56" height="56">` : esc(initials(m.displayName || m.name))}</span>`;
  const errMsg = e => (e && e.message) || "error";

  /* ================= sign-in ================= */
  function signin() {
    const S = N.signin || {};
    render();
    $("si-scopes").innerHTML = (S.scopes || []).map(s => `
      <li class="si__scope ${s.ok ? "" : "si__scope--no"}">
        <span class="si__scope-ico" aria-hidden="true">${s.ok ? "✓" : "✕"}</span>
        <span><strong><span class="vh">${s.ok ? "Shared: " : "Never shared: "}</span>${esc(s.title)}</strong>
        <small>${esc(s.body)}</small></span></li>`).join("");

    const term = (state) => {
      $("si-term").innerHTML = (S.terminal || []).map((t, i, a) => {
        const last = i === a.length - 1;
        const k = t.s ? `${t.k} ${t.v}` : t.k; // "route czerkacorp.org/network ..... secure (TLS)"
        const v = last && state ? state : (t.s || t.v);
        return `<li><span class="si__k">${esc(k)}</span><span class="si__dots" aria-hidden="true"></span>
          <span class="${last ? "si__v si__v--cursor" : "si__v"}">${esc(v)}</span></li>`;
      }).join("");
    };
    term();

    const alertBox = (msg, retry) => {
      $("si-alert").innerHTML = msg ? `<div class="alert alert--danger si__alert"><span aria-hidden="true">!</span>
        <div><strong>${esc(msg)}</strong>${retry ? `<p><button type="button" class="link-arrow" id="si-retry">${esc(N.retry || "Try again")}</button></p>` : ""}</div></div>` : "";
    };
    const err = new URLSearchParams(location.search).get("error");
    if (err) alertBox((S.errors || {})[err] || (S.errors || {}).discord_unavailable);

    const btn = $("si-discord");
    const offline = () => {
      btn.setAttribute("aria-disabled", "true");
      btn.removeAttribute("href");
      term(N.unavailable || "unreachable");
      alertBox(`${N.unavailable}. ${N.unavailableBody || ""}`, live);
    };
    if (!live) return offline();
    btn.href = API.loginUrl("/network/dashboard.html");

    const check = () => API.get("/api/me").then(me => {
      if (me && me.authenticated) return location.replace("dashboard.html");
      btn.removeAttribute("aria-disabled");
      btn.href = API.loginUrl("/network/dashboard.html");
      if (!err) alertBox("");
      term();
      if (local) devProbe();
    }).catch(offline);
    check();
    document.addEventListener("click", e => { if (e.target.id === "si-retry") { alertBox(""); check(); } });

    function devProbe() {
      API.post("/api/auth/dev-login", {}).catch(e => {
        if (e.code !== "VALIDATION_ERROR") return; // 404 = dev login off
        const f = $("si-dev");
        f.hidden = false;
        f.onsubmit = ev => {
          ev.preventDefault();
          API.post("/api/auth/dev-login", { role: $("si-dev-role").value })
            .then(() => location.replace("dashboard.html"))
            .catch(x => alertBox(fmt(T.failed, { msg: errMsg(x) })));
        };
      });
    }
  }

  /* ================= dashboard ================= */
  const ET = "America/New_York";
  const etDate = d => new Intl.DateTimeFormat("en-CA", { timeZone: ET, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const addDays = (iso, n) => new Date(Date.parse(iso + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
  const dayOf = (iso, opt) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...opt }).format(new Date(iso + "T00:00:00Z"));
  const isUpcoming = op => op.startsAt ? Date.parse(op.startsAt) > Date.now() : op.date >= etDate(new Date());
  const sortKey = op => op.startsAt || op.date + "T23:59";
  const rank = r => ["anonymous", "guest", "applicant", "member", "lead", "director"].indexOf(r);

  const st = { me: null, dossier: null, ops: [], weekStart: null, notices: [], orders: [], record: null };
  const isMember = () => rank(st.me?.role) >= rank("member");

  function fail(e, el) {
    if (e && e.status === 401) { location.replace("index.html"); return true; }
    if (el) el.innerHTML = `<p class="nd__empty">${esc(e?.code === "offline" ? N.unavailable : T.loadFailed)}
      <button type="button" class="link-arrow" data-retry>${esc(N.retry || "Try again")}</button></p>`;
    return false;
  }
  const say = msg => { $("nd-live").textContent = msg; toast(msg); };

  async function act(promise, okMsg, reload) {
    try { await promise; say(okMsg); }
    catch (e) { if (fail(e)) return; say(fmt(T.failed, { msg: errMsg(e) })); }
    await reload();
  }

  /* ---- header / shell ---- */
  function paintShell() {
    const me = st.me, m = me.member || {};
    const items = (T.nav || ["Dashboard", "Operations", "Personnel", "Divisions"]).map((label, i) =>
      ({ label, href: ["network/dashboard.html", "operations.html", "personnel.html", "index.html#divisions"][i] }));
    if (me.role === "director") items.push({ label: T.board, href: "network/board.html" });
    const links = items.map((it, i) => `<a href="${esc(url(it.href))}"${i === 0 ? ' aria-current="page"' : ""}>${esc(it.label)}</a>`).join("");
    $("nd-nav").innerHTML = links;
    $("nd-subnav").innerHTML = links;
    const roleLabel = [T.role[me.role] || me.role, divName(m.primaryDivision)].filter(Boolean).join(" · ");
    $("nd-who").innerHTML = `${avatar(m, "avatar--sm")}<span class="nd__who-txt"><strong>${esc(m.displayName)}</strong>
      <span class="meta">${esc(roleLabel)}${m.rank ? " · " + esc(D.ranks?.[m.rank] || m.rank) : ""}</span></span>`;
    const nb = $("nd-notices-btn");
    nb.hidden = false;
    nb.textContent = `${N.dashboard?.notices || "Notices"} ${me.unreadNotices || 0}`;
    nb.setAttribute("aria-label", `${N.dashboard?.notices || "Notices"}: ${fmt(N.dashboard?.unread || "{n} unread", { n: me.unreadNotices || 0 })}`);

    const h = new Date().getHours();
    const first = String(m.displayName || "").split(/\s+/)[0];
    $("nd-eyebrow").textContent = T.eyebrow;
    $("nd-hello").innerHTML = `${esc(h < 12 ? T.morning : h < 18 ? T.afternoon : T.evening)} <em>${esc(first)}.</em>`;
    const now = new Intl.DateTimeFormat("en-GB", { timeZone: ET, weekday: "long", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
    $("nd-clock").textContent = `${now} ET · Role: ${roleLabel}`;
    document.title = `${first} — ${N.name || "Czerka Network"}`;

    const B = N.dashboard || {};
    const banner = me.role === "guest" ? [B.guestTitle, B.guestBody, true] : me.role === "applicant" ? [B.applicantTitle, B.applicantBody, false] : null;
    $("nd-banner").innerHTML = banner ? `<div class="alert nd__banner"><span aria-hidden="true">!</span><div><strong>${esc(banner[0])}</strong>
      <p>${esc(banner[1])}${banner[2] ? ` <a class="link" href="${url("enlist.html")}">${esc(C.network?.signin?.notMemberCta || "Apply")}</a>` : ""}</p></div></div>` : "";

    $("nd-next-t").textContent = T.nextOp;
    $("nd-week-t").textContent = T.thisWeek;
    $("nd-week-all").textContent = T.fullSchedule + " →";
    $("nd-chars-t").textContent = T.characters;
    $("nd-notices-t").textContent = T.noticesTitle;
    $("nd-orders-t").textContent = T.ordersTitle;
    $("nd-record-t").textContent = N.dashboard?.serviceRecord || "Service record";
    $("nd-record-meta").textContent = T.recordMeta;
    $("nd-dossier-t").textContent = N.dashboard?.dossier || "Your dossier";
    $("nd-orders-panel").hidden = !isMember();
  }

  /* ---- operations ---- */
  async function loadOps() {
    try {
      const a = await API.get("/api/ops");
      const b = await API.get("/api/ops?week=" + addDays(a.weekStart, 7));
      st.weekStart = a.weekStart;
      st.ops = [...(a.data || []).map(o => ({ ...o, _week: a.weekStart })), ...(b.data || []).map(o => ({ ...o, _week: b.weekStart }))];
      paintOps();
    } catch (e) { if (!fail(e, $("nd-week"))) fail(e, $("nd-next")); }
  }

  const timeLbl = op => op.startTime ? `${op.startTime} ET` : (C.ops?.timeTbc || "Time TBC");
  const charName = id => (st.dossier?.characters || []).find(c => c.id === id)?.name;

  function paintOps() {
    const up = st.ops.filter(isUpcoming).sort((x, y) => sortKey(x).localeCompare(sortKey(y)));
    const next = up.find(o => o.mySignup);
    const nextEl = $("nd-next");
    $("nd-next-meta").textContent = next ? T.signedUp : "";
    if (!next) {
      nextEl.innerHTML = `<p class="nd__empty">${esc(T.noNext)} <a class="link" href="#nd-week">${esc(T.browseOps)}</a></p>`;
    } else {
      const ahead = Math.round((Date.parse(next.date) - Date.parse(etDate(new Date()))) / 864e5);
      const when = ahead === 0 ? T.today : ahead === 1 ? T.tomorrow : fmt(T.inDays, { n: ahead });
      const who = [next.mySignup.note, charName(next.mySignup.characterId)].filter(Boolean).join(", ");
      nextEl.innerHTML = `<div class="nd__op">
        <div class="nd__date"><span class="nd__dow">${esc(dayOf(next.date, { weekday: "long" }))}</span>
          <span class="nd__dd">${esc(dayOf(next.date, { day: "numeric" }))}</span>
          <span class="nd__dt">${esc(timeLbl(next))}<br>${esc(when)}</span></div>
        <div class="nd__op-bd">
          <span class="tag tag--gold">${esc(divName(next.division))}</span>
          <h3 class="nd__op-title">${esc(next.title)}</h3>
          <p class="nd__op-note">${esc([next.location, who && fmt(T.youAre, { who })].filter(Boolean).join(". "))}</p>
          <div class="nd__btns">
            <button type="button" class="btn btn--ghost btn--sm" data-change="${next.id}" data-week="${next._week}">${esc(T.changeChar)}</button>
            <button type="button" class="btn btn--ghost btn--sm" data-withdraw="${next.id}" data-week="${next._week}">${esc(T.withdraw)}</button>
          </div>
        </div></div>`;
    }

    const week = up.filter(o => o._week === st.weekStart);
    const myDiv = st.me.member?.primaryDivision;
    $("nd-week").innerHTML = week.length ? `<ul class="rows">${week.map(o => {
      const mine = o.division === myDiv;
      const action = !isMember() ? "" : o.mySignup
        ? `<span class="tag tag--ok">${esc(T.going)}</span><button type="button" class="btn btn--ghost btn--sm" data-withdraw="${o.id}" data-week="${o._week}" aria-label="${esc(T.withdraw)}: ${esc(o.title)}">${esc(T.withdraw)}</button>`
        : `<button type="button" class="btn ${mine ? "btn--primary" : "btn--ghost"} btn--sm" data-signup="${o.id}" data-week="${o._week}" aria-label="${esc(T.signUp)}: ${esc(o.title)}">${esc(T.signUp)}</button>`;
      return `<li class="sched nd__sched">
        <span class="sched__day">${esc(dayOf(o.date, { weekday: "short" }))}</span>
        <span><span class="sched__op">${esc(o.title)}</span>
        <span class="sched__sub">${esc([divName(o.division), timeLbl(o), fmt(T.goingCount, { n: o.goingCount || 0 }), mine ? T.yourDivision : ""].filter(Boolean).join(" · "))}</span></span>
        <span class="nd__act">${action}</span></li>`;
    }).join("")}</ul>${isMember() ? "" : `<p class="panel__ft">${esc(T.membersOnly)}</p>`}`
      : `<p class="nd__empty">${esc(T.noOps)}</p>`;
  }

  const opById = (id, week) => st.ops.find(o => String(o.id) === String(id) && o._week === week) || {};

  function signup(id, week, characterId) {
    const op = opById(id, week);
    const cid = characterId !== undefined ? characterId : (st.dossier?.characters || []).find(c => c.isPrimary)?.id ?? null;
    const body = { week, characterId: cid, status: op.mySignup?.status || "going" };
    if (op.mySignup?.note) body.note = op.mySignup.note;
    return act(API.post(`/api/ops/${id}/signup`, body),
      characterId !== undefined ? T.saved : fmt(T.signedUpFor, { op: op.title }), loadOps);
  }

  function changeCharacter(id, week) {
    const op = opById(id, week), dlg = $("nd-char-dialog"), sel = $("nd-dlg-char");
    $("nd-dlg-t").textContent = fmt(T.changeTitle, { op: op.title });
    $("nd-dlg-l").textContent = T.charLabel;
    $("nd-dlg-cancel").textContent = T.cancel;
    $("nd-dlg-save").textContent = T.save;
    sel.innerHTML = `<option value="">${esc(T.none)}</option>` + (st.dossier?.characters || [])
      .map(c => `<option value="${c.id}"${c.id === op.mySignup?.characterId ? " selected" : ""}>${esc(c.name)}</option>`).join("");
    dlg.onclose = () => { if (dlg.returnValue === "save") signup(id, week, sel.value ? Number(sel.value) : null); };
    dlg.returnValue = "";
    dlg.showModal();
  }

  /* ---- dossier, characters, discord ---- */
  async function loadDossier() {
    try { st.dossier = await API.get("/api/me/dossier"); paintDossier(); }
    catch (e) { if (!fail(e, $("nd-dossier"))) fail(e, $("nd-chars")); }
  }

  const charSub = c => [c.species,
    (c.professions || []).map(p => [D.tiers?.[p.tier] || p.tier, p.name].filter(Boolean).join(" ")).join(" / "),
    (D.factions?.[c.faction] || c.faction) + (c.factionStatus ? ` (${(D.factionStatus?.[c.factionStatus] || c.factionStatus).toLowerCase()})` : "")
  ].filter(Boolean).join(" · ");

  function paintDossier() {
    const d = st.dossier, m = d.member || {}, chars = d.characters || [], pc = chars.find(c => c.isPrimary) || chars[0];
    const edit = url("dossier-edit.html");
    $("nd-chars-meta").textContent = pc ? (D.servers?.[pc.server] || pc.server || "") : "";
    $("nd-chars").innerHTML = `<ul class="rows">${chars.map(c => `<li class="nd__char">
        ${avatar({ name: c.name }, "avatar--sm")}
        <span><strong>${esc(c.name)}</strong>${c.isPrimary ? ` <span class="tag tag--gold">${esc(T.primary)}</span>` : ""}
        <span class="sched__sub">${esc(charSub(c))}</span></span>
        <a class="link-arrow" href="${edit}#char-${c.id}" aria-label="${esc(T.edit)} ${esc(c.name)}">${esc(T.edit)}</a></li>`).join("")}
      </ul>${chars.length ? "" : `<p class="nd__empty">${esc(T.noChars)}</p>`}
      <a class="nd__add" href="${edit}#add-character">${esc(T.addChar)}</a>`;

    const comp = d.completeness || { percent: 0, missing: [] };
    const missing = (comp.missing || []).map(k => `<a class="link" href="${edit}#${esc(k)}">${esc(T.missingLabels[k] || k.replace(/([A-Z])/g, " $1").toLowerCase())}</a>`).join(", ");
    $("nd-dossier-vis").innerHTML = `<span class="tag ${m.isListed ? "tag--gold" : "tag--muted"}">${esc(m.isListed ? T.listed : T.unlisted)}</span>`;
    const joined = m.joinedAt ? new Date(m.joinedAt) : null;
    const rows = [
      [T.division, [m.primaryDivision && divName(m.primaryDivision) + " (primary)", ...(m.divisions || []).map(divName)].filter(Boolean).join(" · ") || "—"],
      [T.faction, pc ? (D.factions?.[pc.faction] || pc.faction) : "—"],
      [T.chars, pc ? fmt(T.onServer, { n: chars.length, server: D.servers?.[pc.server] || pc.server }) : "0"],
      [T.joined, joined ? `${joined.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })} · ${fmt(T.days, { n: Math.floor((Date.now() - joined) / 864e5) })}` : "—"],
      [T.opsAttended, fmt(T.logged, { n: d.stats?.opsAttended ?? 0 })]
    ];
    const prof = pc ? (pc.professions || []).map(p => [D.tiers?.[p.tier] || p.tier, p.name].filter(Boolean).join(" ")).join(" / ") : "";
    $("nd-dossier").innerHTML = `
      <div class="nd__id">${avatar(m, "nd__avatar")}
        <div><p class="meta">${esc([m.employeeNo, D.ranks?.[m.rank] || m.rank].filter(Boolean).join(" · "))}</p>
        <p class="nd__name">${esc(m.displayName)}</p>
        <p class="nd__sub">${esc([prof, pc?.home].filter(Boolean).join(" · "))}</p></div></div>
      <div class="nd__meter">
        <p class="meta" id="nd-pct">${esc(fmt(T.dossierPct, { n: comp.percent }))}</p>
        <div class="nd__bar" role="meter" aria-labelledby="nd-pct" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${comp.percent}"><i style="width:${Math.max(0, Math.min(100, comp.percent))}%"></i></div>
        <p class="nd__missing">${missing ? `${esc(T.missing)} ${missing}` : esc(T.complete)}</p>
      </div>
      <dl class="status">${rows.map(([k, v]) => `<div class="status__row"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
      <div class="nd__btns nd__pad">
        <a class="btn btn--primary btn--sm" href="${edit}">${esc(D.edit?.heading || "Edit dossier")}</a>
        <a class="btn btn--ghost btn--sm" href="${url("dossier.html?id=" + encodeURIComponent(m.id))}">${esc(T.viewCard)}</a>
      </div>`;
  }

  function paintDiscord() {
    const me = st.me, m = me.member || {};
    const roles = [T.role[me.role] || me.role, ...[m.primaryDivision, ...(m.divisions || [])].filter(Boolean).map(divName)].join(" · ");
    $("nd-discord-status").innerHTML = `<span class="dot" aria-hidden="true"></span>${esc(T.linked)}`;
    $("nd-discord").innerHTML = `<div class="nd__char nd__pad">${avatar(m, "avatar--sm")}
      <span><strong>${esc(m.discordUsername || m.displayName)}</strong><span class="sched__sub">${esc(fmt(T.roles, { roles }))}</span></span></div>
      <div class="nd__btns nd__pad nd__signout">
        <button type="button" class="btn btn--ghost btn--sm" id="nd-signout">${esc(N.signOut || "Sign out")}</button>
        <button type="button" class="btn btn--ghost btn--sm" id="nd-signout-all">${esc(N.signOutAll || "Sign out everywhere")}</button>
      </div>`;
  }

  /* ---- notices ---- */
  async function loadNotices() {
    try {
      st.notices = (await API.get("/api/notices")).data || [];
      const unread = st.notices.filter(n => n.isUnread).length;
      $("nd-notices-meta").textContent = unread ? fmt(N.dashboard?.unread || "{n} unread", { n: unread }) : "";
      $("nd-notice-list").innerHTML = st.notices.length ? `<ul class="rows">${st.notices.map(n => `
        <li class="nd__notice${n.isUnread ? " is-unread" : ""}">
          <p class="meta"><span class="tag ${n.audience === "employees" ? "tag--danger" : ""}">${esc(T.aud[n.audience] || n.audience)}</span>
          ${esc([n.publishedAt && new Date(n.publishedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" }), n.authorLabel].filter(Boolean).join(" · "))}
          ${n.isUnread ? '<span class="vh">, unread</span>' : ""}</p>
          <h3 class="nd__notice-t">${esc(n.title)}</h3>
          <p class="nd__notice-b">${esc(n.body)}</p></li>`).join("")}</ul>`
        : `<p class="nd__empty">${esc(T.noNotices)}</p>`;
      if (unread) API.post("/api/notices/seen").catch(() => {}); // highlight stays for this visit
    } catch (e) { fail(e, $("nd-notice-list")); }
  }

  /* ---- orders (member+) ---- */
  async function loadOrders() {
    if (!isMember()) return;
    try {
      st.orders = (await API.get("/api/orders")).data || [];
      $("nd-orders-meta").textContent = fmt(T.open, { n: st.orders.filter(o => o.status === "open").length });
      $("nd-orders").innerHTML = st.orders.length ? `<ul class="rows">${st.orders.map(o => {
        const tag = o.isClaimedByMe ? [T.claimedByYou, "tag--gold"] : o.isMine ? [T.yourRequest, ""]
          : o.status === "open" ? [T.unclaimed, "tag--gold"] : [fmt(T.claimedBy, { name: o.claimedBy?.displayName || "" }), "tag--muted"];
        const btn = o.isClaimedByMe
          ? `<button type="button" class="btn btn--ghost btn--sm" data-order="${o.id}" data-status="done">${esc(T.markDone)}</button>
             <button type="button" class="btn btn--ghost btn--sm" data-order="${o.id}" data-status="open">${esc(T.release)}</button>`
          : o.status === "open" && !o.isMine ? `<button type="button" class="btn btn--ghost btn--sm" data-claim="${o.id}" aria-label="${esc(T.claim)}: ${esc(o.item)}">${esc(T.claim)}</button>` : "";
        const sub = [fmt(T.forWho, { name: o.requester?.displayName || "" }), divName(o.requester?.primaryDivision),
          o.materialsSupplied && T.supplied, o.dueOn && fmt(T.due, { date: dayOf(o.dueOn, { weekday: "short", day: "numeric", month: "short" }) })].filter(Boolean).join(" · ");
        return `<li class="nd__order"><span><strong>${esc(o.item)}${o.quantity > 1 ? ", " + esc(fmt(T.pieces, { n: o.quantity })) : ""}</strong>
          <span class="sched__sub">${esc(sub)}</span></span>
          <span class="nd__act"><span class="tag ${tag[1]}">${esc(tag[0])}</span>${btn}</span></li>`;
      }).join("")}</ul>` : `<p class="nd__empty">${esc(N.dashboard?.noOrders || "No open orders.")}</p>`;
    } catch (e) { fail(e, $("nd-orders")); }
  }

  /* ---- service record ---- */
  async function loadRecord() {
    try {
      const r = (await API.get("/api/me/service-record")).data || [];
      $("nd-record").innerHTML = r.length ? `<ul class="rows">${r.map(x => `<li class="nd__rec">
        <span class="nd__rec-ico${x.kind === "commendation" ? " is-solid" : ""}" aria-hidden="true"></span>
        <span><strong>${esc(x.title)}</strong><span class="sched__sub">${esc([x.detail, dayOf(x.occurredOn, { day: "numeric", month: "short" })].filter(Boolean).join(" · "))}</span></span>
        <span class="meta">${esc(x.loggedBy || "")}</span></li>`).join("")}</ul>`
        : `<p class="nd__empty">${esc(N.dashboard?.noRecord)}</p>`;
    } catch (e) { fail(e, $("nd-record")); }
  }

  function offline() {
    const main = $("main");
    main.setAttribute("aria-busy", "false");
    main.innerHTML = `<div class="panel panel--offline nd__offline" role="alert">
      <h1 class="h3">${esc(T.offTitle)}</h1><p>${esc(N.unavailableBody)}</p>
      <p class="nd__btns">${live ? `<a class="btn btn--primary" href="dashboard.html">${esc(N.retry || "Try again")}</a>` : ""}
      <a class="btn btn--ghost" href="${url("index.html")}">${esc(T.publicSite)}</a></p></div>`;
  }

  async function dashboard() {
    render();
    if (!live) return offline();
    try { st.me = await API.get("/api/me"); }
    catch (e) { if (!fail(e)) offline(); return; }
    if (!st.me || !st.me.authenticated) return location.replace("index.html");
    paintShell();
    paintDiscord();
    await loadDossier(); // characters feed the next-op card
    await Promise.all([loadOps(), loadNotices(), loadOrders(), loadRecord()]);
    $("main").setAttribute("aria-busy", "false");
    render($("main"));
  }

  document.addEventListener("click", async e => {
    const t = e.target.closest("button");
    if (!t || !document.body.classList.contains("net-dash")) return;
    const d = t.dataset;
    if (d.retry !== undefined) return dashboard();
    if (d.signup) { t.disabled = true; return signup(d.signup, d.week); }
    if (d.withdraw) {
      t.disabled = true;
      return act(API.del(`/api/ops/${d.withdraw}/signup?week=${encodeURIComponent(d.week)}`),
        fmt(T.withdrew, { op: opById(d.withdraw, d.week).title }), loadOps);
    }
    if (d.change) return changeCharacter(d.change, d.week);
    if (d.claim) { t.disabled = true; return act(API.post(`/api/orders/${d.claim}/claim`), T.claimed, loadOrders); }
    if (d.order) { t.disabled = true; return act(API.put(`/api/orders/${d.order}`, { status: d.status }), T.saved, loadOrders); }
    if (t.id === "nd-signout" || t.id === "nd-signout-all") {
      t.disabled = true;
      try { await API.post(t.id === "nd-signout" ? "/api/auth/logout" : "/api/auth/logout-all"); }
      catch (x) {
        // a failed sign-out must not look like a successful one
        if (x.status !== 401) { t.disabled = false; return say(fmt(T.failed, { msg: errMsg(x) })); }
      }
      location.replace("index.html");
    }
  });

  if (document.body.classList.contains("net-signin")) signin();
  else if (document.body.classList.contains("net-dash")) dashboard();
})();
