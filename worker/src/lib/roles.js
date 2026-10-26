// Role ladder (ARCHITECTURE.md §4). requireRole(x) admits x and everything above it.

export const ROLES = ["anonymous", "guest", "applicant", "member", "lead", "director"];

export function roleAtLeast(role, min) {
  const r = ROLES.indexOf(role), m = ROLES.indexOf(min);
  return r >= 0 && m >= 0 && r >= m;
}

const ids = (v) => String(v || "").split(",").map((s) => s.trim()).filter(Boolean);

// Discord guild role ids → app role; the highest matching role wins. Not in guild (null) → guest.
export function mapDiscordRoles(roleIds, env) {
  if (!Array.isArray(roleIds)) return "guest";
  const have = new Set(roleIds.map(String));
  for (const [role, key] of [["director", "DISCORD_ROLE_DIRECTOR"], ["lead", "DISCORD_ROLE_LEAD"],
    ["member", "DISCORD_ROLE_MEMBER"], ["applicant", "DISCORD_ROLE_APPLICANT"]]) {
    if (ids(env[key]).some((id) => have.has(id))) return role;
  }
  return "guest";
}
