// One-command local stack: local D1 migrations + dev seed, then `wrangler dev` serving
// public/ and /api/* from http://localhost:8788. Works on Windows and Linux (no shell).
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
// bin/ is not in wrangler's "exports", so locate it next to package.json (which is exported).
const WRANGLER = join(dirname(createRequire(import.meta.url).resolve("wrangler/package.json")), "bin", "wrangler.js");
const env = { ...process.env, CI: "1" }; // CI=1: wrangler skips its interactive confirm prompts

function wrangler(args, opts = {}) {
  const r = spawnSync(process.execPath, [WRANGLER, ...args], { cwd: ROOT, env, encoding: "utf8", stdio: opts.capture ? "pipe" : "inherit" });
  if (r.status !== 0) {
    if (opts.capture) process.stderr.write(r.stdout + r.stderr);
    console.error(`\nwrangler ${args.join(" ")} failed (exit ${r.status}).`);
    process.exit(r.status || 1);
  }
  return r.stdout;
}

// .dev.vars is gitignored; create it from the example with dev login on and a fresh local pepper.
const vars = new URL("../.dev.vars", import.meta.url);
if (!existsSync(vars)) {
  const example = readFileSync(new URL("../.dev.vars.example", import.meta.url), "utf8");
  writeFileSync(vars, example.replace(/^SESSION_PEPPER=.*$/m, `SESSION_PEPPER=${randomBytes(48).toString("base64")}`));
  console.log("Created .dev.vars from .dev.vars.example (DEV_AUTH=1, placeholder Discord values).");
}

wrangler(["d1", "migrations", "apply", "czerka", "--local"]);

const out = wrangler(["d1", "execute", "czerka", "--local", "--json", "--command", "SELECT COUNT(*) AS n FROM members"], { capture: true });
if (JSON.parse(out)[0].results[0].n === 0) {
  console.log("Local D1 is empty: loading worker/seed.dev.sql");
  wrangler(["d1", "execute", "czerka", "--local", "--file", "worker/seed.dev.sql"]);
}

const dev = spawn(process.execPath, [WRANGLER, "dev", "--port", "8788", ...process.argv.slice(2)], { cwd: ROOT, stdio: "inherit" });
dev.on("exit", (code) => process.exit(code ?? 0));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => dev.kill(sig));
