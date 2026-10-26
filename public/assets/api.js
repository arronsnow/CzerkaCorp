/* ------------------------------------------------------------------
   CzerkaAPI — tiny fetch wrapper for the Czerka Network API (docs/api.md).

     CzerkaAPI.get("/api/me")                       -> parsed JSON
     CzerkaAPI.post("/api/applications", body)      -> parsed JSON | null (204)
     CzerkaAPI.put / .del(path, body?)
     CzerkaAPI.loginUrl("/network/dashboard.html")  -> Discord sign-in URL

   Always sends cookies. Non-GET requests carry X-Czerka-CSRF from the
   cz_csrf cookie (GET /api/me issues it). Failures throw an Error with
   .code: "offline" when the API can't be reached, otherwise the API's
   error code (UNAUTHENTICATED, VALIDATION_ERROR, …) plus .status,
   .details and .retryAfter.
   ------------------------------------------------------------------ */
(function () {
  "use strict";
  const N = (window.CZERKA_DEFAULTS || {}).network || {};
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const base = typeof N.apiBase === "string" ? N.apiBase : (local ? "" : "https://api.czerkacorp.org");

  function csrf() {
    const m = document.cookie.match(/(?:^|;\s*)cz_csrf=([^;]*)/);
    return m ? decodeURIComponent(m[1]) : "";
  }

  function fail(code, status, message, extra) {
    const e = new Error(message || code);
    e.code = code; e.status = status;
    return Object.assign(e, extra);
  }

  async function request(path, { method = "GET", body, signal } = {}) {
    method = method.toUpperCase();
    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (!["GET", "HEAD", "OPTIONS"].includes(method)) headers["X-Czerka-CSRF"] = csrf();

    let res;
    try {
      res = await fetch(base + path, {
        method, headers, signal, credentials: "include",
        body: body === undefined ? undefined : JSON.stringify(body)
      });
    } catch (err) {
      if (err && err.name === "AbortError") throw err;
      throw fail("offline", 0, N.unavailable || "Network unavailable");
    }

    if (res.status === 204) return null;
    let data = null;
    try { data = await res.json(); } catch { /* non-JSON body (e.g. static 404) */ }
    if (res.ok) return data;

    const e = (data && data.error) || {};
    // A non-JSON 404/5xx means we reached a host that isn't the API (e.g. static dev server).
    const code = e.code || (data ? (res.status >= 500 ? "INTERNAL" : "HTTP_" + res.status) : "offline");
    throw fail(code, res.status, e.message || res.statusText, {
      details: e.details, retryAfter: Number(res.headers.get("Retry-After")) || undefined
    });
  }

  window.CzerkaAPI = {
    base,
    request,
    get: (path, opts) => request(path, { ...opts, method: "GET" }),
    post: (path, body, opts) => request(path, { ...opts, method: "POST", body }),
    put: (path, body, opts) => request(path, { ...opts, method: "PUT", body }),
    del: (path, body, opts) => request(path, { ...opts, method: "DELETE", body }),
    loginUrl: (next = "/network/dashboard.html") => base + "/api/auth/login?next=" + encodeURIComponent(next)
  };
})();
