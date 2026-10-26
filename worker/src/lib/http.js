// HTTP helpers shared by every route module: JSON responses, the error envelope,
// body parsing with the 16 KB cap, pagination and cookies.

export const MAX_BODY_BYTES = 16 * 1024;

// Throw from any handler; index.js turns it into { error: { code, message, details? } }.
export class HttpError extends Error {
  constructor(status, code, message, details, headers) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.headers = headers;
  }
}

export function json(data, status = 200, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}

export function noContent() {
  return new Response(null, { status: 204 });
}

export function errorResponse(status, code, message, details, headers) {
  const error = { code, message };
  if (details !== undefined) error.details = details;
  return json({ error }, status, headers);
}

// Parse a JSON object body. 413 over 16 KB, 400 on malformed JSON or a non-object.
export async function readJson(request) {
  const tooLarge = () => new HttpError(413, "TOO_LARGE", "Request body exceeds 16 KB.");
  // Count bytes while streaming and cancel past the cap, so an oversized body is never fully buffered.
  const chunks = [];
  let size = 0;
  if (request.body) {
    const reader = request.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => {});
        throw tooLarge();
      }
      chunks.push(value);
    }
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { bytes.set(c, at); at += c.byteLength; }
  const text = new TextDecoder().decode(bytes);
  let body;
  try { body = JSON.parse(text); } catch {
    throw new HttpError(400, "BAD_REQUEST", "Malformed JSON.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "BAD_REQUEST", "Body must be a JSON object.");
  }
  return body;
}

// ?page&pageSize per docs/api.md: page ≥ 1 (default 1), pageSize 1–100 (default 24).
export function parsePage(url) {
  const num = (name, def, max) => {
    const raw = url.searchParams.get(name);
    if (raw === null || raw === "") return def;
    if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > max) {
      throw new HttpError(400, "BAD_REQUEST", `Invalid ${name}.`);
    }
    return Number(raw);
  };
  const page = num("page", 1, 100000);
  const pageSize = num("pageSize", 24, 100);
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export function pagination(page, pageSize, totalItems) {
  return { page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) };
}

// ISO-8601 UTC without milliseconds — the format every D1 timestamp column uses.
export function isoNow(offsetMs = 0) {
  return new Date(Date.now() + offsetMs).toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function parseCookies(header) {
  const out = {};
  for (const part of (header || "").split(";")) {
    const i = part.indexOf("=");
    if (i < 1) continue;
    const name = part.slice(0, i).trim();
    if (name && !(name in out)) out[name] = part.slice(i + 1).trim();
  }
  return out;
}

export function isLocalHost(hostname) {
  return hostname === "localhost" || hostname === "127.0.0.1";
}

// Cookie Domain: .czerkacorp.org in production so czerkacorp.org pages send it to api.czerkacorp.org; host-only elsewhere.
export function cookieDomain(hostname) {
  return hostname === "czerkacorp.org" || hostname.endsWith(".czerkacorp.org") ? ".czerkacorp.org" : null;
}

export function serializeCookie(name, value, { hostname, maxAge, httpOnly = true, path = "/", domain = true } = {}) {
  let c = `${name}=${value}; Path=${path}; Secure; SameSite=Lax`;
  if (maxAge !== undefined) c += `; Max-Age=${maxAge}`;
  if (httpOnly) c += "; HttpOnly";
  const d = domain && hostname ? cookieDomain(hostname) : null;
  if (d) c += `; Domain=${d}`;
  return c;
}
