/* ------------------------------------------------------------------
   enlist.html — Form CZ-114, four steps.
   Sends POST /api/applications (docs/api.md). The forum route (generate
   text, copy, open the forum) is always one click away and opens on its
   own when the API can't take the application.
   ------------------------------------------------------------------ */
(function enlist(){
  "use strict";
  const { C, esc, fmt, toast } = window.Czerka;
  const P = C.enlist?.page || {}, F = P.fields || {}, E = P.errors || {};
  const DIVS = C.divisions?.items || [];
  const $ = id => document.getElementById(id);
  const form = $("cz114"), sections = [...form.querySelectorAll(".enl__step")];
  const KEY = "czerka-cz114-draft";
  const LAST = sections.length - 1;
  let step = 0;

  /* ---------- notes ---------- */
  $("notes").innerHTML = (C.enlist?.notes || []).map(n =>
    `<div class="aside-note"><strong>${esc(n.title)}</strong><p>${esc(n.body)}</p></div>`).join("");

  /* ---------- options: chips are native radios/checkboxes inside labels ---------- */
  const chip = (type, name, value, label) =>
    `<label class="chip"><input class="vh" type="${type}" name="${name}" value="${esc(value)}"><span>${esc(label)}</span></label>`;
  form.querySelectorAll("[data-options]").forEach(box => {
    const name = box.dataset.name || box.dataset.options;
    box.innerHTML = (P[box.dataset.options] || []).map(o => chip(box.dataset.type, name, o.value, o.label)).join("");
  });

  $("divs").innerHTML = DIVS.map((d, i) => `
    <label class="dcard">
      <input class="vh" type="radio" name="primaryDivision" value="${esc(d.id)}" aria-describedby="dd-${esc(d.id)}">
      <span class="dcard__code" aria-hidden="true">DIV-${String(i + 1).padStart(2, "0")}</span>
      <span class="dcard__tag" aria-hidden="true"></span>
      <span class="dcard__name">${esc(d.name)}</span>
      <span class="dcard__desc" id="dd-${esc(d.id)}">${esc(d.short || d.desc)}</span>
    </label>`).join("");
  $("others").innerHTML = DIVS.map(d => chip("checkbox", "otherDivisions", d.id, d.name)).join("");

  /* ---------- time zones: the visitor's own zone first, marked detected ---------- */
  const here = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { return ""; } })();
  const zones = (() => { try { return Intl.supportedValuesOf("timeZone"); } catch { return []; } })();
  const tzLabel = z => z.replace(/_/g, " ").replace(/\//g, " / ");
  $("f-timezone").innerHTML = `<option value="">—</option>` +
    (here ? `<option value="${esc(here)}">${esc(tzLabel(here))} · ${esc(P.detected)}</option>` : "") +
    zones.filter(z => z !== here).map(z => `<option value="${esc(z)}">${esc(tzLabel(z))}</option>`).join("");
  $("f-timezone").value = here;

  /* ---------- progress indicator ---------- */
  const STEPS = P.steps || [];
  $("steps").innerHTML = STEPS.map((s, i) => `
    <li><button type="button" class="enl__si" data-go="${i}">
      <span class="enl__sn" aria-hidden="true">${i + 1}</span><span class="enl__sl">${esc(s.label)}</span><span class="vh enl__ss"></span>
    </button></li>`).join("");
  const stepBtns = [...$("steps").querySelectorAll("button")];

  /* ---------- reading the form ---------- */
  const val = name => (form.elements[name]?.value || "").trim();
  const all = name => [...form.querySelectorAll(`[name="${name}"]:checked`)].map(i => i.value);
  const labelOf = (list, v) => (list || []).find(o => o.value === v)?.label || v;
  const divName = id => DIVS.find(d => d.id === id)?.name || id;

  function payload() {
    const primary = val("primaryDivision");
    const prof = val("profession");
    return {
      applicantName: val("characterName"),
      discordHandle: val("discordHandle") || null,
      characterName: val("characterName"),
      species: val("species") || null,
      professions: prof ? [{ name: prof, tier: null, note: null }] : [],
      faction: val("faction"),
      game: "swg", server: "restoration",
      primaryDivision: primary,
      otherDivisions: all("otherDivisions").filter(d => d !== primary),
      availability: all("availability"),
      experience: val("experience"),
      timezone: val("timezone") || null,
      about: val("about") || null,
      website: form.elements.website.value
    };
  }

  /* ---------- validation: field -> step, required list ---------- */
  const STEP_OF = { characterName: 0, applicantName: 0, discordHandle: 0, experience: 0,
    species: 1, professions: 1, faction: 1, timezone: 1,
    primaryDivision: 2, otherDivisions: 2, availability: 2, about: 3 };
  const REQUIRED = { 0: ["characterName", "experience"], 1: ["faction"], 2: ["primaryDivision"], 3: [] };
  const fieldLabel = k => ({ characterName: F.characterName, applicantName: F.characterName, professions: F.profession }[k] || F[k] || k);
  const reasonText = (k, r) => `${fieldLabel(k)}: ${({ required: "required", too_long: "too long", invalid: "not a valid choice", not_allowed: "not allowed" }[r] || r)}.`;

  function clearErrors() {
    form.querySelectorAll(".field--error").forEach(f => f.classList.remove("field--error"));
    form.querySelectorAll(".field__err").forEach(e => e.remove());
    form.querySelectorAll("[aria-invalid]").forEach(t => {
      t.removeAttribute("aria-invalid");
      const v = (t.getAttribute("aria-describedby") || "").split(" ").filter(x => x && !x.startsWith("err-")).join(" ");
      v ? t.setAttribute("aria-describedby", v) : t.removeAttribute("aria-describedby");
    });
    $("err-summary").textContent = "";
  }
  function markError(key, text) {
    const box = form.querySelector(`[data-field="${key === "applicantName" ? "characterName" : key}"]`);
    if (!box) return null;
    box.classList.add("field--error");
    const p = document.createElement("p");
    p.className = "field__err"; p.id = "err-" + key; p.textContent = text;
    box.appendChild(p);
    const ctl = box.querySelector("input,select,textarea");
    const targets = box.tagName === "FIELDSET" ? box.querySelectorAll("input") : [ctl];
    targets.forEach(t => { t.setAttribute("aria-invalid", "true"); t.setAttribute("aria-describedby", [t.getAttribute("aria-describedby"), p.id].filter(Boolean).join(" ")); });
    return ctl;
  }
  function showErrors(errs) {
    clearErrors();
    const keys = Object.keys(errs);
    if (!keys.length) return true;
    const first = keys.map(k => markError(k, errs[k])).find(Boolean);
    $("err-summary").textContent = `${E.VALIDATION_ERROR || "Some fields need attention."} ${keys.map(k => errs[k]).join(" ")}`;
    first && first.focus();
    return false;
  }
  function errorsFor(s) {
    const p = payload(), errs = {};
    (REQUIRED[s] || []).forEach(k => { if (!p[k]) errs[k] = `${fieldLabel(k)} is ${(P.required || "required").toLowerCase()}.`; });
    return errs;
  }

  /* ---------- steps ---------- */
  let reached = 0;
  function show(s, focus = true) {
    step = s; reached = Math.max(reached, s);
    sections.forEach((sec, i) => { sec.hidden = i !== s; });
    stepBtns.forEach((b, i) => {
      const li = b.parentElement;
      li.classList.toggle("is-done", i < s);
      li.classList.toggle("is-on", i === s);
      i === s ? b.setAttribute("aria-current", "step") : b.removeAttribute("aria-current");
      b.querySelector(".enl__ss").textContent = i < s ? " (complete)" : "";
      b.disabled = i > reached;
    });
    $("step-count").textContent = `Step ${s + 1} of ${STEPS.length}: ${STEPS[s]?.label || ""}`;
    $("back").style.visibility = s === 0 ? "hidden" : "";
    $("next-label").textContent = s === LAST ? P.submit : s === LAST - 1 ? P.toReview : P.next;
    if (s === LAST) paintReview();
    if (focus) $("h-" + s).focus();
    save();
  }
  function goTo(target) {
    for (let s = 0; s < target; s++) {
      const errs = errorsFor(s);
      if (Object.keys(errs).length) { if (s !== step) show(s, false); showErrors(errs); return; }
    }
    clearErrors(); show(target);
  }
  stepBtns.forEach(b => b.addEventListener("click", () => goTo(+b.dataset.go)));
  $("back").addEventListener("click", () => { clearErrors(); show(Math.max(0, step - 1)); });

  /* ---------- division cards: primary / also tags ---------- */
  function paintDivs() {
    const p = payload();
    form.querySelectorAll(".dcard").forEach(card => {
      const id = card.querySelector("input").value;
      const tag = id === p.primaryDivision ? P.primaryTag : p.otherDivisions.includes(id) ? P.alsoTag : "";
      card.querySelector(".dcard__tag").textContent = tag || "";
      card.classList.toggle("is-also", tag === P.alsoTag);
    });
    // you can't also-pick your primary
    form.querySelectorAll('[name="otherDivisions"]').forEach(cb => {
      const isPrimary = cb.value === p.primaryDivision;
      if (isPrimary) cb.checked = false;
      cb.disabled = isPrimary;
    });
  }

  /* ---------- review ---------- */
  function paintReview() {
    const p = payload(), dash = "—";
    const rows = [
      [F.characterName, p.characterName, 0], [F.discordHandle, p.discordHandle, 0], [F.experience, labelOf(P.experience, p.experience), 0],
      [F.species, p.species, 1], [F.profession, p.professions[0]?.name, 1], [F.faction, labelOf(P.factions, p.faction), 1], [F.timezone, p.timezone && tzLabel(p.timezone), 1],
      [F.primaryDivision, p.primaryDivision && divName(p.primaryDivision), 2], [F.otherDivisions, p.otherDivisions.map(divName).join(", "), 2],
      [F.availability, p.availability.map(v => labelOf(P.availability, v)).join(", "), 2]
    ];
    $("review").innerHTML = rows.map(([k, v, s]) => `
      <div class="enl__rv"><dt>${esc(k)}</dt><dd>${esc(v || dash)}</dd>
      <dd class="enl__rv-edit"><button type="button" class="enl__link" data-go="${s}">Edit<span class="vh"> ${esc(k)}</span></button></dd></div>`).join("");
  }
  $("review").addEventListener("click", e => { const b = e.target.closest("[data-go]"); if (b) { clearErrors(); show(+b.dataset.go); } });

  /* ---------- draft: saved on this device, restorable and clearable ---------- */
  const store = {
    get() { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } },
    set(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); return true; } catch { return false; } },
    del() { try { localStorage.removeItem(KEY); } catch {} }
  };
  const FIELDS = ["characterName", "discordHandle", "experience", "species", "profession", "faction", "timezone", "primaryDivision", "otherDivisions", "availability", "about"];
  function snapshot() {
    const o = { step, reached };
    FIELDS.forEach(n => {
      const els = form.querySelectorAll(`[name="${n}"]`);
      o[n] = els[0]?.type === "checkbox" ? all(n) : els[0]?.type === "radio" ? (form.querySelector(`[name="${n}"]:checked`)?.value || "") : val(n);
    });
    return o;
  }
  const hasContent = o => FIELDS.some(n => n !== "timezone" && (Array.isArray(o[n]) ? o[n].length : o[n]));
  function paintDraft(saved) {
    $("draft-state").innerHTML = saved ? ` · ${esc(P.draftSaved)} · <button type="button" class="enl__link" id="clear">Clear draft</button>` : "";
  }
  function save() {
    const o = snapshot();
    if (!hasContent(o)) { store.del(); paintDraft(false); return; }
    paintDraft(store.set(o));
  }
  function restore(o) {
    FIELDS.forEach(n => {
      const v = o[n];
      form.querySelectorAll(`[name="${n}"]`).forEach(el => {
        if (el.type === "checkbox") el.checked = Array.isArray(v) && v.includes(el.value);
        else if (el.type === "radio") el.checked = el.value === v;
        else if (typeof v === "string" && (el.tagName !== "SELECT" || [...el.options].some(op => op.value === v))) el.value = v;
      });
    });
  }
  form.addEventListener("input", () => { paintDivs(); save(); });
  form.addEventListener("change", () => { paintDivs(); save(); });
  $("draft-state").addEventListener("click", e => {
    if (e.target.id !== "clear") return;
    store.del(); form.reset(); $("f-timezone").value = here;
    clearErrors(); paintDivs(); reached = 0; show(0); paintDraft(false);
    $("fallback").hidden = true;
    toast(P.draftCleared);
  });

  /* ---------- forum route (same text format as the homepage generator) ---------- */
  function build() {
    const p = payload(), d = v => v || "—";
    return [
      "CZERKA CORPORATION — FORM CZ-114",
      "————————————————————————————",
      "Character:  " + d(p.characterName),
      "Discord:    " + d(p.discordHandle),
      "Species:    " + d(p.species),
      "Profession: " + d(p.professions[0]?.name),
      "Division:   " + d(p.primaryDivision && divName(p.primaryDivision)),
      "Also:       " + d(p.otherDivisions.map(divName).join(", ")),
      "Faction:    " + d(p.faction && labelOf(P.factions, p.faction)),
      "Time zone:  " + d(p.timezone),
      "Online:     " + d(p.availability.map(v => labelOf(P.availability, v)).join(", ")),
      "Experience: " + d(p.experience && labelOf(P.experience, p.experience)),
      "", "Notes:", d(p.about), "", "Submitted for review."
    ].join("\n");
  }
  function openFallback(message) {
    $("out").textContent = build();
    $("fallback").hidden = false;
    $("msg").textContent = message || "Ready. Copy it, then paste it into a new thread on the forum.";
  }
  $("gen").addEventListener("click", () => { openFallback(); $("out").focus(); });
  $("copy").addEventListener("click", async () => {
    const msg = $("msg"), text = $("out").textContent;
    try { await navigator.clipboard.writeText(text); msg.textContent = "Copied. Paste it into the recruitment board."; }
    catch {
      const ta = document.createElement("textarea"); ta.value = text;
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); msg.textContent = "Copied."; }
      catch { msg.textContent = "Copy failed — select the text above manually."; }
      ta.remove();
    }
  });

  /* ---------- submit / continue ---------- */
  let sending = false;
  form.addEventListener("submit", async e => {
    e.preventDefault();
    if (step < LAST) return goTo(step + 1);
    for (let s = 0; s < LAST; s++) if (Object.keys(errorsFor(s)).length) return goTo(LAST);
    if (sending) return;

    const btn = $("next"), body = payload();
    sending = true; btn.disabled = true; $("next-label").textContent = P.sending;
    try {
      // network.enabled is false until the Worker is deployed: don't fire a request we know will fail
      if (!C.network?.enabled || !window.CzerkaAPI) throw Object.assign(new Error("offline"), { code: "offline" });
      const res = await window.CzerkaAPI.post("/api/applications", body);
      store.del();
      $("apply").hidden = true; $("fallback").hidden = true; paintDraft(false);
      $("done-body").textContent = fmt(P.success?.body, { ref: "CZ-114-" + String(res?.id ?? "").padStart(4, "0") });
      $("done").hidden = false; $("done-h").focus();
      const st = $("stamp"); st.classList.remove("is-on"); void st.offsetWidth; st.classList.add("is-on");
    } catch (err) {
      const code = err?.code;
      if (code === "VALIDATION_ERROR" && err.details) {
        const errs = Object.fromEntries(Object.entries(err.details).map(([k, r]) => [k, reasonText(k, r)]));
        const s = Math.min(...Object.keys(errs).map(k => STEP_OF[k] ?? LAST));
        show(s, false); showErrors(errs);
      } else {
        const text = code === "offline" ? E.offline : code === "RATE_LIMITED" || err?.status === 429 ? E.RATE_LIMITED : E[code] || E.generic;
        $("err-summary").textContent = text;
        if (code !== "APPLICATION_OPEN") openFallback(text);
      }
    } finally {
      sending = false; btn.disabled = false;
      if (step === LAST) $("next-label").textContent = P.submit;
    }
  });

  /* ---------- start: restore a draft if there is one ---------- */
  const draft = store.get();
  if (draft && typeof draft === "object") {
    restore(draft);
    reached = Math.min(LAST, Math.max(0, draft.reached | 0));
    paintDivs();
    show(Math.min(reached, Math.max(0, draft.step | 0)), false);
  } else { paintDivs(); show(0, false); }
})();
