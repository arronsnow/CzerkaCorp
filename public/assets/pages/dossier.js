/* ------------------------------------------------------------------
   dossier.html       — read a member's dossier (GET /api/dossiers/:id).
   dossier-edit.html  — edit your own (GET/PUT /api/me/dossier, characters
                        CRUD, PUT /api/me/privacy, sessions, logout-all).

   The API returns privacy-withheld values as { hidden: true } (and lists
   them in hiddenFields); both render "Hidden by member". 401 on the edit
   page sends you to network sign-in. No API → an honest offline state.
   ------------------------------------------------------------------ */
(function () {
  "use strict";
  const { C, esc, fmt, url, render, toast } = window.Czerka;
  const API = window.CzerkaAPI;
  const N = C.network || {}, D = C.dossier || {}, E = D.edit || {};
  // shortcut: page-only strings live here until content.js grows them; content.js dossier.edit wins where it has a key.
  const T = Object.assign({
    hiddenBy: "Hidden by member", none: "Not set", nothing: "Nothing logged yet",
    personnel: "Personnel", fileTitle: "Personnel file", history: "Service history", loggedBy: "Logged by leads",
    dossierNo: "Dossier {no}", clearance: "Clearance", clearOwner: "Owner", clearMember: "Member", clearPublic: "Public",
    primaryChar: "Primary character", alt: "Alt", professions: "Professions", character: "Character",
    species: "Species", server: "Server", faction: "Faction", home: "Home", recognition: "Recognition",
    opsAttended: "{n} ops attended", verified1: "Contract", verified2: "Verified",
    charsHidden: "Characters hidden by member", charsHiddenBody: "This member keeps their characters and professions private from you.",
    noChars: "No characters on file yet.", requestCraft: "Request a craft", editMine: "Edit my dossier",
    notFoundTitle: "Dossier not found", backToDir: "Back to the directory",
    offTitle: "Dossiers need the Czerka Network, currently unavailable",
    offBody: "Personnel dossiers load from the Czerka Network, which can't be reached right now. The public site still works.",
    errTitle: "The dossier couldn't be loaded", errBody: "The Czerka Network answered with an error. Nothing was changed.",
    loading: "Loading dossier…", publicSite: "Back to the public site", loaded: "Dossier loaded",
    primaryLabel: "(primary)", primary: D.primary || "Primary", divisions: "Divisions", employeeNo: D.employeeNo || "Employee no.", opsLabel: "Ops attended",
    // editor
    settings: "Settings", navChars: "Characters", navDossier: "Dossier", navPrivacy: "Privacy",
    navSessions: "Active sessions", hiddenN: "{n} hidden", charsEyebrow: "Characters / Edit", newChar: "New character",
    charsLede: "Add every character you play, in any game Czerka runs. Your primary is the one shown on your card.",
    name: "Character name", gameServer: "Game and server", factionStatus: "Faction status",
    factionHint: "Faction is your character's business. Nobody here will ask you to change it.",
    charBio: "Character biography", primaryCheck: "Primary character", primaryIsSet: "This is your primary. Make another character primary to change it.",
    other: "Other", otherLabel: "Other profession", add: "Add", tier: "{name} tier", noTier: "No tier",
    profsHint: "Up to 8. Pick a tier for each one you've trained.",
    deleteChar: "Delete character", confirmDelete: "Delete {name}? Sign-ups using this character are kept without it.",
    saveChar: "Save character", saveDossier: "Save dossier", discard: "Discard",
    unsaved: "Unsaved changes", attention: "{n} field needs attention", attentionN: "{n} fields need attention",
    fixFirst: "Fix the highlighted fields first.", savedChar: "Character saved", savedDossier: "Dossier saved",
    deleted: "Character deleted", confirmLeave: "Discard unsaved changes?",
    required: "Required.", tooLongPlain: "That's too long.", tooLong: "Keep it under {n} characters.", invalid: "That value isn't accepted.", notAllowed: "Set by the board.",
    nameTaken: "Another member already lists this name on {server}. If it's yours, ask the Director of Personnel to merge.",
    maxProfs: "Up to {n} professions.",
    dossierEyebrow: "Dossier / Edit", dossierLede: "What the rest of Czerka sees about you, rather than your characters.",
    displayName: "Display name", primaryDivision: "Primary division", otherDivisions: "Also in", activities: "Preferred activities",
    activitiesHint: "Comma separated, up to 10. Example: Base busts, Escort contracts",
    timezone: D.timezone || "Time zone", bio: D.biography || "Biography", listed: "List me in the personnel directory",
    listedHint: "Unlisted dossiers are still visible to members who have the link.",
    board: "Set by the board", rank: D.rank || "Rank", title: D.title || "Title", mentor: D.mentor || "Mentor", joined: D.joined || "Joined",
    viewMine: "View my dossier",
    pvEyebrow: "Privacy", pvTitle: "Who sees what", pvPreview: "Preview · what the public sees",
    pvNote: "Directors can always see your Discord username and time zone so they can schedule mentors. Nothing is shown to search engines.",
    pvSaved: "{field}: {level}", pvFailed: "Privacy change not saved. Try again.", charsPrivate: "Characters private",
    sessionsEyebrow: "Account / Sessions", sessionsLede: "Every device signed in to the Czerka Network with your Discord account.",
    lastSeen: "Last seen {when}", signedIn: "Signed in {when}", expires: "expires {when}", revoke: E.revoke || "Sign out", thisDevice: E.thisDevice || "This device",
    revokedOne: "Device signed out", noSessions: "No other sessions.",
    confirmAll: "Sign out of the Czerka Network on every device, including this one?", signOutAll: N.signOutAll || "Sign out everywhere",
    saveFailed: "Couldn't save. {msg}", offlineSave: "The Czerka Network can't be reached. Your edits are still on this page; try again."
  }, E);
  const $ = id => document.getElementById(id);
  const isHidden = v => !!v && typeof v === "object" && !Array.isArray(v) && v.hidden === true;
  const lbl = (dict, k) => (dict || {})[k] || k || "";
  const DIVS = C.divisions?.items || [];
  const divOf = id => DIVS.find(d => d.id === id);
  const divName = id => divOf(id)?.name || id || "";
  const initials = s => String(s || "").split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase();
  const dateFmt = (s, opts = { day: "numeric", month: "short", year: "numeric" }) => {
    const d = s ? new Date(s.length === 10 ? s + "T12:00:00Z" : s) : null;
    return d && !isNaN(d) ? new Intl.DateTimeFormat("en-GB", opts).format(d) : "";
  };
  const serverLabel = c => lbl(D.servers, c.server) || c.server;
  const gameLabel = c => c.game === "swg" ? serverLabel(c) : `${lbl(D.games, c.game)} · ${c.server}`;
  const tierLabel = t => lbl(D.tiers, t);
  const signInUrl = () => url("network/index.html") + "?next=" + encodeURIComponent(location.pathname + location.search);
  const toSignIn = () => location.replace(signInUrl());
  const ICON_ALERT = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2l9 16H1z" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 8v4M10 14.5v.5" stroke="currentColor" stroke-width="1.8"/></svg>';

  /* offline / error state with a retry (retry only when the Network is enabled) */
  function paintFailure(el, err, retry) {
    const off = !N.enabled || !API || !err || err.code === "offline";
    el.setAttribute("aria-busy", "false");
    el.innerHTML = `<div class="panel panel--offline dos__offline" role="status">
      <h2 class="h3">${esc(off ? T.offTitle : T.errTitle)}</h2>
      <p>${esc(off ? T.offBody : T.errBody)}</p>
      <p class="dos__btns">
        ${N.enabled ? `<button type="button" class="btn btn--primary" data-retry>${esc(N.retry || "Try again")}</button>` : ""}
        <a class="btn btn--ghost" href="${url("index.html")}">${esc(T.publicSite)}</a>
      </p></div>`;
    el.querySelector("[data-retry]")?.addEventListener("click", retry);
  }

  /* ================================================================
     VIEW — dossier.html?id=
     ================================================================ */
  function view() {
    const root = $("dossier"), status = $("dos-status");
    const id = new URLSearchParams(location.search).get("id") || "";
    let d = null, sel = 0, viewerRole = null;
    const MEMBER_UP = ["member", "lead", "director"];

    const crumbs = (m) => {
      const div = m && divOf(m.primaryDivision);
      $("crumbs").innerHTML = `<li><a href="${url("personnel.html")}">${esc(T.personnel)}</a></li>
        ${div ? `<li><a href="${url("personnel.html?division=" + encodeURIComponent(div.id))}">${esc(div.name)}</a></li>` : ""}
        ${m ? `<li><span aria-current="page">${esc(m.displayName)}</span></li>` : ""}`;
    };

    function notFound() {
      crumbs(null);
      root.setAttribute("aria-busy", "false");
      root.innerHTML = `<div class="empty dos__notfound"><h2>${esc(T.notFoundTitle)}</h2>
        <p>${esc(D.notFound || "")}</p><a class="btn btn--primary" href="${url("personnel.html")}">${esc(T.backToDir)}</a></div>`;
      status.textContent = T.notFoundTitle;
    }

    async function load() {
      crumbs(null);
      if (!/^\d{1,15}$/.test(id)) return notFound();
      if (!N.enabled || !API) return paintFailure(root, null, load);
      root.setAttribute("aria-busy", "true");
      status.textContent = T.loading;
      try {
        const [dos, me] = await Promise.all([API.get("/api/dossiers/" + id), API.get("/api/me").catch(() => null)]);
        d = dos;
        viewerRole = me ? (me.authenticated ? me.role : "anonymous") : null;
        paint();
      } catch (e) {
        if (e.status === 404) return notFound();
        if (e.code === "UNAUTHENTICATED") return toSignIn();
        paintFailure(root, e, load);
      }
    }

    const hidden = (key, v) => isHidden(v) || (d.hiddenFields || []).includes(key);
    const hiddenDD = () => `<span class="status__muted">${esc(T.hiddenBy)}</span>`;

    function paint() {
      const m = d.member;
      const chars = hidden("characters", d.characters) ? null : (d.characters || []);
      const primary = chars ? (chars.find(c => c.isPrimary) || chars[0]) : null;
      document.title = `${m.displayName} — ${D.eyebrow || "Personnel dossier"} — Czerka Corporation`;
      crumbs(m);
      $("actions").innerHTML = `
        ${d.isOwner ? `<a class="btn btn--primary btn--sm" href="${url("dossier-edit.html")}">${esc(T.editMine)}</a>` : ""}
        <a class="btn btn--ghost btn--sm" href="${esc(C.links?.forum || "#")}" target="_blank" rel="noopener">${esc(T.requestCraft)} ↗</a>`;
      const div = divOf(m.primaryDivision);
      const faction = primary ? lbl(D.factions, primary.faction) : "";
      const clearance = d.isOwner ? T.clearOwner : viewerRole == null ? null : MEMBER_UP.includes(viewerRole) ? T.clearMember : T.clearPublic;
      root.setAttribute("aria-busy", "false");
      root.innerHTML = `
        <section class="dos__plate" aria-labelledby="plate-name">
          <div class="dos__plate-hd meta"><span>${esc(fmt(T.dossierNo, { no: m.employeeNo || "" }))}</span>
            ${clearance ? `<span>${esc(T.clearance)} · ${esc(clearance)}</span>` : ""}</div>
          <img class="dos__sil" src="${url("assets/art/operative-silhouette.svg")}" alt="" width="560" height="900">
          ${m.rank ? `<p class="dos__stamp" aria-label="${esc(T.verified1 + " " + T.verified2)}"><span>${esc(T.verified1)}</span><span>${esc(T.verified2)}</span></p>` : ""}
          <div class="dos__plate-bd">
            <p class="eyebrow">${esc(primary ? T.primaryChar : D.eyebrow || "")}</p>
            <h1 class="dos__name" id="plate-name">${esc(primary ? primary.name : m.displayName)}</h1>
            ${primary && primary.name !== m.displayName ? `<p class="dos__member">${esc(m.displayName)}</p>` : ""}
            <p class="dos__tags">
              ${m.rank ? `<span class="tag tag--solid">${esc(lbl(D.ranks, m.rank))}</span>` : ""}
              ${div ? `<span class="tag tag--gold">${esc(div.code.replace(" · ", " "))}</span>` : ""}
              ${faction ? `<span class="tag">${esc(faction)}</span>` : ""}
            </p>
          </div>
        </section>
        <section class="dos__chars" aria-label="${esc(T.navChars)}">${chars ? charsHTML(chars) : `
          <div class="dos__hidden"><h2 class="h3">${esc(T.charsHidden)}</h2><p>${esc(T.charsHiddenBody)}</p></div>`}
        </section>
        <aside class="dos__file" aria-label="${esc(T.fileTitle)}">${fileHTML(m)}</aside>`;
      status.textContent = `${T.loaded}: ${m.displayName}`;
      if (chars && chars.length) wireTabs(chars);
      render(root);
    }

    function charsHTML(chars) {
      if (!chars.length) return `<p class="dos__none">${esc(T.noChars)}</p>`;
      return `<div class="tabs dos__tabs" role="tablist" aria-label="${esc(T.navChars)}">
        ${chars.map((c, i) => `<button type="button" class="dos__tab" role="tab" id="tab-${i}" aria-controls="panel"
            aria-selected="${i === sel}" tabindex="${i === sel ? 0 : -1}">
          <span class="dos__tab-name">${esc(c.name)}</span>
          <span class="dos__tab-sub">${esc(c.isPrimary ? T.primary : T.alt)} · ${esc(gameLabel(c))}</span>
        </button>`).join("")}</div>
        <div class="dos__panel" role="tabpanel" id="panel" aria-labelledby="tab-${sel}" tabindex="0">${panelHTML(chars[sel])}</div>`;
    }

    function panelHTML(c) {
      const m = d.member;
      const sr = hidden("serviceRecord", d.serviceRecord) ? null : (d.serviceRecord || []);
      const recog = sr ? [...new Set(sr.filter(r => ["commendation", "mentor", "milestone"].includes(r.kind)).map(r => r.title))] : [];
      const stats = isHidden(d.stats) ? null : d.stats;
      const bioHidden = !c.biography && hidden("biography", m.biography);
      const bio = c.biography || (c.isPrimary && !isHidden(m.biography) ? m.biography : "");
      const row = (k, v) => `<div class="status__row"><dt>${esc(k)}</dt><dd>${v ? esc(v) : `<span class="status__muted">${esc(T.none)}</span>`}</dd></div>`;
      return `<div class="dos__cols">
        <section aria-labelledby="h-prof"><h2 class="label dos__h" id="h-prof">${esc(T.professions)}</h2>
          ${(c.professions || []).length ? `<ul class="rows dos__profs">${c.professions.map(p => `<li>
            <span><strong>${esc(p.name)}</strong>${p.note ? `<small>${esc(p.note)}</small>` : ""}</span>
            ${p.tier ? `<span class="tag ${["master", "elite"].includes(p.tier) ? "tag--gold" : "tag--muted"}">${esc(tierLabel(p.tier))}</span>` : ""}
          </li>`).join("")}</ul>` : `<p class="muted">${esc(T.none)}</p>`}
        </section>
        <section aria-labelledby="h-char"><h2 class="label dos__h" id="h-char">${esc(T.character)}</h2>
          <dl class="status dos__dl">
            ${row(T.species, c.species)}
            ${row(T.server, gameLabel(c))}
            ${row(T.faction, lbl(D.factions, c.faction) + (c.factionStatus ? ` (${lbl(D.factionStatus, c.factionStatus).toLowerCase()})` : ""))}
            ${row(T.home, c.home)}
          </dl>
        </section>
        <section aria-labelledby="h-act"><h2 class="label dos__h" id="h-act">${esc(T.activities)}</h2>
          ${(m.activities || []).length ? `<ul class="dos__chips">${m.activities.map(a => `<li>${esc(a)}</li>`).join("")}</ul>` : `<p class="muted">${esc(T.none)}</p>`}
        </section>
        <section aria-labelledby="h-rec"><h2 class="label dos__h" id="h-rec">${esc(T.recognition)}</h2>
          ${!sr ? `<p class="status__muted">${esc(T.hiddenBy)}</p>`
            : recog.length || stats?.opsAttended ? `<ul class="dos__chips dos__chips--rec">
              ${stats?.opsAttended ? `<li>${esc(fmt(T.opsAttended, { n: stats.opsAttended }))}</li>` : ""}
              ${recog.map(r => `<li>${esc(r)}</li>`).join("")}</ul>`
            : `<p class="muted">${esc(T.nothing)}</p>`}
        </section>
      </div>
      ${bio ? `<blockquote class="dos__bio"><p>${esc(bio)}</p></blockquote>`
        : bioHidden ? `<p class="dos__bio status__muted">${esc(T.bio)}: ${esc(T.hiddenBy)}</p>` : ""}`;
    }

    function fileHTML(m) {
      const row = (k, v, raw) => `<div class="status__row"><dt>${esc(k)}</dt><dd>${raw ? v : (v ? esc(v) : `<span class="status__muted">${esc(T.none)}</span>`)}</dd></div>`;
      const divs = [m.primaryDivision && `${divName(m.primaryDivision)} ${T.primaryLabel}`, ...(m.divisions || []).filter(x => x !== m.primaryDivision).map(divName)].filter(Boolean).join(" · ");
      const sr = hidden("serviceRecord", d.serviceRecord) ? null : (d.serviceRecord || []);
      const stats = isHidden(d.stats) ? null : d.stats;
      return `<section class="dos__box" aria-labelledby="h-file">
          <div class="panel__hd"><h2 class="dos__boxh" id="h-file">${esc(T.fileTitle)}</h2><span class="meta dos__aure" aria-hidden="true">${esc(T.fileTitle)}</span></div>
          <dl class="status dos__dl">
            ${row(T.employeeNo, m.employeeNo)}
            ${row(D.discord || "Discord", hidden("discord", m.discordUsername) ? hiddenDD() : esc(m.discordUsername || T.none), true)}
            ${row(T.rank, [lbl(D.ranks, m.rank), m.title].filter(Boolean).join(" · "))}
            ${row(T.divisions, divs)}
            ${row(T.timezone, hidden("timezone", m.timezone) ? hiddenDD() : esc(m.timezone || T.none), true)}
            ${row(T.joined, dateFmt(m.joinedAt))}
            ${row(T.mentor, m.mentor ? (m.mentor.title || m.mentor.displayName) : "")}
            ${stats ? row(T.opsLabel, String(stats.opsAttended ?? 0)) : ""}
          </dl>
        </section>
        <section class="dos__box" aria-labelledby="h-hist">
          <div class="panel__hd"><h2 class="dos__boxh" id="h-hist">${esc(T.history)}</h2><span class="meta">${esc(T.loggedBy)}</span></div>
          ${!sr ? `<p class="dos__boxp status__muted">${esc(T.hiddenBy)}</p>`
            : !sr.length ? `<p class="dos__boxp muted">${esc(T.nothing)}</p>`
            : `<ol class="dos__timeline">${sr.map(r => `<li>
              <strong>${esc(r.title)}</strong>
              <span class="meta"><time datetime="${esc(r.occurredOn)}">${esc(dateFmt(r.occurredOn, { month: "short", year: "numeric" }))}</time>${r.detail ? ` · ${esc(r.detail)}` : r.loggedBy ? ` · ${esc(r.loggedBy)}` : ""}</span>
            </li>`).join("")}</ol>`}
        </section>`;
    }

    /* tabs: arrows/Home/End move focus and select (automatic activation) */
    function wireTabs(chars) {
      const list = root.querySelector('[role="tablist"]');
      const select = (i, focus) => {
        sel = i;
        list.querySelectorAll('[role="tab"]').forEach((t, j) => { t.setAttribute("aria-selected", String(j === i)); t.tabIndex = j === i ? 0 : -1; });
        const panel = $("panel");
        panel.setAttribute("aria-labelledby", "tab-" + i);
        panel.innerHTML = panelHTML(chars[i]);
        render(panel);
        if (focus) $("tab-" + i).focus();
      };
      list.addEventListener("click", e => { const t = e.target.closest('[role="tab"]'); if (t) select(+t.id.slice(4)); });
      list.addEventListener("keydown", e => {
        const n = chars.length, k = { ArrowRight: sel + 1, ArrowLeft: sel - 1, Home: 0, End: n - 1 }[e.key];
        if (k === undefined) return;
        e.preventDefault();
        select((k + n) % n, true);
      });
    }

    load();
  }

  /* ================================================================
     EDIT — dossier-edit.html
     ================================================================ */
  // SWG professions offered as chips; anything else goes through "Other".
  const PROFESSIONS = ["Architect", "Armorsmith", "Artisan", "Bio-Engineer", "Bounty Hunter", "Brawler", "Carbineer", "Chef", "Combat Medic",
    "Commando", "Creature Handler", "Dancer", "Doctor", "Droid Engineer", "Entertainer", "Fencer", "Image Designer", "Marksman", "Medic",
    "Merchant", "Musician", "Pikeman", "Pistoleer", "Politician", "Ranger", "Rifleman", "Scout", "Shipwright", "Smuggler", "Squad Leader",
    "Swordsman", "Tailor", "Teras Kasi Artist", "Weaponsmith"];
  const PRIVACY = [
    { k: "characters", t: "Characters & professions", s: "Shown on your card" },
    { k: "biography", t: "Biography" },
    { k: "discord", t: "Discord username", s: "So members can message you" },
    { k: "timezone", t: "Time zone" },
    { k: "serviceRecord", t: "Service record", s: "Includes ops attended" },
    { k: "opSignups", t: "Operation sign-ups", s: "Your name on attendee lists" }
  ];
  const LEVELS = ["public", "members", "hidden"];
  const REASON = { required: T.required, too_long: T.tooLongPlain, invalid: T.invalid, not_allowed: T.notAllowed };

  function editor() {
    const main = $("ded-section"), bar = $("bar"), aside = $("privacy");
    let data = null;          // GET /api/me/dossier body
    let section = "characters", selId = null;
    let form = null;          // { kind, read(), validate(b), base, serverErr, save(b) }
    let profs = [], divs = [], saving = false;

    $("ded-eyebrow").textContent = E.eyebrow || "Your dossier";
    $("ded-title").textContent = T.settings;
    $("discard").textContent = T.discard;

    const dirty = () => !!form && JSON.stringify(form.read()) !== form.base;
    const guard = () => !dirty() || confirm(T.confirmLeave);
    addEventListener("beforeunload", e => { if (dirty()) { e.preventDefault(); e.returnValue = ""; } });

    async function load() {
      if (!N.enabled || !API) return failed(null);
      main.setAttribute("aria-busy", "true");
      try {
        data = await API.get("/api/me/dossier");
      } catch (e) {
        if (e.code === "UNAUTHENTICATED") return toSignIn();
        return failed(e);
      }
      main.setAttribute("aria-busy", "false");
      const chars = data.characters || [];
      if (selId !== "new" && !chars.some(c => c.id === selId)) selId = chars[0]?.id ?? "new";
      paintNav(); paintPrivacy(); paintSection();
    }
    function failed(e) {
      paintFailure(main, e, load);
      aside.innerHTML = "";
      paintNav();
    }

    /* ---------- section nav ---------- */
    function paintNav() {
      const hiddenN = data ? Object.values(data.privacy || {}).filter(v => v === "hidden").length : 0;
      const item = (id, label, count) => `<li><a href="#${id}" class="ded__navlink"${section === id ? ' aria-current="true"' : ""}>
        <span>${esc(label)}</span>${count ? `<span class="meta">${esc(count)}</span>` : ""}</a></li>`;
      $("ded-nav").innerHTML = `
        ${item("characters", T.navChars, data ? String((data.characters || []).length) : "")}
        ${item("dossier", T.navDossier, "")}
        ${item("privacy", T.navPrivacy, hiddenN ? fmt(T.hiddenN, { n: hiddenN }) : "")}
        <li class="ded__navsep" aria-hidden="true"></li>
        ${item("sessions", T.navSessions, "")}
        <li><button type="button" class="ded__navlink ded__danger" id="logout-all">${esc(T.signOutAll)}</button></li>
        ${data ? `<li><a class="ded__navlink ded__navview" href="${url("dossier.html?id=" + data.member.id)}">${esc(T.viewMine)} →</a></li>` : ""}`;
    }
    function go(hash) {
      const id = hash.replace("#", "");
      if (id === "privacy") { aside.focus(); aside.scrollIntoView({ block: "start" }); return; }
      if (!["characters", "dossier", "sessions"].includes(id) || id === section) return;
      if (!guard()) return;
      section = id; paintNav(); paintSection();
      $("sec-title")?.focus();
    }
    $("ded-nav").addEventListener("click", e => {
      const a = e.target.closest("a[href^='#']");
      if (a) { e.preventDefault(); history.replaceState(null, "", a.getAttribute("href")); go(a.getAttribute("href")); }
      if (e.target.closest("#logout-all")) logoutAll();
    });

    function paintSection() {
      form = null;
      if (!data) return;
      if (section === "dossier") paintDossierForm();
      else if (section === "sessions") paintSessions();
      else paintCharForm();
      refresh();
      render(main);
    }

    /* ---------- field helpers ---------- */
    const field = (name, label, control, hint, extra = "") => `<div class="field ${extra}" data-f="${name}">
      <label for="f-${name}">${esc(label)}</label>${control}
      ${hint ? `<p class="hint" id="h-${name}">${esc(hint)}</p>` : ""}
      <p class="field__err" id="e-${name}" hidden></p></div>`;
    const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(label)}</option>`;
    const counter = (name, max, v) => `<p class="ded__count meta" id="c-${name}"><span>${(v || "").length}</span> / ${max}</p>`;
    const len = (e, k, v, max) => { if ((v || "").length > max) e[k] = fmt(T.tooLong, { n: max }); };

    function paintErrors(errs, show) {
      main.querySelectorAll("[data-f]").forEach(f => {
        const k = f.dataset.f, msg = show ? errs[k] : "";
        const err = $("e-" + k), ctl = $("f-" + k);
        f.classList.toggle("field--error", !!msg);
        err.hidden = !msg; err.textContent = msg || "";
        if (ctl && ctl.type !== "checkbox") {
          ctl.setAttribute("aria-invalid", String(!!msg));
          ctl.setAttribute("aria-describedby", [$("h-" + k) && "h-" + k, $("c-" + k) && "c-" + k, msg && "e-" + k].filter(Boolean).join(" "));
        }
      });
      const gen = $("form-alert");
      if (gen) { gen.hidden = !(show && errs._); gen.querySelector("p").textContent = errs._ || ""; }
    }

    function refresh() {
      if (!form) { bar.hidden = true; return; }
      const b = form.read(), isDirty = JSON.stringify(b) !== form.base;
      const errs = { ...form.validate(b), ...form.serverErr };
      const n = Object.keys(errs).length;
      paintErrors(errs, isDirty || Object.keys(form.serverErr).length > 0);
      main.querySelectorAll("[data-count]").forEach(t => { const c = $("c-" + t.name); if (c) c.firstElementChild.textContent = t.value.length; });
      bar.hidden = !isDirty;
      $("bar-msg").innerHTML = `<span class="dot dot--gold" aria-hidden="true"></span>${esc(T.unsaved)}${n ? ` · <strong>${esc(fmt(n === 1 ? T.attention : T.attentionN, { n }))}</strong>` : ""}`;
      $("save").textContent = form.kind === "dossier" ? T.saveDossier : T.saveChar;
      $("save").disabled = n > 0 || !isDirty || saving;
    }

    main.addEventListener("input", e => {
      const f = e.target.closest("[data-f]");
      if (form && f) delete form.serverErr[f.dataset.f];
      refresh();
    });
    main.addEventListener("change", () => refresh());
    $("discard").addEventListener("click", () => { paintSection(); $("sec-title")?.focus(); });
    $("save").addEventListener("click", save);

    async function save() {
      if (!form || saving) return;
      const b = form.read();
      const errs = { ...form.validate(b), ...form.serverErr };
      if (Object.keys(errs).length) { toast(T.fixFirst); return; }
      saving = true; refresh();
      try {
        await form.save(b);
        toast(form.kind === "dossier" ? T.savedDossier : T.savedChar);
        form = null;
        await load();
      } catch (e) {
        if (e.code === "UNAUTHENTICATED") return toSignIn();
        const s = {};
        if (e.code === "NAME_TAKEN") s.name = fmt(T.nameTaken, { server: gameLabel(b) });
        else if (e.code === "duplicate_character") s.name = e.message;
        else if (e.code === "VALIDATION_ERROR" && e.details && Object.keys(e.details).length) {
          for (const [k, r] of Object.entries(e.details)) {
            const key = main.querySelector(`[data-f="${k}"]`) ? k : "_";
            s[key] = REASON[r] || e.message || T.invalid;
          }
        } else s._ = e.code === "offline" ? T.offlineSave : fmt(T.saveFailed, { msg: e.message || "" });
        if (form) form.serverErr = s;
        saving = false; refresh();
        const first = main.querySelector(".field--error input, .field--error select, .field--error textarea");
        (first || $("form-alert"))?.focus();
        return;
      } finally { saving = false; }
      refresh();
    }

    const alertBox = () => `<div class="alert alert--danger" id="form-alert" tabindex="-1" role="alert" hidden>${ICON_ALERT}<p></p></div>`;

    /* ---------- characters ---------- */
    function paintCharForm() {
      const chars = data.characters || [];
      const c = chars.find(x => x.id === selId) || null;
      const v = c || { game: "swg", server: "restoration", name: "", species: "", faction: "neutral", factionStatus: null, home: "", biography: "", professions: [], isPrimary: !chars.length };
      profs = (v.professions || []).map(p => ({ name: p.name, tier: p.tier ?? null, note: p.note ?? null }));
      const combos = [{ game: "swg", server: "restoration" }, ...chars.filter(x => !(x.game === "swg" && x.server === "restoration"))];
      const gsOpts = [...new Map(combos.map(x => [`${x.game}|${x.server}`, x])).values()];
      main.innerHTML = `
        <ul class="ded__picker" aria-label="${esc(T.navChars)}">
          ${chars.map(x => `<li><button type="button" class="chip" data-char="${x.id}" aria-pressed="${x.id === selId}">
            ${esc(x.name)}${x.isPrimary ? ` <span class="meta">· ${esc(T.primary)}</span>` : ""}</button></li>`).join("")}
          <li><button type="button" class="chip" data-char="new" aria-pressed="${selId === "new"}">+ ${esc(E.addCharacter || "Add character")}</button></li>
        </ul>
        <p class="meta ded__crumb">${esc(T.charsEyebrow)}</p>
        <h2 class="ded__h" id="sec-title" tabindex="-1">${esc(c ? c.name : T.newChar)}</h2>
        <p class="ded__lede">${esc(T.charsLede)}</p>
        <form class="ded__form" id="char-form" novalidate>
          ${alertBox()}
          <div class="row2">
            ${field("name", T.name, `<input class="input" id="f-name" name="name" maxlength="60" autocomplete="off" required value="${esc(v.name)}">`)}
            ${field("game", T.gameServer, `<select class="select" id="f-game" name="gs">${gsOpts.map(x => opt(`${x.game}|${x.server}`, x.game === "swg" ? `${lbl(D.games, "swg")} · ${serverLabel(x).replace(/^SWG\s*/, "")}` : gameLabel(x), `${v.game}|${v.server}`)).join("")}</select>`)}
          </div>
          <div class="row2">
            ${field("species", T.species, `<input class="input" id="f-species" name="species" maxlength="60" autocomplete="off" value="${esc(v.species || "")}">`)}
            ${field("faction", T.faction, `<select class="select" id="f-faction" name="faction">${Object.entries(D.factions || { neutral: "Neutral" }).map(([k, l]) => opt(k, l, v.faction)).join("")}</select>`, T.factionHint)}
          </div>
          <div class="row2">
            ${field("factionStatus", T.factionStatus, `<select class="select" id="f-factionStatus" name="factionStatus">${opt("", T.none, v.factionStatus || "")}${Object.entries(D.factionStatus || {}).map(([k, l]) => opt(k, l, v.factionStatus)).join("")}</select>`)}
            ${field("home", T.home, `<input class="input" id="f-home" name="home" maxlength="80" autocomplete="off" value="${esc(v.home || "")}">`)}
          </div>
          <fieldset class="field" data-f="professions" aria-describedby="h-professions">
            <legend>${esc(T.professions)}</legend>
            <div class="chips" id="prof-chips"></div>
            <div class="ded__other" id="other-row" hidden>
              <label class="vh" for="f-other">${esc(T.otherLabel)}</label>
              <input class="input" id="f-other" maxlength="40" autocomplete="off" placeholder="${esc(T.otherLabel)}">
              <button type="button" class="btn btn--ghost btn--sm" id="other-add">${esc(T.add)}</button>
            </div>
            <ul class="ded__tiers" id="prof-tiers"></ul>
            <p class="hint" id="h-professions">${esc(T.profsHint)}</p>
            <p class="field__err" id="e-professions" hidden></p>
          </fieldset>
          ${field("biography", T.charBio, `<textarea class="textarea" id="f-biography" name="biography" rows="4" data-count>${esc(v.biography || "")}</textarea>${counter("biography", 600, v.biography)}`)}
          <label class="check ded__primary">
            <input type="checkbox" name="isPrimary"${v.isPrimary ? " checked" : ""}${c && c.isPrimary ? " disabled" : ""}>
            <span class="label">${esc(T.primaryCheck)}</span>
            ${c && c.isPrimary ? `<small>${esc(T.primaryIsSet)}</small>` : ""}
          </label>
          ${c ? `<p class="ded__del"><button type="button" class="btn btn--danger btn--sm" id="del-char">${esc(T.deleteChar)}</button></p>` : ""}
        </form>`;
      paintProfs();
      const fm = $("char-form"), el = k => fm.elements.namedItem(k);
      form = {
        kind: "char", serverErr: {},
        read() {
          const [game, server] = el("gs").value.split("|");
          const s = k => el(k).value.trim() || null;
          const b = { game, server, name: el("name").value.trim(), species: s("species"), faction: el("faction").value,
            factionStatus: s("factionStatus"), home: s("home"), biography: s("biography"), professions: profs.map(p => ({ ...p })) };
          // isPrimary:false on the current primary is a 422, so only send a promotion
          if (el("isPrimary").checked && !(c && c.isPrimary)) b.isPrimary = true;
          return b;
        },
        validate(b) {
          const e = {};
          if (!b.name) e.name = T.required; else len(e, "name", b.name, 40);
          len(e, "species", b.species, 30); len(e, "home", b.home, 60); len(e, "biography", b.biography, 600);
          if (!b.faction) e.faction = T.required;
          if (b.professions.length > 8) e.professions = fmt(T.maxProfs, { n: 8 });
          return e;
        },
        save: b => c ? API.put("/api/me/characters/" + c.id, b) : API.post("/api/me/characters", b).then(r => { selId = r.id; return r; })
      };
      form.base = JSON.stringify(form.read());
    }

    function paintProfs() {
      const names = [...new Set([...PROFESSIONS, ...profs.map(p => p.name)])];
      $("prof-chips").innerHTML = names.map(n => {
        const p = profs.find(x => x.name === n);
        return `<button type="button" class="chip ded__prof" data-prof="${esc(n)}" aria-pressed="${!!p}">
          ${p ? '<span aria-hidden="true">✓ </span>' : ""}${esc(n)}${p && p.tier ? ` · ${esc(tierLabel(p.tier))}` : ""}</button>`;
      }).join("") + `<button type="button" class="chip" id="other-toggle" aria-expanded="${!$("other-row").hidden}" aria-controls="other-row">+ ${esc(T.other)}</button>`;
      $("prof-tiers").innerHTML = profs.map((p, i) => `<li><span>${esc(p.name)}</span>
        <label class="vh" for="tier-${i}">${esc(fmt(T.tier, { name: p.name }))}</label>
        <select class="select ded__tier" id="tier-${i}" data-tier="${i}">${opt("", T.noTier, p.tier || "")}${Object.entries(D.tiers || {}).map(([k, l]) => opt(k, l, p.tier)).join("")}</select></li>`).join("");
    }

    main.addEventListener("click", async e => {
      const pick = e.target.closest("[data-char]");
      if (pick) {
        const id = pick.dataset.char === "new" ? "new" : +pick.dataset.char;
        if (id !== selId && guard()) { selId = id; paintSection(); $("sec-title").focus(); }
        return;
      }
      const chip = e.target.closest("[data-prof]");
      if (chip) {
        const n = chip.dataset.prof, i = profs.findIndex(p => p.name === n);
        if (i >= 0) profs.splice(i, 1); else profs.push({ name: n, tier: null, note: null });
        paintProfs(); refresh();
        main.querySelector(`[data-prof="${CSS.escape(n)}"]`)?.focus();
        return;
      }
      if (e.target.closest("#other-toggle")) {
        $("other-row").hidden = !$("other-row").hidden;
        paintProfs();
        if (!$("other-row").hidden) $("f-other").focus();
        return;
      }
      if (e.target.closest("#other-add")) return addOther();
      const dv = e.target.closest("[data-div]");
      if (dv) {
        const k = dv.dataset.div, i = divs.indexOf(k);
        if (i >= 0) divs.splice(i, 1); else divs.push(k);
        dv.setAttribute("aria-pressed", String(i < 0));
        refresh();
        return;
      }
      if (e.target.closest("#del-char")) return deleteChar();
      const rv = e.target.closest("[data-revoke]");
      if (rv) return revoke(rv);
    });
    main.addEventListener("change", e => {
      const t = e.target.closest("[data-tier]");
      if (t) { profs[+t.dataset.tier].tier = t.value || null; const keep = t.id; paintProfs(); $(keep)?.focus(); refresh(); }
      if (e.target.id === "f-primaryDivision") { divs = divs.filter(x => x !== e.target.value); paintDivChips(); }
    });
    main.addEventListener("keydown", e => {
      if (e.target.id === "f-other" && e.key === "Enter") { e.preventDefault(); addOther(); }
    });
    main.addEventListener("submit", e => { e.preventDefault(); save(); });

    function addOther() {
      const v = $("f-other").value.trim().slice(0, 40);
      if (v && !profs.some(p => p.name.toLowerCase() === v.toLowerCase())) profs.push({ name: v, tier: null, note: null });
      $("f-other").value = "";
      paintProfs(); refresh();
      $("f-other").focus();
    }

    async function deleteChar() {
      const c = (data.characters || []).find(x => x.id === selId);
      if (!c || !confirm(fmt(T.confirmDelete, { name: c.name }))) return;
      try {
        await API.del("/api/me/characters/" + c.id);
        toast(T.deleted);
        form = null; selId = null;
        await load();
        $("sec-title")?.focus();
      } catch (e) {
        if (e.code === "UNAUTHENTICATED") return toSignIn();
        toast(e.code === "offline" ? T.offlineSave : fmt(T.saveFailed, { msg: e.message || "" }));
      }
    }

    /* ---------- dossier (member-level fields) ---------- */
    function paintDivChips() {
      const prim = $("f-primaryDivision").value;
      $("div-chips").innerHTML = DIVS.filter(d => d.id !== prim).map(d =>
        `<button type="button" class="chip" data-div="${esc(d.id)}" aria-pressed="${divs.includes(d.id)}">${esc(d.name)}</button>`).join("");
    }
    function paintDossierForm() {
      const m = data.member;
      divs = (m.divisions || []).filter(x => x !== m.primaryDivision);
      let zones = [];
      try { zones = Intl.supportedValuesOf("timeZone"); } catch { /* old browser: current value only */ }
      if (m.timezone && !zones.includes(m.timezone)) zones = [m.timezone, ...zones];
      const ro = (k, v) => `<div class="status__row"><dt>${esc(k)}</dt><dd>${v ? esc(v) : `<span class="status__muted">${esc(T.none)}</span>`}</dd></div>`;
      main.innerHTML = `
        <p class="meta ded__crumb">${esc(T.dossierEyebrow)}</p>
        <h2 class="ded__h" id="sec-title" tabindex="-1">${esc(m.displayName)}</h2>
        <p class="ded__lede">${esc(T.dossierLede)}</p>
        <form class="ded__form" id="dos-form" novalidate>
          ${alertBox()}
          <div class="row2">
            ${field("displayName", T.displayName, `<input class="input" id="f-displayName" name="displayName" maxlength="60" autocomplete="nickname" value="${esc(m.displayName)}">`)}
            ${field("timezone", T.timezone, `<select class="select" id="f-timezone" name="timezone">${opt("", T.none, m.timezone || "")}${zones.map(z => opt(z, z.replace(/_/g, " "), m.timezone)).join("")}</select>`)}
          </div>
          <div class="row2">
            ${field("primaryDivision", T.primaryDivision, `<select class="select" id="f-primaryDivision" name="primaryDivision">${opt("", T.none, m.primaryDivision || "")}${DIVS.map(d => opt(d.id, d.name, m.primaryDivision)).join("")}</select>`)}
            <fieldset class="field" data-f="divisions"><legend>${esc(T.otherDivisions)}</legend><div class="chips" id="div-chips"></div><p class="field__err" id="e-divisions" hidden></p></fieldset>
          </div>
          ${field("activities", T.activities, `<input class="input" id="f-activities" name="activities" autocomplete="off" value="${esc((m.activities || []).join(", "))}">`, T.activitiesHint)}
          ${field("biography", T.bio, `<textarea class="textarea" id="f-biography" name="biography" rows="6" data-count>${esc(m.biography || "")}</textarea>${counter("biography", 2000, m.biography)}`)}
          <label class="check"><input type="checkbox" name="isListed"${m.isListed ? " checked" : ""}><span>${esc(T.listed)}</span><small>${esc(T.listedHint)}</small></label>
        </form>
        <section class="ded__ro" aria-labelledby="ro-h"><h3 class="label" id="ro-h">${esc(T.board)}</h3>
          <dl class="status">${ro(T.rank, lbl(D.ranks, m.rank))}${ro(T.title, m.title)}${ro(T.mentor, m.mentor && (m.mentor.title ? `${m.mentor.displayName} · ${m.mentor.title}` : m.mentor.displayName))}${ro(T.joined, dateFmt(m.joinedAt))}</dl>
        </section>`;
      paintDivChips();
      const fm = $("dos-form"), el = k => fm.elements.namedItem(k);
      form = {
        kind: "dossier", serverErr: {},
        read: () => ({
          displayName: el("displayName").value.trim(),
          timezone: el("timezone").value || null,
          primaryDivision: el("primaryDivision").value || null,
          divisions: DIVS.map(d => d.id).filter(id => divs.includes(id) && id !== el("primaryDivision").value),
          activities: el("activities").value.split(",").map(s => s.trim()).filter(Boolean),
          biography: el("biography").value.trim() || null,
          isListed: el("isListed").checked
        }),
        validate(b) {
          const e = {};
          if (!b.displayName) e.displayName = T.required; else len(e, "displayName", b.displayName, 40);
          len(e, "biography", b.biography, 2000);
          if (b.activities.length > 10) e.activities = fmt(T.tooLong, { n: 10 }).replace("characters", "activities");
          else if (b.activities.some(a => a.length > 30)) e.activities = fmt(T.tooLong, { n: 30 });
          if (b.divisions.length > 5) e.divisions = T.invalid;
          return e;
        },
        save: b => API.put("/api/me/dossier", b)
      };
      form.base = JSON.stringify(form.read());
    }

    /* ---------- sessions ---------- */
    function uaLabel(ua) {
      const s = String(ua || "");
      const b = /Edg\//.test(s) ? "Edge" : /OPR\//.test(s) ? "Opera" : /Firefox\//.test(s) ? "Firefox" : /Chrome\//.test(s) ? "Chrome" : /Safari\//.test(s) ? "Safari" : "Browser";
      const o = /Windows/.test(s) ? "Windows" : /Android/.test(s) ? "Android" : /iPhone|iPad/.test(s) ? "iOS" : /Mac OS/.test(s) ? "macOS" : /Linux/.test(s) ? "Linux" : "";
      return o ? `${b} on ${o}` : b;
    }
    async function paintSessions() {
      main.innerHTML = `<p class="meta ded__crumb">${esc(T.sessionsEyebrow)}</p>
        <h2 class="ded__h" id="sec-title" tabindex="-1">${esc(T.navSessions)}</h2>
        <p class="ded__lede">${esc(T.sessionsLede)}</p>
        <div id="sessions" aria-busy="true"><div class="skeleton dos__sk"></div></div>`;
      const box = $("sessions");
      try {
        const r = await API.get("/api/auth/sessions");
        const list = r.data || [];
        box.setAttribute("aria-busy", "false");
        box.innerHTML = list.length ? `<ul class="rows ded__sessions">${list.map(s => `<li>
          <div><strong>${esc(uaLabel(s.userAgent))}</strong> ${s.isCurrent ? `<span class="tag tag--ok">${esc(T.thisDevice)}</span>` : ""}
            <span class="meta">${esc(fmt(T.lastSeen, { when: dateFmt(s.lastSeenAt, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) }))}
            · ${esc(fmt(T.signedIn, { when: dateFmt(s.createdAt) }))} · ${esc(fmt(T.expires, { when: dateFmt(s.expiresAt) }))}</span></div>
          <button type="button" class="btn btn--ghost btn--sm" data-revoke="${s.id}" data-current="${s.isCurrent ? 1 : ""}"
            aria-label="${esc(T.revoke + ": " + uaLabel(s.userAgent) + (s.isCurrent ? ", " + T.thisDevice : ""))}">${esc(T.revoke)}</button>
        </li>`).join("")}</ul>` : `<p class="muted">${esc(T.noSessions)}</p>`;
        render(box);
      } catch (e) {
        if (e.code === "UNAUTHENTICATED") return toSignIn();
        paintFailure(box, e, paintSessions);
      }
    }
    async function revoke(btn) {
      btn.disabled = true;
      try {
        await API.del("/api/auth/sessions/" + btn.dataset.revoke);
        if (btn.dataset.current) return toSignIn();
        toast(T.revokedOne);
        paintSessions();
        $("sec-title")?.focus();
      } catch (e) {
        if (e.code === "UNAUTHENTICATED") return toSignIn();
        btn.disabled = false;
        toast(e.code === "offline" ? T.offlineSave : fmt(T.saveFailed, { msg: e.message || "" }));
      }
    }
    async function logoutAll() {
      if (!N.enabled || !API) return toast(N.unavailable);
      if (!confirm(T.confirmAll)) return;
      try { await API.post("/api/auth/logout-all"); }
      catch (e) { if (e.code !== "UNAUTHENTICATED") return toast(e.code === "offline" ? T.offlineSave : fmt(T.saveFailed, { msg: e.message || "" })); }
      form = null; // nothing left to protect
      location.replace(url("network/index.html"));
    }

    /* ---------- privacy + public preview ---------- */
    function paintPrivacy() {
      const p = data.privacy || {};
      aside.innerHTML = `
        <p class="eyebrow">${esc(T.pvEyebrow)}</p>
        <h2 class="ded__asideh" id="pv-title" data-aure-sub>${esc(T.pvTitle)}</h2>
        <div class="ded__pv">${PRIVACY.map(f => `
          <fieldset class="ded__pvrow">
            <legend class="vh">${esc(f.t)}</legend>
            <div aria-hidden="true"><strong>${esc(f.t)}</strong>${f.s ? `<small>${esc(f.s)}</small>` : ""}</div>
            <div class="seg">${LEVELS.map(l => `<label class="seg__opt">
              <input type="radio" name="pv-${f.k}" value="${l}"${p[f.k] === l ? " checked" : ""} data-pv="${f.k}">
              <span>${esc(lbl(D.privacy, l))}</span></label>`).join("")}</div>
          </fieldset>`).join("")}</div>
        <p class="meta ded__pvlabel" id="pv-prev-h">${esc(T.pvPreview)}</p>
        <div class="ded__card" id="pv-card" aria-labelledby="pv-prev-h" role="group"></div>
        <p class="ded__pvnote">${esc(T.pvNote)}</p>`;
      paintPreview();
      render(aside);
    }
    function paintPreview() {
      const m = data.member, p = data.privacy || {};
      const pc = (data.characters || []).find(c => c.isPrimary);
      const showChars = p.characters === "public";
      const prof = pc ? pc.professions.map(x => (x.tier ? tierLabel(x.tier) + " " : "") + x.name).join(" · ") : "";
      $("pv-card").innerHTML = `
        <span class="avatar" aria-hidden="true">${m.avatarUrl ? `<img src="${esc(m.avatarUrl)}" alt="" width="56" height="56">` : esc(initials(m.displayName))}</span>
        <div>
          <p class="meta">${esc([divName(m.primaryDivision), lbl(D.ranks, m.rank)].filter(Boolean).join(" · "))}</p>
          <p class="ded__card-name">${esc(m.displayName)}</p>
          <p class="ded__card-sub">${showChars ? esc([prof, pc && lbl(D.factions, pc.faction)].filter(Boolean).join(" · ") || T.none) : `<span class="status__muted">${esc(T.charsPrivate)}</span>`}</p>
          ${p.discord === "public" && m.discordUsername ? `<p class="ded__card-sub">${esc(D.discord || "Discord")} · ${esc(m.discordUsername)}</p>` : ""}
          ${p.timezone === "public" && m.timezone ? `<p class="ded__card-sub">${esc(m.timezone.replace(/_/g, " "))}</p>` : ""}
        </div>`;
    }
    aside.addEventListener("change", async e => {
      const r = e.target.closest("[data-pv]");
      if (!r || !data) return;
      const k = r.dataset.pv, prev = data.privacy[k];
      data.privacy[k] = r.value;
      paintPreview(); paintNav();
      try {
        data.privacy = await API.put("/api/me/privacy", { [k]: r.value });
        toast(fmt(T.pvSaved, { field: PRIVACY.find(f => f.k === k).t, level: lbl(D.privacy, r.value) }));
      } catch (err) {
        if (err.code === "UNAUTHENTICATED") return toSignIn();
        data.privacy[k] = prev;
        aside.querySelector(`[data-pv="${k}"][value="${prev}"]`).checked = true;
        toast(err.code === "offline" ? T.offlineSave : T.pvFailed);
      }
      paintPreview(); paintNav();
    });

    if (["#dossier", "#sessions"].includes(location.hash)) section = location.hash.slice(1);
    paintNav();
    load().then(() => { if (location.hash === "#privacy") go("#privacy"); });
  }

  if (document.body.dataset.page === "dossier-edit") editor(); else view();
})();
