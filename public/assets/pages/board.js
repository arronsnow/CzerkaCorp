/* ------------------------------------------------------------------
   network/board.html — directors-only application queue + decision dialog.
   API: GET /api/board/applications, POST /api/board/applications/:id/decision
   (docs/api.md "Board"). The server enforces director access; this page
   only reflects it.
   ------------------------------------------------------------------ */
(function () {
  "use strict";
  const { C, esc, fmt, url, render, toast } = window.Czerka;
  const API = window.CzerkaAPI;
  const N = C.network || {}, T = C.boardConsole || {}, D = T.dialog || {}, R = C.dossier || {};
  const $ = id => document.getElementById(id);

  const TABS = [["open", T.tabs?.new], ["approved", T.tabs?.approved], ["declined", T.tabs?.declined]];
  const RANKS = Object.keys(R.ranks || { associate: "Associate" });
  const SELF = "/network/board.html";
  let tab = "open", apps = [], mentors = [], counts = {}, current = null, opener = null, busy = false, dirty = false;

  /* ---------- labels ---------- */
  const divName = id => (C.divisions?.items || []).find(d => d.id === id)?.name
    || String(id || "").split("_").map(w => w ? w[0].toUpperCase() + w.slice(1) : w).join(" ");
  const rankName = r => (R.ranks || {})[r] || r;
  const facName = f => (R.factions || {})[f] || f;
  function tzName(tz) {
    if (!tz) return "—";
    try {
      return new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longGeneric" })
        .formatToParts(new Date()).find(p => p.type === "timeZoneName")?.value || tz;
    } catch { return tz; }
  }
  const dateLabel = iso => iso ? new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(iso)) : "—";
  const initials = n => String(n || "?").split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase();
  const statusTag = s => `<span class="tag ${s === "approved" ? "tag--ok" : s === "declined" ? "tag--muted" : s === "needs_reply" ? "tag--trim" : "tag--danger"}">${esc((T.statuses || {})[s] || s)}</span>`;
  const sub = a => [a.species, ...(a.professions || []).map(p => p.name)].filter(Boolean).join(" · ");

  /* ---------- gate states (sign-in, forbidden, reauth, offline) ---------- */
  function gate(title, body, cta) {
    $("queue").hidden = true;
    $("gate").innerHTML = `<div class="empty bc__gate">
      <svg class="empty__icon" viewBox="0 0 48 48" aria-hidden="true"><rect x="10" y="21" width="28" height="20" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 21v-6a8 8 0 0 1 16 0v6" fill="none" stroke="currentColor" stroke-width="2"/></svg>
      <h2>${esc(title)}</h2><p>${esc(body)}</p>${cta || ""}</div>`;
  }
  const signInCta = label => `<a class="btn btn--primary" href="${esc(API.loginUrl(SELF))}">${esc(label)}</a>`;
  const forbidden = () => gate(T.forbidden || "Directors only", "Your Czerka role doesn't include the board. Ask a director in Discord if that's wrong.",
    `<a class="btn btn--ghost" href="${esc(url("network/dashboard.html"))}">${esc(C.network?.dashboard?.nav?.[0] || "Dashboard")}</a>`);
  function failGate(e) {
    if (e.code === "FORBIDDEN") return forbidden();
    if (e.code === "UNAUTHENTICATED") return gate(N.signin?.heading || "Sign in", N.signin?.body || "", signInCta(N.signin?.cta || "Continue with Discord"));
    if (e.code === "REAUTH_REQUIRED") return gate(T.heading || "Applications", N.reauth || e.message, signInCta(N.signin?.cta || "Sign in again"));
    gate(N.unavailable || "Network unavailable", N.unavailableBody || "",
      N.enabled ? `<button type="button" class="btn btn--primary" id="retry">${esc(N.retry || "Try again")}</button>` : "");
    $("retry")?.addEventListener("click", start);
  }

  /* ---------- queue ---------- */
  function paintTabs() {
    const n = { open: counts.open, approved: counts.approved, declined: counts.declined };
    $("tabs").innerHTML = TABS.map(([k, label]) => `<button type="button" role="tab" class="tab" id="tab-${k}" data-tab="${k}"
      aria-selected="${k === tab}" aria-controls="panel" tabindex="${k === tab ? 0 : -1}">${esc(label)}${n[k] != null ? ` · ${n[k]}` : ""}</button>`).join("");
    $("panel").setAttribute("aria-labelledby", "tab-" + tab);
  }

  function paintQueue() {
    const panel = $("panel");
    panel.setAttribute("aria-busy", "false");
    if (!apps.length) {
      panel.innerHTML = `<div class="empty bc__empty"><h3>${esc(T.empty?.title)}</h3><p>${esc(tab === "open" ? T.empty?.body : "Nothing here yet.")}</p></div>`;
      return;
    }
    const C5 = T.columns || {};
    panel.innerHTML = `<table class="table table--stack bc__table">
      <thead><tr><th scope="col">${esc(C5.applicant)}</th><th scope="col">${esc(C5.division)}</th><th scope="col">${esc(C5.timezone)}</th>
        <th scope="col">${esc(C5.filed)}</th><th scope="col">${esc(C5.status)}</th><th scope="col"><span class="vh">Actions</span></th></tr></thead>
      <tbody>${apps.map(a => `<tr>
        <td><span class="bc__name">${esc(a.applicantName)}</span><span class="bc__sub">${esc(sub(a))}</span></td>
        <td class="bc__body">${esc(divName(a.primaryDivision))}</td>
        <td class="bc__body">${esc(tzName(a.timezone))}</td>
        <td>${esc(dateLabel(a.createdAt))}</td>
        <td>${statusTag(a.status)}${a.decidedBy ? `<span class="bc__sub">${esc(a.decidedBy.displayName)} · ${esc(dateLabel(a.decidedAt))}</span>` : ""}</td>
        <td class="bc__act">${a.status === "new" || a.status === "needs_reply"
          ? `<button type="button" class="btn btn--ghost btn--sm" data-review="${a.id}" aria-label="Review ${esc(a.applicantName)}">Review →</button>` : ""}</td>
      </tr>`).join("")}</tbody></table>`;
  }

  async function loadQueue() {
    $("panel").setAttribute("aria-busy", "true");
    try {
      // shortcut: first 100 only; add paging if the queue ever grows past that.
      const res = await API.get(`/api/board/applications?status=${tab}&pageSize=100`);
      apps = res.data || []; mentors = res.mentors || []; counts = res.counts || {};
      $("queue").hidden = false; $("gate").innerHTML = "";
      paintTabs(); paintQueue();
      $("live").textContent = `${apps.length} ${TABS.find(t => t[0] === tab)[1]}`;
    } catch (e) { failGate(e); }
  }

  $("tabs").addEventListener("click", e => {
    const b = e.target.closest("[data-tab]");
    if (b && b.dataset.tab !== tab) { tab = b.dataset.tab; paintTabs(); $("tab-" + tab).focus(); loadQueue(); }
  });
  $("tabs").addEventListener("keydown", e => {
    const i = TABS.findIndex(t => t[0] === tab);
    const j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
    if (j === undefined) return;
    e.preventDefault();
    tab = TABS[(j + TABS.length) % TABS.length][0];
    paintTabs(); $("tab-" + tab).focus(); loadQueue();
  });
  $("panel").addEventListener("click", e => {
    const b = e.target.closest("[data-review]");
    if (b) openDialog(apps.find(a => a.id === Number(b.dataset.review)), b);
  });

  /* ---------- decision dialog ---------- */
  const dlg = $("dlg");
  const val = id => dlg.querySelector("#" + id);

  // Mirrors decisionMessages() in worker/src/routes/board.js; the server's text is shown after deciding.
  function dmPreview(a, mode) {
    if (mode === "decline") return `Thank you for applying to Czerka Corporation, ${a.applicantName}. The board cannot offer you a contract at this time.`;
    const m = mentors.find(x => x.id === Number(val("f-mentor")?.value));
    return `Welcome to Czerka Corporation, ${a.applicantName}. Your Form CZ-114 was approved: you start as ${rankName(val("f-rank")?.value)}, ${divName(a.primaryDivision)} division.`
      + (m ? ` Your mentor is ${m.displayName}; they will reach out.` : "")
      + ` Sign in at ${location.origin}/network/ to finish your dossier.`;
  }

  function summary(a) {
    const bits = [`${divName(a.primaryDivision)} (primary)`, ...(a.otherDivisions || []).map(divName), facName(a.faction),
      a.timezone ? tzName(a.timezone) : null, a.discordHandle ? `Discord ${a.discordHandle}` : null].filter(Boolean);
    return `<div class="bc-dlg__who"><span class="avatar" aria-hidden="true">${esc(initials(a.applicantName))}</span>
      <div><p class="bc-dlg__name">${esc(a.applicantName)}${a.characterName && a.characterName !== a.applicantName ? ` <span class="bc__sub">as ${esc(a.characterName)}</span>` : ""}</p>
      <p class="bc-dlg__meta">${esc(bits.join(" · "))}</p>
      ${a.about ? `<p class="bc-dlg__about">${esc(a.about)}</p>` : ""}</div></div>`;
  }

  function check(id, label, hint, on, disabled) {
    return `<label class="check bc-dlg__check"><input type="checkbox" id="${id}"${on ? " checked" : ""}${disabled ? " disabled" : ""} aria-describedby="${id}-h">
      <span>${esc(label)}</span><small id="${id}-h">${esc(hint)}</small></label>`;
  }

  function paintDialog(mode, error) {
    const a = current, first = a.applicantName.split(/\s+/)[0];
    const noId = !a.hasDiscordId, noIdHint = "Unavailable: the applicant didn't sign in with Discord when applying.";
    $("dlg-title").textContent = fmt(mode === "decline" ? D.declineTitle : D.approveTitle, { name: a.applicantName });
    const err = error ? `<div class="alert alert--danger bc-dlg__err" role="alert"><span aria-hidden="true">!</span><div><strong>${esc(error)}</strong></div></div>` : "";
    const lead = mentors.find(m => m.primaryDivision === a.primaryDivision);
    const body = mode === "decline" ? `
      <div class="field"><label for="f-note">${esc(D.reason)}</label>
        <textarea class="textarea" id="f-note" maxlength="500"></textarea></div>` : `
      <div class="row2">
        <div class="field"><label for="f-mentor">${esc(D.mentor)}</label>
          <select class="select" id="f-mentor" aria-describedby="f-mentor-h">
            ${mentors.map(m => `<option value="${m.id}"${m === lead ? " selected" : ""}>${esc(m.title || m.displayName)}${m.title ? ` — ${esc(m.displayName)}` : ""}</option>`).join("")}
            <option value=""${lead ? "" : " selected"}>No mentor</option>
          </select><p class="hint" id="f-mentor-h">${esc(D.mentorHint)}</p></div>
        <div class="field"><label for="f-rank">${esc(D.rank)}</label>
          <select class="select" id="f-rank">${RANKS.map(r => `<option value="${r}"${r === "associate" ? " selected" : ""}>${esc(rankName(r))}</option>`).join("")}</select></div>
      </div>
      <div class="bc-dlg__checks">
        ${check("f-roles", fmt(D.grantRoles, { roles: `Member, ${divName(a.primaryDivision)}` }), noId ? noIdHint : D.grantRolesHint, !noId, noId)}
        ${check("f-dossier", D.createDossier, noId ? noIdHint : fmt(D.createDossierHint, { name: first }), !noId, noId)}
        ${check("f-welcome", D.welcome, D.welcomeHint, false, false)}
      </div>`;
    $("dlg-body").innerHTML = err + summary(a) + body + `
      <p class="label bc-dlg__dm-l" id="dm-l">${esc(fmt(D.message, { name: first }))}</p>
      <blockquote class="bc-dlg__dm" id="dm" aria-labelledby="dm-l" aria-live="polite"></blockquote>
      <p class="hint">${esc(D.messageHint)}</p>`;
    val("dm").textContent = dmPreview(a, mode); // after the selects exist
    $("dlg-foot").innerHTML = `<p class="hint">${esc(D.audit)}</p>
      <button type="button" class="btn btn--sm" data-close>${esc(D.cancel)}</button>
      ${mode === "decline"
        ? `<button type="submit" class="btn btn--danger btn--sm" data-decision="decline">${esc(D.confirmDecline)}</button>`
        : `<button type="button" class="btn btn--danger btn--sm" data-mode="decline">${esc(D.decline)}</button>
           <button type="submit" class="btn btn--primary btn--sm" data-decision="approve">${esc(D.approve)}</button>`}`;
    dlg.dataset.view = mode;
    render(dlg);
  }

  function openDialog(a, from) {
    if (!a) return;
    current = a; opener = from; dirty = false;
    paintDialog("approve");
    dlg.showModal();
    val("f-mentor").focus();
  }

  function closeDialog() {
    if (busy) return;
    dlg.close();
  }
  dlg.addEventListener("close", () => {
    if (dirty) loadQueue().then(() => ($("panel").querySelector("[data-review]") || $("tab-" + tab))?.focus());
    else opener?.focus();
    current = null;
  });
  dlg.addEventListener("cancel", e => { e.preventDefault(); closeDialog(); }); // Esc
  dlg.addEventListener("click", e => {
    if (e.target === dlg) return closeDialog(); // backdrop
    if (e.target.closest("[data-close]")) return closeDialog();
    if (e.target.closest("[data-mode]")) { paintDialog("decline"); val("f-note").focus(); }
    const cp = e.target.closest("[data-copy]");
    if (cp) navigator.clipboard?.writeText(val(cp.dataset.copy).textContent).then(() => toast(D.copied), () => toast("Copy failed — select the text instead."));
  });
  dlg.addEventListener("change", e => {
    if (dlg.dataset.view === "approve" && /f-(mentor|rank)/.test(e.target.id)) val("dm").textContent = dmPreview(current, "approve");
  });
  // focus trap (native modal already makes the page inert; this keeps Tab inside the dialog)
  dlg.addEventListener("keydown", e => {
    if (e.key !== "Tab") return;
    const f = [...dlg.querySelectorAll("button:not([disabled]),select,textarea,input:not([disabled])")];
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  $("dlg-form").addEventListener("submit", async e => {
    e.preventDefault();
    if (busy || !current) return;
    const decision = (e.submitter && e.submitter.dataset.decision) || dlg.dataset.view;
    const body = decision === "approve"
      ? { decision, mentorId: val("f-mentor").value ? Number(val("f-mentor").value) : null, startingRank: val("f-rank").value,
          grantRoles: val("f-roles").checked, createDossier: val("f-dossier").checked, welcome: val("f-welcome").checked }
      : { decision, note: val("f-note").value.trim() || null };
    busy = true;
    dlg.querySelectorAll("#dlg-foot button").forEach(b => { b.disabled = true; });
    $("dlg-form").setAttribute("aria-busy", "true");
    try {
      const res = await API.post(`/api/board/applications/${current.id}/decision`, body);
      dirty = true;
      paintResult(res, decision);
    } catch (err) {
      if (err.code === "ALREADY_DECIDED") dirty = true;
      const msg = err.code === "ALREADY_DECIDED" ? D.alreadyDecided
        : err.code === "FORBIDDEN" ? T.forbidden
        : err.code === "REAUTH_REQUIRED" ? N.reauth
        : err.code === "offline" ? N.unavailableBody
        : err.message || "The decision couldn't be saved.";
      // repaint with the error but keep what the director entered
      const ids = decision === "approve" ? ["f-mentor", "f-rank", "f-roles", "f-dossier", "f-welcome"] : ["f-note"];
      const keep = ids.map(id => [id, val(id).type === "checkbox" ? val(id).checked : val(id).value]);
      paintDialog(decision, msg);
      keep.forEach(([id, v]) => { if (typeof v === "boolean") { if (!val(id).disabled) val(id).checked = v; } else val(id).value = v; });
      if (decision === "approve") val("dm").textContent = dmPreview(current, "approve");
      dlg.querySelector(".bc-dlg__err").setAttribute("tabindex", "-1");
      dlg.querySelector(".bc-dlg__err").focus();
    } finally {
      busy = false;
      $("dlg-form").removeAttribute("aria-busy");
    }
  });

  /* ---------- honest result ---------- */
  const DOSSIER = {
    created: ["ok", "Dossier created"], exists: ["ok", "Existing dossier updated"],
    skipped: ["muted", "No dossier created"], failed: ["danger", "Dossier creation failed"]
  };
  const ROLES = {
    granted: ["ok", "Discord roles granted"], partial: ["danger", "Some Discord roles failed (role_grant_failed)"],
    failed: ["danger", "Discord role grant failed (role_grant_failed)"], skipped: ["muted", "No Discord roles granted"]
  };
  const REASON = {
    NO_DISCORD_ID: "the applicant has no linked Discord account", NOT_IN_GUILD: "they're not in the Czerka Discord server",
    DISCORD_ERROR: "Discord or the bot didn't respond; grant the roles by hand", NOT_ALLOWED: "no approvable roles are configured",
    DB_ERROR: "a database error; the decision itself was saved"
  };

  function paintResult(res, decision) {
    const a = res.application || current, first = a.applicantName.split(/\s+/)[0];
    const line = ([kind, text], extra) => `<li class="bc-res__row"><span class="tag tag--${kind}">${kind === "ok" ? "Done" : kind === "danger" ? "Failed" : "Skipped"}</span>
      <span>${esc(text)}${extra ? ` — ${esc(extra)}` : ""}</span></li>`;
    const rows = [line(["ok", `Application ${(T.statuses || {})[a.status] || a.status}`], a.mentor ? `mentor ${a.mentor.title || a.mentor.displayName}` : "")];
    if (decision === "approve") {
      const d = res.dossier || {}, r = res.roleGrant || {};
      rows.push(line(DOSSIER[d.status] || ["muted", d.status], REASON[d.reason] || ""));
      rows.push(line(ROLES[r.status] || ["muted", r.status],
        [r.roles?.length ? `granted: ${r.roles.map(x => x === "member" ? "Member" : divName(x)).join(", ")}` : "", REASON[r.reason] || ""].filter(Boolean).join("; ")));
    }
    const m = res.messages || {};
    $("dlg-title").textContent = decision === "approve" ? `${a.applicantName} approved` : `${a.applicantName} declined`;
    $("dlg-body").innerHTML = summary(a) + `<ul class="bc-res" role="status">${rows.join("")}</ul>`
      + (m.dm ? `<p class="label bc-dlg__dm-l" id="dm-l">${esc(fmt(D.message, { name: first }))}</p>
        <blockquote class="bc-dlg__dm" id="dm-final" aria-labelledby="dm-l">${esc(m.dm)}</blockquote>
        <p class="bc-dlg__copy"><button type="button" class="btn btn--ghost btn--sm" data-copy="dm-final">${esc(D.copy)}</button>
        <span class="hint">${esc(D.messageHint)}</span></p>` : "")
      + (m.welcome ? `<p class="label bc-dlg__dm-l" id="wel-l">#general</p>
        <blockquote class="bc-dlg__dm" id="wel-final" aria-labelledby="wel-l">${esc(m.welcome)}</blockquote>
        <p class="bc-dlg__copy"><button type="button" class="btn btn--ghost btn--sm" data-copy="wel-final">${esc(D.copy)}</button></p>` : "");
    $("dlg-foot").innerHTML = `<p class="hint">${esc(D.audit)}</p><button type="button" class="btn btn--primary btn--sm" data-close>Done</button>`;
    dlg.dataset.view = "result";
    render(dlg);
    $("dlg-foot").querySelector("[data-close]").focus();
  }

  /* ---------- start ---------- */
  async function start() {
    if (!N.enabled || !API) return failGate({ code: "offline" });
    try {
      const me = await API.get("/api/me");
      if (!me || !me.authenticated) return failGate({ code: "UNAUTHENTICATED" });
      if (me.role !== "director") return forbidden();
      $("who").textContent = `${T.signedInAs || "Signed in as"} ${me.member?.title || me.member?.displayName || ""}`;
      await loadQueue();
    } catch (e) { failGate(e); }
  }
  start();
})();
