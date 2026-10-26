/* ------------------------------------------------------------------
   operations.html — the weekly roster.

   The schedule always comes from content.js (ops.items, weekly, ET).
   GET /api/ops adds live sign-up counts, location and length when the
   Czerka Network is reachable; without it the page says so quietly and
   still renders everything. Viewing never needs an account.
   ------------------------------------------------------------------ */
(function () {
  "use strict";
  const { C, esc, fmt, url, schedule, toast } = window.Czerka;
  const API = window.CzerkaAPI;
  const O = C.ops || {};
  const ET = "America/New_York";
  // shortcut: page-only strings live here until content.js grows an ops.page block; ops.page overrides them.
  const T = Object.assign({
    myTime: "My local time", week: "Week", list: "List",
    today: "Today", empty: "No scheduled operations",
    weekOf: "Week of {date}", prev: "Previous week", next: "Next week",
    featured: O.featured || "Featured", standing: "Standing op",
    signedUp: "{n} signed up",
    liveOff: "Live sign-ups unavailable. The schedule below is still current.",
    attendeesOff: "Live sign-ups unavailable",
    start: "Start", length: "Length", muster: "Muster point", lead: "Lead", signups: "Sign-ups",
    hours: "About {h} hours", minutes: "{m} minutes",
    counts: "{going} going · {tentative} tentative",
    namesMembers: "Members only see names", noneYet: "No one has signed up yet.",
    hiddenNote: "Some members keep their sign-ups private; they're counted, not named.",
    signIn: "Sign in to sign up", signUp: "Sign me up", withdraw: "Withdraw",
    applyFirst: "Sign-ups are for members", applyCta: "Apply to the corporation",
    addCal: "Add to calendar",
    fine: "Signing up needs a Czerka Network account. Viewing the schedule never does.",
    signupFail: "Couldn't update your sign-up. Try again.",
    signupPast: "That occurrence has already started."
  }, O.page);

  const DAYS = schedule.DAYS; // Sunday-first
  const items = (O.items || []).filter(it => DAYS.includes(it.day));
  const mondayIdx = it => (DAYS.indexOf(it.day) + 6) % 7;
  const $ = id => document.getElementById(id);
  const phone = matchMedia("(max-width:700px)");
  const narrow = matchMedia("(max-width:1100px)");

  const state = {
    tz: "et",
    view: phone.matches ? "list" : "week", // list is the accessible default on phones
    offset: 0,
    sel: null,
    live: null,   // Map slug -> Op, or null when unavailable
    me: null,
    token: 0
  };

  /* ---------- dates (all ET calendar dates handled as UTC midnights) ---------- */
  const todayET = () => {
    const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: ET }).format(new Date()).split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  };
  const addDays = (d, n) => new Date(d.getTime() + n * 864e5);
  const iso = d => d.toISOString().slice(0, 10);
  const weekStart = () => { const t = todayET(); return addDays(t, -((t.getUTCDay() + 6) % 7) + 7 * state.offset); };
  const dayFmt = (d, o) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...o }).format(d);
  /* the instant an op starts on ET calendar date `date` */
  const startOn = (it, date) => schedule.startDate({ time: it.time, ahead: 0 }, new Date(date.getTime() + 12 * 36e5));

  function timeLabel(it, date, live) {
    if (!it.time) return O.timeTbc || "Time TBC";
    const start = startOn(it, date);
    const end = live?.durationMinutes ? new Date(start.getTime() + live.durationMinutes * 6e4) : null;
    if (state.tz === "et") {
      const hm = d => new Intl.DateTimeFormat("en-GB", { timeZone: ET, hour: "2-digit", minute: "2-digit" }).format(d);
      return `${hm(start)}${end ? "–" + hm(end) : ""} ${O.tz || "ET"}`;
    }
    const sameDay = new Intl.DateTimeFormat("en-CA").format(start) === iso(date);
    const f = new Intl.DateTimeFormat(undefined, { weekday: sameDay ? undefined : "short", hour: "numeric", minute: "2-digit" });
    return `${f.format(start)}${end ? "–" + new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(end) : ""} ${zoneName(start)}`;
  }
  const zoneName = d => (new Intl.DateTimeFormat(undefined, { timeZoneName: "short" }).formatToParts(d).find(p => p.type === "timeZoneName") || {}).value || "";

  /* ---------- schedule ---------- */
  function renderWeek() {
    const ws = weekStart(), today = iso(todayET());
    const live = state.live;
    const body = $("roster-body");
    body.innerHTML = `<ol class="wk${state.view === "list" ? " wk--list" : ""}">${[0, 1, 2, 3, 4, 5, 6].map(i => {
      const date = addDays(ws, i), isToday = iso(date) === today;
      const dayName = DAYS[(i + 1) % 7];
      const ops = items.filter(it => mondayIdx(it) === i).sort((a, b) => (a.time || "99").localeCompare(b.time || "99"));
      return `<li class="wk__day"${isToday ? ' aria-current="date"' : ""}>
        <h2 class="wk__hd"><span class="wk__name"><span class="wk__long">${esc(dayName)}</span><span class="wk__short" aria-hidden="true">${esc(schedule.short(dayName))}</span>${isToday ? `<span class="wk__today">· ${esc(T.today)}</span>` : ""}</span>
          <span class="wk__date">${esc(dayFmt(date, { day: "numeric" }))}<span class="vh"> ${esc(dayFmt(date, { month: "long" }))}</span></span></h2>
        <div class="wk__ops">${ops.length ? ops.map(it => {
          const l = live?.get(it.id);
          return `<button type="button" class="ev ev--${it.hot ? "featured" : "standing"}" data-id="${esc(it.id)}" aria-pressed="${state.sel === it.id}" aria-controls="op-detail">
            <span class="vh">${esc(it.hot ? T.featured : T.standing)}: </span>
            <span class="ev__time">${esc(timeLabel(it, date, l))}</span>
            <span class="ev__name">${esc(it.op)}</span>
            <span class="ev__div">${esc(it.div)}</span>
            ${l ? `<span class="ev__count">${esc(fmt(T.signedUp, { n: l.goingCount + l.tentativeCount }))}</span>` : ""}
          </button>`;
        }).join("") : `<p class="wk__empty">${esc(T.empty)}</p>`}</div>
      </li>`;
    }).join("")}</ol>`;

    $("week-label").textContent = fmt(T.weekOf, { date: dayFmt(ws, { day: "numeric", month: "short", year: "numeric" }) });
    renderDetail();
  }

  /* ---------- detail panel ---------- */
  const ART = { Prospecting: "assets/art/op-harvest.svg", Logistics: "assets/art/op-crafting.svg", Security: "assets/art/op-escort.svg", "Frontier Ops": "assets/art/op-escort.svg" };
  const artFor = it => ART[it.div] || (C.divisions?.items || []).find(d => d.name === it.div)?.art || "assets/art/op-escort.svg";
  const LOCK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 7V5a4 4 0 0 1 8 0v2M3 7h10v8H3z" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';

  function renderDetail() {
    const el = $("op-detail");
    const it = items.find(i => i.id === state.sel);
    if (!it) { el.hidden = true; return; }
    el.hidden = false;
    const date = addDays(weekStart(), mondayIdx(it));
    const l = state.live?.get(it.id);
    const lead = (C.board?.items || []).find(b => b.role === `Director of ${it.div}`);

    const facts = [[T.start, it.time ? `${timeLabel(it, date, null)} · ${otherZone(it, date)}` : (O.timeTbc || "Time TBC")]];
    if (l?.durationMinutes) facts.push([T.length, l.durationMinutes % 30 === 0 && l.durationMinutes >= 60
      ? fmt(T.hours, { h: fmtHours(l.durationMinutes) }) : fmt(T.minutes, { m: l.durationMinutes })]);
    if (l?.location) facts.push([T.muster, l.location]);
    if (lead) facts.push([T.lead, lead.who || lead.role]);
    if (l) facts.push([T.signups, fmt(T.counts, { going: l.goingCount, tentative: l.tentativeCount })]);

    el.innerHTML = `
      <div class="opd__art">
        <img src="${url(artFor(it))}" alt="" width="560" height="240">
        <p class="opd__tags"><span class="tag ${it.hot ? "tag--solid" : "tag--sage"}">${esc(it.hot ? T.featured : T.standing)}</span><span class="tag">${esc(it.div)}</span></p>
      </div>
      <div class="opd__bd">
        <p class="meta">${esc(O.eyebrow?.split("·")[0].trim() || "")} · ${esc(dayFmt(date, { weekday: "long", day: "numeric", month: "short" }))}</p>
        <h2 class="opd__title" id="opd-title" tabindex="-1">${esc(it.op)}</h2>
        <p class="opd__note">${esc(it.note)}</p>
        <dl class="opd__facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
        <div class="opd__att">${attendees(l)}</div>
        <div class="opd__ctas">${ctas(it, l)}</div>
        <p class="opd__fine">${esc(T.fine)}</p>
      </div>`;
  }
  const fmtHours = m => (m / 60).toFixed(1).replace(/\.0$/, "").replace(/\.5$/, "½");
  function otherZone(it, date) {
    const start = startOn(it, date);
    if (state.tz === "et") return new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(start);
    return new Intl.DateTimeFormat("en-GB", { timeZone: ET, hour: "2-digit", minute: "2-digit" }).format(start) + " " + (O.tz || "ET");
  }

  function attendees(l) {
    if (!l) return `<p class="opd__off meta">${esc(T.attendeesOff)}</p>`;
    if (!l.attendees) return `<p class="meta">${esc(fmt(T.counts, { going: l.goingCount, tentative: l.tentativeCount }))} · ${esc(T.namesMembers)}</p>`;
    if (!l.attendees.length) return `<p class="meta">${esc(T.noneYet)}</p>`;
    const hidden = l.goingCount + l.tentativeCount > l.attendees.length;
    return `<ul class="att">${l.attendees.map(a => `<li><span class="att__name">${esc(a.characterName || a.displayName)}</span>${a.status === "tentative" ? ' <span class="tag tag--muted">tentative</span>' : ""}</li>`).join("")}</ul>
      ${hidden ? `<p class="hint">${esc(T.hiddenNote)}</p>` : ""}`;
  }

  function ctas(it, l) {
    const cal = it.time ? `<button type="button" class="btn" data-act="ics">${esc(T.addCal)}</button>` : "";
    if (!state.me?.authenticated)
      return `<a class="btn btn--primary" href="${url("network/index.html")}">${LOCK}${esc(T.signIn)}</a>${cal}`;
    if (l && l.attendees) // the API only names attendees for members, so this viewer can sign up
      return `<button type="button" class="btn ${l.mySignup ? "" : "btn--primary"}" data-act="${l.mySignup ? "withdraw" : "signup"}">${esc(l.mySignup ? T.withdraw : T.signUp)}</button>${cal}`;
    if (l) return `<a class="btn btn--primary" href="${url("enlist.html")}">${esc(T.applyCta)}</a>${cal}`;
    return cal;
  }

  /* ---------- actions ---------- */
  async function signup(it, on) {
    const l = state.live?.get(it.id);
    if (!l) return;
    const week = iso(weekStart());
    try {
      if (on) state.live.set(it.id, await API.post(`/api/ops/${l.id}/signup`, { week, status: "going" }));
      else { await API.del(`/api/ops/${l.id}/signup?week=${week}`); await loadLive(); return; }
      renderWeek();
    } catch (e) {
      toast(e.details?.week === "past" ? T.signupPast : T.signupFail);
      renderDetail();
    }
  }

  function ics(it) {
    const date = addDays(weekStart(), mondayIdx(it));
    const l = state.live?.get(it.id);
    const txt = s => String(s || "").replace(/[\\;,]/g, m => "\\" + m).replace(/\n/g, "\\n");
    const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, "");
    const body = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Czerka Corporation//Operations//EN", "BEGIN:VEVENT",
      `UID:${it.id}@czerkacorp.org`, `DTSTAMP:${stamp}`,
      `DTSTART;TZID=${ET}:${iso(date).replace(/-/g, "")}T${it.time.replace(":", "")}00`,
      ...(l?.durationMinutes ? [`DURATION:PT${l.durationMinutes}M`] : []),
      "RRULE:FREQ=WEEKLY", `SUMMARY:${txt("Czerka · " + it.op)}`, `DESCRIPTION:${txt(it.note)}`,
      ...(l?.location ? [`LOCATION:${txt(l.location)}`] : []),
      "END:VEVENT", "END:VCALENDAR"
    ].join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([body], { type: "text/calendar" }));
    a.download = `czerka-${it.id}.ics`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ---------- live data ---------- */
  async function loadLive() {
    const token = ++state.token;
    const note = $("live-note");
    if (!C.network?.enabled || !API) { note.textContent = T.liveOff; note.hidden = false; return; }
    try {
      const r = await API.get(`/api/ops?week=${iso(weekStart())}`);
      if (token !== state.token) return;
      state.live = new Map((r.data || []).map(o => [o.slug, o]));
      note.hidden = true;
    } catch {
      if (token !== state.token) return;
      state.live = null;
      note.textContent = T.liveOff; note.hidden = false;
    }
    renderWeek();
  }

  /* ---------- controls ---------- */
  function paintControls() {
    document.querySelectorAll("[data-tz]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.tz === state.tz)));
    document.querySelectorAll("[data-view]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.view === state.view)));
  }

  document.addEventListener("click", e => {
    const t = e.target.closest("[data-tz],[data-view],.ev,[data-act],#wk-prev,#wk-next");
    if (!t) return;
    if (t.dataset.tz) state.tz = t.dataset.tz;
    else if (t.dataset.view) state.view = t.dataset.view;
    else if (t.id === "wk-prev" || t.id === "wk-next") {
      state.offset += t.id === "wk-next" ? 1 : -1;
      state.live = null;
      loadLive();
    } else if (t.classList.contains("ev")) {
      state.sel = t.dataset.id;
      renderWeek();
      // panel sits below the schedule on narrow screens: take the reader there
      if (narrow.matches) $("opd-title").focus();
      else document.querySelector(`.ev[data-id="${CSS.escape(state.sel)}"]`)?.focus();
      return;
    } else if (t.dataset.act) {
      const it = items.find(i => i.id === state.sel);
      if (!it) return;
      if (t.dataset.act === "ics") ics(it);
      else { t.disabled = true; signup(it, t.dataset.act === "signup"); }
      return;
    }
    paintControls();
    renderWeek();
  });

  /* ---------- boot ---------- */
  $("tz-local").textContent = T.myTime;
  $("tz-local").title = Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, " ");
  $("v-week").textContent = T.week;
  $("v-list").textContent = T.list;
  $("lg-featured").textContent = T.featured;
  $("lg-standing").textContent = T.standing;
  $("wk-prev").innerHTML = `<span aria-hidden="true">←</span> ${esc(T.prev)}`;
  $("wk-next").innerHTML = `${esc(T.next)} <span aria-hidden="true">→</span>`;
  state.sel = (schedule.upcoming(items).find(i => i.hot) || schedule.upcoming(items)[0] || {}).id || null;
  paintControls();
  renderWeek();
  if (C.network?.enabled && API) API.get("/api/me").then(me => { state.me = me; renderDetail(); }).catch(() => {});
  loadLive();
})();
