// Applications, board queue and decisions, Discord role grant (docs/api.md "Board").
// Stub: every route returns 501 until implemented. Contract for handlers:
//   handler(request, env, ctx, viewer, params) -> Response
//   viewer = { member: raw members row | null, role, sessionId | null }; params = path params (strings).
//   index.js already enforced `role` (incl. 24 h freshness for lead/director), CSRF and the body-size header.
//   Use readJson/json/noContent/HttpError/parsePage from ../lib/http.js; requireRole(viewer, min) from ../auth.js for extra checks.

import { errorResponse } from "../lib/http.js";

const notImplemented = () => errorResponse(501, "NOT_IMPLEMENTED", "Not implemented yet.");

export const routes = [
  { method: "POST", path: "/api/applications", role: "anonymous", handler: notImplemented },
  { method: "GET", path: "/api/board/applications", role: "director", handler: notImplemented },
  { method: "POST", path: "/api/board/applications/:id/decision", role: "director", handler: notImplemented },
];
