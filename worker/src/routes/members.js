// Members, dossiers, characters, privacy, directory (docs/api.md "Members").
// Stub: every route returns 501 until implemented. Contract for handlers:
//   handler(request, env, ctx, viewer, params) -> Response
//   viewer = { member: raw members row | null, role, sessionId | null }; params = path params (strings).
//   index.js already enforced `role` (incl. 24 h freshness for lead/director), CSRF and the body-size header.
//   Use readJson/json/noContent/HttpError/parsePage from ../lib/http.js; requireRole(viewer, min) from ../auth.js for extra checks.

import { errorResponse } from "../lib/http.js";

const notImplemented = () => errorResponse(501, "NOT_IMPLEMENTED", "Not implemented yet.");

export const routes = [
  { method: "GET", path: "/api/me", role: "anonymous", handler: notImplemented },
  { method: "DELETE", path: "/api/me", role: "guest", handler: notImplemented },
  { method: "GET", path: "/api/me/dossier", role: "guest", handler: notImplemented },
  { method: "PUT", path: "/api/me/dossier", role: "guest", handler: notImplemented },
  { method: "GET", path: "/api/me/characters", role: "guest", handler: notImplemented },
  { method: "POST", path: "/api/me/characters", role: "guest", handler: notImplemented },
  { method: "PUT", path: "/api/me/characters/:id", role: "guest", handler: notImplemented },
  { method: "DELETE", path: "/api/me/characters/:id", role: "guest", handler: notImplemented },
  { method: "PUT", path: "/api/me/privacy", role: "guest", handler: notImplemented },
  { method: "GET", path: "/api/directory", role: "anonymous", handler: notImplemented },
  { method: "GET", path: "/api/dossiers/:id", role: "anonymous", handler: notImplemented },
];
