// Ops + signups, notices, service records, member orders (docs/api.md "Operations").
// Stub: every route returns 501 until implemented. Contract for handlers:
//   handler(request, env, ctx, viewer, params) -> Response
//   viewer = { member: raw members row | null, role, sessionId | null }; params = path params (strings).
//   index.js already enforced `role` (incl. 24 h freshness for lead/director), CSRF and the body-size header.
//   Use readJson/json/noContent/HttpError/parsePage from ../lib/http.js; requireRole(viewer, min) from ../auth.js for extra checks.

import { errorResponse } from "../lib/http.js";

const notImplemented = () => errorResponse(501, "NOT_IMPLEMENTED", "Not implemented yet.");

export const routes = [
  { method: "GET", path: "/api/ops", role: "anonymous", handler: notImplemented },
  { method: "POST", path: "/api/ops/:id/signup", role: "member", handler: notImplemented },
  { method: "DELETE", path: "/api/ops/:id/signup", role: "member", handler: notImplemented },
  { method: "GET", path: "/api/notices", role: "anonymous", handler: notImplemented },
  { method: "POST", path: "/api/notices/seen", role: "guest", handler: notImplemented },
  { method: "POST", path: "/api/notices", role: "lead", handler: notImplemented },
  { method: "GET", path: "/api/me/service-record", role: "guest", handler: notImplemented },
  { method: "POST", path: "/api/members/:id/service-records", role: "lead", handler: notImplemented },
  { method: "GET", path: "/api/orders", role: "member", handler: notImplemented },
  { method: "POST", path: "/api/orders", role: "member", handler: notImplemented },
  { method: "POST", path: "/api/orders/:id/claim", role: "member", handler: notImplemented },
  { method: "PUT", path: "/api/orders/:id", role: "member", handler: notImplemented },
];
