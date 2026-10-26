/* ------------------------------------------------------------------
   Czerka site shell — shared by every page.

   Page contract (works at any folder depth, e.g. network/):
     <div id="site-header"></div> <main id="main">…</main> <div id="site-footer"></div>
     <script src="[../]content.js"></script>
     <script src="[../]assets/api.js"></script>   (optional, before site.js)
     <script src="[../]assets/site.js"></script>
   <body data-music> adds the theme-music button (homepage).

   Exposes window.Czerka:
     C, esc, dig, fmt, url(path), render(root), aure, schedule, toast(msg)
   render() fills [data-c="path.in.content"] with text, [data-link="forum"]
   with links.*, [data-page="enlist.html"] with a root-relative href, and
   adds Aurebesh companion lines under [data-aure-sub] headings.
   ------------------------------------------------------------------ */
(function () {
  "use strict";
  const C = window.CZERKA_DEFAULTS || {};
  const ROOT = new URL("../", document.currentScript.src); // folder that holds assets/
  const url = p => new URL(p, ROOT).href;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const dig = (o, path) => path.split(".").reduce((a, k) => (a == null ? a : a[k]), o);
  const fmt = (s, vars) => String(s ?? "").replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] != null ? vars[k] : m));
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} }
  };

  const homePaths = [new URL("./", ROOT).pathname, new URL("index.html", ROOT).pathname];
  const isHome = homePaths.includes(location.pathname);

  /* nav item -> href. On the homepage, index.html#x becomes #x so it scrolls instead of reloading. */
  function navHref(item) {
    if (item.link) return (C.links || {})[item.link] || "#";
    if (isHome && item.href.startsWith("index.html#")) return item.href.slice(10);
    return url(item.href);
  }
  function isCurrentPage(item) {
    if (item.link || item.href.includes("#")) return false;
    return new URL(item.href, ROOT).pathname === location.pathname;
  }

  const ICON = {
    menu: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 5h16M2 10h16M2 15h16" stroke="currentColor" stroke-width="1.8" fill="none"/></svg>',
    close: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16" stroke="currentColor" stroke-width="2.2" fill="none"/></svg>'
  };
  const markHTML = (sub) => `
    <img src="${url("assets/czerka-mark.png")}" alt="" width="387" height="258">
    <span><span class="mark__name mark__long">Czerka Corporation</span>
    <span class="mark__name mark__short">${esc(C.site?.shortName || "Czerka Corp")}</span>
    <span class="mark__sub">${esc(sub)}</span></span>`;

  /* ---------- header + mobile menu ---------- */
  function buildHeader() {
    const slot = document.getElementById("site-header");
    if (!slot) return;
    const N = C.nav || {}, A = C.aurebesh || {}, M = C.music || {};
    const items = N.items || [];
    const ext = it => it.external ? ' target="_blank" rel="noopener"' : "";
    const cur = it => isCurrentPage(it) ? ' aria-current="page"' : "";
    const music = document.body.hasAttribute("data-music");

    const header = document.createElement("div");
    header.innerHTML = `
      <a class="skip" href="#main">${esc(N.skip || "Skip to content")}</a>
      <div class="band" aria-hidden="true"></div>
      <header class="topbar">
        <div class="topbar__in">
          <a class="mark" href="${isHome ? "#main" : url("index.html")}" aria-label="Czerka Corporation, home">${markHTML(`${C.site?.server || ""} · ${C.site?.faction || ""}`)}</a>
          <nav class="nav" aria-label="Primary">
            ${items.map(it => `<a href="${esc(navHref(it))}"${ext(it)}${cur(it)} data-nav="${esc(it.href || "")}">${esc(it.label)}</a>`).join("")}
          </nav>
          <div class="topbar__tools">
            ${music ? `<button class="tune" id="tune" type="button" aria-pressed="false" aria-label="${esc(M.play)}" disabled>
              <span class="tune__ico" aria-hidden="true"><i></i><i></i><i></i></span><span class="tune__lbl">${esc(M.label)}</span></button>` : ""}
            <button class="aure-toggle" type="button" aria-pressed="false" data-aure-toggle title="${esc(A.title)}: ${esc(A.explain)}">
              <span class="led" aria-hidden="true"></span>${esc(A.label)}</button>
            <a class="btn btn--ghost btn--sm" href="${url("network/index.html")}" data-network-link>${esc(N.network)}</a>
            <a class="btn btn--primary btn--sm" href="${url("enlist.html")}">${esc(N.join)}</a>
            <button class="menu-btn" type="button" aria-expanded="false" aria-controls="mm" aria-label="${esc(N.menu)}">${ICON.menu}</button>
          </div>
        </div>
      </header>
      <div class="mm" id="mm" role="dialog" aria-modal="true" aria-label="${esc(N.menu)}" hidden>
        <div class="mm__bar">
          <a class="mark" href="${isHome ? "#main" : url("index.html")}" aria-label="Czerka Corporation, home">${markHTML("")}</a>
          <button class="mm__close" type="button" aria-label="${esc(N.close)}">${ICON.close}</button>
        </div>
        <ul class="mm__list">
          ${[{ label: N.home || "Home", href: "index.html" }, ...items, ...(N.extra || [])].map((it, i) => `
            <li><a href="${esc(it.href === "index.html" && isHome ? "#main" : navHref(it))}"${ext(it)}${isHome && i === 0 ? ' aria-current="page"' : cur(it)}>
              <span class="mm__n" aria-hidden="true">${String(i).padStart(2, "0")}</span>
              <span><span class="mm__label">${esc(it.label)}</span><span class="mm__aure" aria-hidden="true">${esc(it.label)}</span></span>
              <span class="mm__arrow" aria-hidden="true">${it.external ? "↗" : "→"}</span>
            </a></li>`).join("")}
        </ul>
        <div class="mm__aure-card">
          <div><strong id="mm-aure-t">${esc(A.title)}</strong><span id="mm-aure-d">${esc(A.explain)}</span></div>
          <button class="switch" type="button" aria-pressed="false" data-aure-toggle aria-labelledby="mm-aure-t" aria-describedby="mm-aure-d"></button>
        </div>
        <div class="mm__ctas">
          <a class="btn btn--primary btn--lg btn--block" href="${url("enlist.html")}">${esc(N.join)} →</a>
          <a class="btn btn--ghost btn--lg btn--block" href="${url("network/index.html")}">${esc(N.networkLong)}</a>
        </div>
      </div>`;
    slot.replaceWith(...header.childNodes);
    mobileMenu();
    if (isHome) scrollSpy();
  }

  function mobileMenu() {
    const sheet = document.getElementById("mm");
    const openBtn = document.querySelector(".menu-btn");
    if (!sheet || !openBtn) return;
    const focusables = () => [...sheet.querySelectorAll("a[href],button:not([disabled])")];
    const open = () => {
      sheet.hidden = false;
      openBtn.setAttribute("aria-expanded", "true");
      document.documentElement.style.overflow = "hidden";
      sheet.querySelector(".mm__close").focus();
    };
    const close = (restore = true) => {
      if (sheet.hidden) return;
      sheet.hidden = true;
      openBtn.setAttribute("aria-expanded", "false");
      document.documentElement.style.overflow = "";
      if (restore) openBtn.focus();
    };
    openBtn.addEventListener("click", open);
    sheet.querySelector(".mm__close").addEventListener("click", () => close());
    sheet.addEventListener("keydown", e => {
      if (e.key === "Escape") { e.preventDefault(); close(); return; }
      if (e.key !== "Tab") return;
      const f = focusables(), first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    // in-page links: close first so the page can scroll
    sheet.querySelectorAll('a[href^="#"]').forEach(a => a.addEventListener("click", () => close(false)));
    // growing past the breakpoint with the sheet open
    matchMedia("(min-width:1231px)").addEventListener("change", e => { if (e.matches) close(false); });
  }

  /* homepage: underline the nav item for the section in view */
  function scrollSpy() {
    const links = [...document.querySelectorAll('.nav a[href^="#"]')];
    const map = new Map(links.map(a => [a.getAttribute("href").slice(1), a]));
    const targets = [...map.keys()].map(id => document.getElementById(id)).filter(Boolean);
    if (!targets.length || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(entries => {
      entries.forEach(en => {
        const a = map.get(en.target.id);
        if (en.isIntersecting) { links.forEach(l => l.removeAttribute("aria-current")); a.setAttribute("aria-current", "location"); }
        else if (a.getAttribute("aria-current") === "location") a.removeAttribute("aria-current");
      });
    }, { rootMargin: "-40% 0px -55% 0px" });
    targets.forEach(t => io.observe(t));
  }

  /* ---------- footer ---------- */
  function buildFooter() {
    const slot = document.getElementById("site-footer");
    if (!slot) return;
    const L = C.links || {}, F = C.footer || {}, FL = F.links || {};
    const f = document.createElement("footer");
    f.className = "site-foot";
    f.innerHTML = `
      <div class="wrap">
        <div class="foot">
          <a class="mark" href="${url("index.html")}">${markHTML(C.site?.tagline || "")}</a>
          <span class="foot__sep" aria-hidden="true"><i class="cred"></i></span>
          <nav class="foot__links" aria-label="Elsewhere">
            <a href="${esc(L.forum)}" target="_blank" rel="noopener">${esc(FL.forum)}</a>
            <a href="${esc(L.discord)}" target="_blank" rel="noopener">${esc(FL.discord)}</a>
            <a href="${url("enlist.html")}">${esc(FL.apply)}</a>
            <a href="${url("network/index.html")}">${esc(FL.network)}</a>
            <a href="${esc(L.server)}" target="_blank" rel="noopener">${esc(FL.server)}</a>
          </nav>
        </div>
        <p class="fineprint">${esc(F.fineprint)}</p>
      </div>`;
    slot.replaceWith(f);
  }

  /* ---------- render helper ---------- */
  function render(root = document) {
    root.querySelectorAll("[data-c]").forEach(el => {
      const v = dig(C, el.dataset.c);
      if (v != null && typeof v !== "object") el.textContent = v;
    });
    root.querySelectorAll("[data-link]").forEach(el => {
      const v = (C.links || {})[el.dataset.link];
      if (v) el.href = v;
    });
    root.querySelectorAll("[data-page]").forEach(el => { el.href = url(el.dataset.page); });
    root.querySelectorAll("[data-aure-sub]").forEach(h => {
      h.querySelectorAll(":scope > .aure-sub").forEach(n => n.remove());
      const t = h.textContent.replace(/\s+/g, " ").trim();
      if (!t) return;
      const s = document.createElement("span");
      s.className = "aure-sub"; s.setAttribute("aria-hidden", "true"); s.textContent = t;
      h.appendChild(s);
    });
    aure.tag(root);
  }

  /* ---------- Aurebesh immersion ----------
     Adds an Aurebesh subtitle under UI labels (CSS ::after from data-aure).
     Never replaces English. Persisted per device. */
  const AURE_KEY = "czerka-aurebesh";
  const AURE_SEL = ".nav a, .eyebrow, .btn, .tag, .tab, .table th, .label, .field > label, .field legend, .status dt, .panel__hd > :first-child, .foot__links a";
  let aureObserver = null, aureQueued = false;
  const aure = {
    get on() { return document.documentElement.classList.contains("aure-on"); },
    tag(root = document) {
      root.querySelectorAll(AURE_SEL).forEach(el => {
        if (el.closest("[data-no-aure]")) return;
        const t = el.textContent.replace(/\s+/g, " ").replace(/[→↗←]/g, "").trim();
        if (t && el.dataset.aure !== t) el.dataset.aure = t;
      });
    },
    set(on, announce) {
      document.documentElement.classList.toggle("aure-on", on);
      document.querySelectorAll("[data-aure-toggle]").forEach(b => b.setAttribute("aria-pressed", String(on)));
      store.set(AURE_KEY, on ? "on" : "off");
      if (on) {
        aure.tag();
        // pages render late (API data) — tag new labels as they appear
        if (!aureObserver && "MutationObserver" in window) {
          aureObserver = new MutationObserver(() => {
            if (aureQueued) return;
            aureQueued = true;
            requestAnimationFrame(() => { aureQueued = false; aure.tag(); });
          });
        }
        aureObserver && aureObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
      } else if (aureObserver) aureObserver.disconnect();
      if (announce) toast(on ? C.aurebesh?.on : C.aurebesh?.off);
    }
  };
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-aure-toggle]");
    if (b) aure.set(!aure.on, true);
  });

  /* ---------- toast (polite live region) ---------- */
  let toastEl = null, toastTimer = 0;
  function toast(msg) {
    if (!msg) return;
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.className = "toast"; toastEl.setAttribute("role", "status");
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.classList.add("is-on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("is-on"), 4200);
  }

  /* ---------- weekly schedule helpers (US Eastern) ----------
     content.js ops are weekly: { day: "Wednesday", time: "20:00" } in ET. */
  const ET = "America/New_York";
  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  function zoneParts(date, tz) {
    const p = {};
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", weekday: "long" })
      .formatToParts(date).forEach(x => { p[x.type] = x.value; });
    return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, dow: DAYS.indexOf(p.weekday) };
  }
  const schedule = {
    DAYS,
    /* items sorted by next occurrence from now (ET); each gets .ahead (days) */
    upcoming(items, now = new Date()) {
      const n = zoneParts(now, ET), nowMin = n.h * 60 + n.mi;
      return (items || []).map(it => {
        const dow = DAYS.indexOf(it.day);
        const [h, m] = (it.time || "23:59").split(":").map(Number);
        let ahead = (dow - n.dow + 7) % 7;
        if (ahead === 0 && it.time && h * 60 + m < nowMin) ahead = 7;
        return { ...it, ahead, sortKey: ahead * 1440 + h * 60 + m };
      }).filter(it => DAYS.includes(it.day)).sort((a, b) => a.sortKey - b.sortKey);
    },
    /* Date of the item's next start, or null when no time is set */
    startDate(it, now = new Date()) {
      if (!it.time) return null;
      const n = zoneParts(now, ET);
      const [h, m] = it.time.split(":").map(Number);
      const ahead = it.ahead ?? schedule.upcoming([it], now)[0].ahead;
      const guess = Date.UTC(n.y, n.mo - 1, n.d + ahead, h, m);
      const g = zoneParts(new Date(guess), ET);
      const asIfUtc = Date.UTC(g.y, g.mo - 1, g.d, g.h, g.mi);
      return new Date(guess - (asIfUtc - guess));
    },
    short: day => String(day || "").slice(0, 3),
    localLabel(it) {
      const d = schedule.startDate(it);
      return d ? new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(d) : "";
    }
  };

  /* ---------- theme music (homepage) ---------- */
  function themeMusic() {
    const btn = document.getElementById("tune");
    if (!btn) return;
    const M = C.music || {};
    const host = document.createElement("div");
    host.id = "yt-host"; host.setAttribute("aria-hidden", "true");
    document.body.appendChild(host);
    let player = null, ready = false, want = false;
    const mem = {
      get() { try { return sessionStorage.getItem("czerka-theme") === "on"; } catch { return false; } },
      set(v) { try { sessionStorage.setItem("czerka-theme", v ? "on" : "off"); } catch {} }
    };
    const paint = on => { btn.setAttribute("aria-pressed", String(on)); btn.setAttribute("aria-label", on ? M.pause : M.play); };
    window.onYouTubeIframeAPIReady = () => {
      const id = C.theme?.videoId;
      if (!id) return;
      player = new YT.Player("yt-host", {
        videoId: id,
        playerVars: { autoplay: 0, controls: 0, disablekb: 1, fs: 0, modestbranding: 1, playsinline: 1, rel: 0, loop: 1, playlist: id },
        events: {
          onReady() { ready = true; player.setVolume(C.theme?.volume ?? 30); btn.disabled = false; if (mem.get()) { want = true; player.playVideo(); } },
          onStateChange(e) {
            if (e.data === YT.PlayerState.PLAYING) paint(true);
            if (e.data === YT.PlayerState.PAUSED) paint(false);
            if (e.data === YT.PlayerState.ENDED) player.playVideo();
          },
          onError() { btn.disabled = true; btn.title = M.unavailable; }
        }
      });
    };
    btn.addEventListener("click", () => {
      if (!ready) return;
      want = !want; mem.set(want);
      want ? player.playVideo() : player.pauseVideo();
      paint(want);
    });
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    document.head.appendChild(s);
  }

  /* ---------- sign-in state (only once the API is live) ---------- */
  function signInState() {
    if (!C.network?.enabled || !window.CzerkaAPI) return;
    window.CzerkaAPI.get("/api/me").then(me => {
      if (!me || !me.authenticated) return;
      document.querySelectorAll("[data-network-link]").forEach(a => {
        a.href = url("network/dashboard.html");
        a.textContent = me.member?.displayName || C.nav?.signedIn || "Network";
      });
    }).catch(() => {});
  }

  window.Czerka = { C, esc, dig, fmt, url, render, aure, schedule, toast, isHome };

  buildHeader();
  buildFooter();
  render();
  if (store.get(AURE_KEY) === "on") aure.set(true, false);
  themeMusic();
  signInState();
})();
