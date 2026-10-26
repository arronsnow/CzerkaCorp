/* ------------------------------------------------------------------
   personnel.html — find a contractor.

   Results come from GET /api/directory with the active filters (the API
   matches every visible character, not just the primary). Filter counts
   come from one unfiltered pass over the same endpoint, so they only
   ever include members who chose to be listed. The board of directors
   always renders from content.js, with or without the Network.
   Filters live in the URL query: ?q&division&profession&faction&game.
   ------------------------------------------------------------------ */
(function () {
  "use strict";
  const { C, esc, fmt, url, render } = window.Czerka;
  const API = window.CzerkaAPI;
  const N = C.network || {}, D = C.dossier || {}, B = C.board || {};
  // shortcut: page-only strings live here until content.js grows a directory.page block; directory.page overrides them.
  const T = Object.assign({
    eyebrow: "Corporate personnel", heading: "Find a contractor",
    filters: "Filters", clearAll: "Clear all", active: "Active", remove: "Remove filter: {label}",
    search: (C.directory || {}).search || "Search by name or character",
    division: "Division", profession: "Profession", faction: "Faction", game: "Game",
    countNote: "Counts are members who chose to list themselves. Hidden dossiers are not counted.",
    total: "{n} listed dossiers", board: "Board of directors · Always listed",
    nameMissing: "Name not yet listed",
    found: "{n} matching dossiers", loadMore: "Show more", loading: "Scanning the directory…",
    scan: "Scan complete · 0 matches",
    noMatchTitle: "No {who} on file{where}",
    noMatchBody: "Nobody matching {all} has listed themselves. Try removing “{narrow}”, or post a request on the forum and let crafters come to you.",
    allOne: "that filter", allN: "all {n} filters",
    contractors: "contractors", inDivision: " in {div}",
    removeCta: "Remove “{label}”", craftCta: "Post a craft request",
    offTitle: "Directory needs the Czerka Network, currently unavailable",
    offBody: "Member dossiers load from the Czerka Network, which can't be reached right now. The board of directors above is always listed; message any of them on the forum or in Discord.",
    forum: "Open the forum", characters: "{n} characters", privateChars: "Characters private",
    chars: "Characters", primaryDiv: "Primary division"
  }, (C.directory || {}).page);
  const DIR = C.directory || {};
  const $ = id => document.getElementById(id);
  const GROUPS = ["division", "profession", "faction", "game"];

  /* ---------- options (value -> label) ---------- */
  const divisions = (C.divisions?.items || []).map(d => ({ value: d.id, label: d.name }));
  const dict = o => Object.entries(o || {}).map(([value, label]) => ({ value, label }));
  const options = { division: divisions, profession: [], faction: dict(D.factions), game: dict(D.games) };
  const labelOf = (g, v) => (options[g].find(o => o.value === v) || {}).label || v;

  /* ---------- state <-> URL ---------- */
  const qs = new URLSearchParams(location.search);
  const state = { q: (qs.get("q") || "").slice(0, 40) };
  GROUPS.forEach(g => { state[g] = qs.get(g) || ""; });
  let all = null;        // every listed member (for counts), null until loaded / when offline
  let page = 1, results = [], totalPages = 1, token = 0;

  function writeUrl() {
    const p = new URLSearchParams();
    if (state.q) p.set("q", state.q);
    GROUPS.forEach(g => state[g] && p.set(g, state[g]));
    const s = p.toString();
    history.replaceState(null, "", location.pathname + (s ? "?" + s : ""));
  }
  const activeFilters = () => [
    ...(state.q ? [{ key: "q", label: `“${state.q}”` }] : []),
    ...GROUPS.filter(g => state[g]).map(g => ({ key: g, label: labelOf(g, state[g]) }))
  ];

  /* ---------- client-side matching for counts ----------
     shortcut: counts only see each member's primary character (the list
     endpoint doesn't return alts); results use the API, which sees all. */
  function matches(m, f) {
    const pc = m.primaryCharacter;
    if (f.q && f.q.length >= 2) {
      const q = f.q.toLowerCase();
      if (!String(m.displayName || "").toLowerCase().includes(q) && !String(pc?.name || "").toLowerCase().includes(q)) return false;
    }
    if (f.division && m.primaryDivision !== f.division && !(m.divisions || []).includes(f.division)) return false;
    if (f.faction && pc?.faction !== f.faction) return false;
    if (f.game && pc?.game !== f.game) return false;
    if (f.profession && !(pc?.professions || []).some(p => p.name === f.profession)) return false;
    return true;
  }
  const countFor = (g, v) => all ? all.filter(m => matches(m, { ...state, [g]: v })).length : null;

  /* ---------- filter rail ---------- */
  function paintFilters() {
    if (all) {
      const profs = new Set(all.flatMap(m => (m.primaryCharacter?.professions || []).map(p => p.name)));
      if (state.profession) profs.add(state.profession);
      options.profession = [...profs].sort().map(p => ({ value: p, label: p }));
    }
    $("f-groups").innerHTML = GROUPS.filter(g => options[g].length).map(g => `
      <fieldset class="dir__group">
        <legend class="label">${esc(T[g])}</legend>
        ${options[g].map(o => {
          const n = countFor(g, o.value);
          return `<label class="check dir__opt">
            <input type="radio" name="${g}" value="${esc(o.value)}"${state[g] === o.value ? " checked" : ""}>
            <span>${esc(o.label)}</span>${n == null ? "" : `<span class="dir__count">${n}<span class="vh"> listed</span></span>`}
          </label>`;
        }).join("")}
      </fieldset>`).join("");
    const n = activeFilters().length;
    $("f-active-n").textContent = n ? `${n} ${T.active.toLowerCase()}` : "";
    $("f-clear").hidden = !n;
    paintActive();
  }

  function paintActive() {
    const act = activeFilters();
    $("active").hidden = !act.length;
    $("active-tags").innerHTML = act.map(a => `
      <li><button type="button" class="tag tag--gold dir__tag" data-remove="${a.key}" aria-label="${esc(fmt(T.remove, { label: a.label }))}">
        ${esc(a.label)}<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2L2 8" stroke="currentColor" stroke-width="1.6"/></svg>
      </button></li>`).join("");
  }

  function setFilter(key, value) {
    state[key] = value;
    writeUrl();
    paintFilters();
    load();
  }

  /* ---------- board (content.js, always shown) ---------- */
  const initials = s => String(s || "").split(/\s+/).filter(w => !/^(of|the)$/i.test(w))
    .map(w => w[0]).join("").slice(0, 2).toUpperCase();
  function paintBoard() {
    $("board").innerHTML = (B.items || []).map(b => `
      <li class="dir__director">
        <span class="avatar avatar--sm" aria-hidden="true">${esc(initials(b.role))}</span>
        <span><strong>${esc(b.role)}</strong>
        <span class="meta${b.who ? "" : " dir__unlisted"}">${esc(b.who || T.nameMissing)}</span></span>
      </li>`).join("");
  }

  /* ---------- results ---------- */
  function card(m) {
    const pc = m.primaryCharacter;
    const avatar = m.avatarUrl
      ? `<img src="${esc(m.avatarUrl)}" alt="" width="56" height="56" loading="lazy">`
      : esc(initials(m.displayName));
    const prof = (pc?.professions || []).map(p => p.name + (p.tier ? ` · ${D.tiers?.[p.tier] || p.tier}` : "")).join(", ");
    const div = m.primaryDivision ? labelOf("division", m.primaryDivision) : "";
    return `<li><a class="dir__card" href="${url("dossier.html?id=" + encodeURIComponent(m.id))}">
      <span class="avatar" aria-hidden="true">${avatar}</span>
      <span class="dir__card-bd">
        <span class="meta">${esc(m.employeeNo || "")}${div ? " · " + esc(div) : ""}</span>
        <strong class="dir__card-name">${esc(m.displayName)}</strong>
        <span class="dir__card-sub">${esc(m.title || D.ranks?.[m.rank] || "")}</span>
        ${pc ? `<span class="dir__card-char">${esc(pc.name)}${prof ? ` — ${esc(prof)}` : ""}</span>
          <span class="dir__card-tags">
            <span class="tag">${esc(D.factions?.[pc.faction] || pc.faction)}</span>
            ${m.characterCount > 1 ? `<span class="tag tag--muted">${esc(fmt(T.characters, { n: m.characterCount }))}</span>` : ""}
          </span>`
        : `<span class="dir__card-char muted">${esc(T.privateChars)}</span>`}
      </span>
    </a></li>`;
  }

  function paintResults() {
    const el = $("results");
    el.setAttribute("aria-busy", "false");
    if (!results.length) return paintEmpty();
    el.innerHTML = `<ul class="dir__grid">${results.map(card).join("")}</ul>
      ${page < totalPages ? `<p class="dir__more"><button type="button" class="btn btn--ghost" id="more">${esc(T.loadMore)}</button></p>` : ""}`;
  }

  /* narrowest = the active filter that, on its own, matches the fewest listed members */
  function narrowest() {
    const act = activeFilters();
    if (!all) return act[act.length - 1];
    const solo = a => all.filter(m => matches(m, { [a.key]: state[a.key] })).length;
    return act.slice().sort((a, b) => solo(a) - solo(b))[0];
  }

  function paintEmpty() {
    const act = activeFilters();
    const el = $("results");
    if (!act.length) {
      const E = DIR.empty || {};
      el.innerHTML = `<div class="dir__empty">${scanIcon()}
        <h2 class="h2">${esc(E.title)}</h2><p>${esc(E.body)}</p>
        <a class="btn btn--primary" href="${url("network/index.html")}">${esc(E.cta)}</a></div>`;
      $("results-status").textContent = E.title || "";
      return;
    }
    const nar = narrowest();
    const who = state.q ? `“${state.q}”` : state.profession ? `${state.profession}s` : T.contractors;
    const where = state.division ? fmt(T.inDivision, { div: labelOf("division", state.division) }) : "";
    const title = fmt(T.noMatchTitle, { who, where });
    el.innerHTML = `<div class="dir__empty">${scanIcon()}
      <p class="meta">${esc(T.scan)}</p>
      <h2 class="h2">${esc(title)}</h2>
      <p>${esc(fmt(T.noMatchBody, { all: act.length === 1 ? T.allOne : fmt(T.allN, { n: act.length }), narrow: nar.label }))}</p>
      <div class="dir__empty-ctas">
        <button type="button" class="btn btn--primary" data-remove="${nar.key}">${esc(fmt(T.removeCta, { label: nar.label }))}</button>
        <a class="btn btn--ghost" href="${esc(C.links?.forum || "#")}" target="_blank" rel="noopener">${esc(T.craftCta)} ↗</a>
      </div></div>`;
    $("results-status").textContent = title;
  }

  function paintOffline() {
    $("results").setAttribute("aria-busy", "false");
    $("results").innerHTML = `<div class="panel panel--offline dir__offline" role="status">
      <h2 class="h3">${esc(T.offTitle)}</h2>
      <p>${esc(T.offBody)}</p>
      <p class="dir__empty-ctas">
        ${N.enabled ? `<button type="button" class="btn btn--primary" id="retry">${esc(N.retry || "Try again")}</button>` : ""}
        <a class="btn btn--ghost" href="${esc(C.links?.forum || "#")}" target="_blank" rel="noopener">${esc(T.forum)} ↗</a>
      </p></div>`;
    $("dir-total").textContent = N.unavailable || "";
  }

  const scanIcon = () => `<svg class="dir__scan" viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="48" fill="none" stroke="currentColor" stroke-opacity=".35"/>
    <circle cx="50" cy="50" r="30" fill="none" stroke="currentColor" stroke-opacity=".3" stroke-dasharray="2 4"/>
    <path d="M2 50h96M50 2v96" stroke="currentColor" stroke-opacity=".15"/>
    <path d="M50 20a30 30 0 0 1 30 30" fill="none" stroke="var(--gold)" stroke-width="2.5"/>
    <circle cx="50" cy="50" r="3" fill="var(--trim)"/></svg>`;

  function query(p) {
    const s = new URLSearchParams({ page: String(p), pageSize: "24" });
    if (state.q.length >= 2) s.set("q", state.q);
    GROUPS.forEach(g => state[g] && s.set(g, state[g]));
    return "/api/directory?" + s;
  }

  async function load(more = false) {
    if (!N.enabled || !API) return paintOffline();
    const mine = ++token;
    page = more ? page + 1 : 1;
    if (!more) { $("results").setAttribute("aria-busy", "true"); $("results-status").textContent = T.loading; }
    try {
      const r = await API.get(query(page));
      if (mine !== token) return;
      results = more ? results.concat(r.data || []) : (r.data || []);
      totalPages = r.pagination?.totalPages || 1;
      paintResults();
      if (results.length) $("results-status").textContent = fmt(T.found, { n: r.pagination?.totalItems ?? results.length });
    } catch (e) {
      if (mine === token) paintOffline();
    }
  }

  /* every listed member, for counts. shortcut: stops at 10 pages (1,000 members); move counts server-side past that. */
  async function loadAll() {
    if (!N.enabled || !API) return;
    try {
      let list = [], p = 1, pages = 1, total = 0;
      do {
        const r = await API.get(`/api/directory?page=${p}&pageSize=100`);
        list = list.concat(r.data || []);
        pages = r.pagination?.totalPages || 1;
        total = r.pagination?.totalItems ?? list.length;
      } while (++p <= Math.min(pages, 10));
      all = list;
      $("dir-total").textContent = `${fmt(T.total, { n: total })} · ${C.site?.server || ""}`;
      paintFilters();
      if ($("results").querySelector(".dir__empty")) paintEmpty(); // repick the narrowest filter now counts exist
    } catch { /* load() already shows the offline state */ }
  }

  /* ---------- wiring ---------- */
  function init() {
    $("dir-eyebrow").textContent = T.eyebrow;
    $("dir-title").textContent = T.heading;
    $("f-title").textContent = T.filters;
    $("f-clear").textContent = T.clearAll;
    $("f-note").textContent = T.countNote;
    $("q-label").textContent = T.search;
    $("q").placeholder = T.search;
    $("q").value = state.q;
    $("active-label").textContent = T.active;
    $("board-title").textContent = T.board;
    paintBoard();
    paintFilters();
    render(document.getElementById("main"));

    const filters = $("filters"), wide = matchMedia("(min-width:901px)");
    const syncRail = () => { filters.open = wide.matches; };
    syncRail();
    wide.addEventListener("change", syncRail);
    filters.querySelector("summary").addEventListener("click", e => { if (wide.matches) e.preventDefault(); });

    $("f-form").addEventListener("change", e => { if (e.target.name) setFilter(e.target.name, e.target.value); });
    // radios can't normally be unticked: clicking the ticked one clears that filter
    $("f-form").addEventListener("click", e => {
      const r = e.target.closest('input[type="radio"]');
      if (r && r.dataset.was === "1") { r.checked = false; setFilter(r.name, ""); }
    });
    $("f-form").addEventListener("pointerdown", e => {
      const r = e.target.closest("label")?.querySelector('input[type="radio"]');
      if (r) r.dataset.was = r.checked ? "1" : "";
    });
    $("f-clear").addEventListener("click", () => {
      GROUPS.forEach(g => { state[g] = ""; });
      state.q = ""; $("q").value = "";
      setFilter("q", "");
    });

    let timer = 0;
    const applyQ = () => {
      const v = $("q").value.trim().slice(0, 40);
      if (v === state.q || v.length === 1) return; // the API needs 2+ characters
      setFilter("q", v);
    };
    $("search-form").addEventListener("submit", e => { e.preventDefault(); clearTimeout(timer); applyQ(); });
    $("q").addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(applyQ, 350); });

    document.addEventListener("click", e => {
      const rm = e.target.closest("[data-remove]");
      if (rm) {
        if (rm.dataset.remove === "q") $("q").value = "";
        setFilter(rm.dataset.remove, "");
        $("q").focus();
        return;
      }
      if (e.target.id === "more") load(true);
      if (e.target.id === "retry") { load(); loadAll(); }
    });

    load();
    loadAll();
  }

  init();
})();
