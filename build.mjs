// Builds the static site into dist/. Runs on Vercel and locally: node scripts/build.mjs
import { cpSync, mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
const out = "dist";
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync("src", out, { recursive: true });
cpSync("public", out, { recursive: true });

const url = (process.env.SUPABASE_URL || "").trim();
const key = (process.env.SUPABASE_ANON_KEY || "").trim();

function jwtRole(token) {
  try { return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).role; } catch { return null; }
}
if (url || key) {
  if (!url || !key) throw new Error("Set both SUPABASE_URL and SUPABASE_ANON_KEY, or neither.");
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)\/?$/i.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)/.test(url))
    throw new Error("SUPABASE_URL does not look like https://<project>.supabase.co");
  if (jwtRole(key) === "service_role" || key.startsWith("sb_secret_"))
    throw new Error("SUPABASE_ANON_KEY holds a SECRET (service role) key. Use the public anon/publishable key only. Build stopped.");
}
const cfg = url && key ? { url: url.replace(/\/$/, ""), anonKey: key } : null;
writeFileSync(`${out}/config.js`, `window.RC_CONFIG=${JSON.stringify(cfg)};window.__PWA=true;\n`);
if (!cfg) console.warn("Note: SUPABASE_URL / SUPABASE_ANON_KEY not set. Building WITHOUT cloud sync (data stays on each device).");

const build = (process.env.VERCEL_GIT_COMMIT_SHA || Date.now().toString(36)).slice(0, 10);
const sw = readFileSync(`${out}/sw.js`, "utf8").replace("__BUILD__", build);
writeFileSync(`${out}/sw.js`, sw);
console.log(`Built dist/ (build ${build}, cloud sync ${cfg ? "ON" : "OFF"}).`);
