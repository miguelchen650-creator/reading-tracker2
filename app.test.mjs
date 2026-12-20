import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, rmSync } from "node:fs";
import vm from "node:vm";
import { JSDOM } from "jsdom";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const build = (env) => execFileSync(process.execPath, ["scripts/build.mjs"], { env: { ...process.env, SUPABASE_URL: "", SUPABASE_ANON_KEY: "", ...env }, stdio: "pipe" });

// ---------- minimal Supabase mock (auth + PostgREST subset) ----------
function mockSupabase() {
  const users = {}, rows = {}; let n = 0;
  const sess = (u) => ({ access_token: `t_${u.id}_${++n}`, refresh_token: `r_${u.id}`, expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: u.id, email: u.email } });
  const server = createServer(async (req, res) => {
    let body = ""; for await (const c of req) body += c;
    const j = body ? JSON.parse(body) : {}; const url = new URL(req.url, "http://x");
    const send = (s, o) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
    if (url.pathname === "/auth/v1/signup") { if (users[j.email]) return send(422, { msg: "User already registered" }); const u = (users[j.email] = { id: "u" + Object.keys(users).length, email: j.email, pw: j.password }); return send(200, sess(u)); }
    if (url.pathname === "/auth/v1/token") {
      if (url.searchParams.get("grant_type") === "password") { const u = users[j.email]; if (!u || u.pw !== j.password) return send(400, { error_description: "Invalid login credentials" }); return send(200, sess(u)); }
      const u = Object.values(users).find((x) => "r_" + x.id === j.refresh_token); return u ? send(200, sess(u)) : send(400, {});
    }
    if (url.pathname === "/rest/v1/reading_state") {
      const m = /^Bearer t_(u\d+)_/.exec(req.headers.authorization || ""); if (!m) return send(401, { message: "JWT required" });
      const uid = m[1];
      if (req.method === "GET") return send(200, rows[uid] ? [rows[uid]] : []);
      if (req.method === "POST") { if (rows[uid]) return send(409, {}); rows[uid] = { data: j.data, version: j.version, updated_at: new Date().toISOString() }; return send(201, [rows[uid]]); }
      if (req.method === "PATCH") { const want = Number(url.searchParams.get("version").replace("eq.", "")); if (rows[uid] && rows[uid].version === want) { rows[uid] = { ...rows[uid], ...j }; return send(200, [rows[uid]]); } return send(200, []); }
    }
    send(404, {});
  });
  return new Promise((ok) => server.listen(0, () => ok({ server, rows, url: `http://127.0.0.1:${server.address().port}` })));
}

function device(cfg, local) {
  let html = readFileSync("dist/index.html", "utf8").replace('<script src="config.js"></script>', `<script>window.RC_CONFIG=${JSON.stringify(cfg)};window.__PWA=false</script>`);
  const state = { online: true };
  const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://app.test/", pretendToBeVisual: true, beforeParse(w) {
    w.scrollTo = () => {}; w.fetch = (...a) => fetch(...a);
    Object.defineProperty(w.navigator, "onLine", { get: () => state.online });
    if (local) w.localStorage.setItem("rc2", JSON.stringify(local));
  } });
  const w = dom.window;
  return { w, $: (s) => w.document.querySelector(s), $$: (s) => [...w.document.querySelectorAll(s)], state, close: () => w.close() };
}

test("build: no secrets, config injected, service_role key refused", () => {
  assert.throws(() => build({ SUPABASE_URL: "https://abc.supabase.co", SUPABASE_ANON_KEY: "x." + Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url") + ".y" }));
  assert.throws(() => build({ SUPABASE_URL: "https://abc.supabase.co", SUPABASE_ANON_KEY: "sb_secret_abc" }));
  assert.throws(() => build({ SUPABASE_URL: "https://abc.supabase.co" }));
  build({ SUPABASE_URL: "https://abc.supabase.co", SUPABASE_ANON_KEY: "x." + Buffer.from(JSON.stringify({ role: "anon" })).toString("base64url") + ".y" });
  assert.match(readFileSync("dist/config.js", "utf8"), /abc\.supabase\.co/);
  build({});
  assert.match(readFileSync("dist/config.js", "utf8"), /RC_CONFIG=null/);
  assert.doesNotMatch(readFileSync("dist/sw.js", "utf8"), /__BUILD__/);
});

test("PWA files: manifest, icons, fonts exist and are valid", () => {
  build({});
  const m = JSON.parse(readFileSync("dist/manifest.webmanifest", "utf8"));
  assert.equal(m.display, "standalone"); assert.ok(m.name && m.short_name && m.theme_color && m.start_url);
  for (const i of m.icons) assert.ok(existsSync("dist/" + i.src), i.src);
  assert.ok(m.icons.some((i) => i.sizes === "192x192") && m.icons.some((i) => i.sizes === "512x512") && m.icons.some((i) => i.purpose === "maskable"));
  const html = readFileSync("dist/index.html", "utf8");
  for (const t of ['rel="manifest"', 'rel="apple-touch-icon"', 'name="theme-color"', "viewport-fit=cover", "fonts/fonts.css"]) assert.ok(html.includes(t), t);
  assert.ok(existsSync("dist/fonts/jost-latin-wght-normal.woff2"));
  const png = readFileSync("dist/icons/icon-512.png"); assert.equal(png.readUInt32BE(16), 512);
});

test("service worker: precaches shell, serves offline, never touches cross-origin", async () => {
  build({});
  const store = new Map(), listeners = {}; let online = true;
  const cache = { addAll: async (l) => l.forEach((k) => store.set(k, new Response("x"))), put: async (r, res) => store.set(new URL(r.url).pathname.slice(1) || "index.html", res), match: async (r) => store.get(typeof r === "string" ? r : new URL(r.url).pathname.slice(1) || "index.html") };
  const ctx = { self: { location: new URL("https://app.test/sw.js"), addEventListener: (t, f) => (listeners[t] = f), skipWaiting: async () => {}, clients: { claim: async () => {} } }, caches: { open: async () => cache, keys: async () => [], delete: async () => true }, fetch: async () => { if (!online) throw new Error("offline"); return new Response("net"); }, Response, URL };
  vm.runInNewContext(readFileSync("dist/sw.js", "utf8"), ctx);
  let p; listeners.install({ waitUntil: (x) => (p = x) }); await p;
  assert.ok(store.has("index.html") && store.has("fonts/fonts.css") && store.has("icons/icon-192.png"));
  let responded = null; const ev = (url, extra = {}) => ({ request: { url, method: "GET", mode: "cors", ...extra }, respondWith: (x) => (responded = x) });
  listeners.fetch(ev("https://abc.supabase.co/rest/v1/reading_state")); assert.equal(responded, null);
  online = false; responded = null;
  listeners.fetch(ev("https://app.test/", { mode: "navigate" })); assert.equal(await (await responded).text(), "x");
  responded = null; listeners.fetch(ev("https://app.test/fonts/fonts.css")); assert.equal(await (await responded).text(), "x");
});

test("sync: sign up, push, second device pulls, edits flow both ways, conflicts, offline, backup", async () => {
  build({});
  const mock = await mockSupabase(); const cfg = { url: mock.url, anonKey: "anon" };
  const seed = { b: { 0: { r: 100 } }, mg: { t: 208, r: 50, last: null, prev: null }, wx: [{ t: 336, r: 0 }, { t: 256, r: 0 }], x: { b0: { s: 4, a: "Loved it" } }, up: {}, bl: {} };
  const A = device(cfg, seed); await sleep(300);
  assert.match(A.$("#sstat").textContent, /Not signed in/);
  assert.equal(await A.w.RCS.signIn("up", "me@x.test", "secret1"), "");
  const row = mock.rows.u0; assert.equal(row.version, 1); assert.equal(row.data.b[0].r, 100); assert.equal(row.data.mg.r, 50); assert.equal(row.data.x.b0.a, "Loved it");
  assert.equal(row.data.kn, undefined, "graph cache is not synced");
  assert.match(A.$("#sstat").textContent, /Synced/);

  // device B: fresh, empty
  const B = device(cfg); await sleep(300);
  assert.equal(await B.w.RCS.signIn("in", "me@x.test", "wrong"), "Invalid login credentials");
  assert.equal(await B.w.RCS.signIn("in", "me@x.test", "secret1"), "");
  assert.match(B.$("#pl0").textContent, /100 \/ 485/); assert.match(B.$("#wx0").textContent, /50 \/ 208/); assert.equal(B.$("#rcb0").textContent, "★ 4");
  assert.match(B.$("#sstat").textContent, /Synced/);

  // phone edit -> computer sees it
  B.$('[data-m="1"][data-n="10"]').click(); B.$('[data-m="1"][data-n="10"]').click();
  assert.match(B.$("#sstat").textContent, /Waiting to sync/);
  await B.w.RCS.sync(); assert.equal(mock.rows.u0.version, 2); assert.equal(mock.rows.u0.data.b[1].r, 20);
  await A.w.RCS.sync(); assert.match(A.$("#pl1").textContent, /20 \/ 512/);
  assert.ok(A.$$("#grid .c").length === 27, "27 books intact");
  assert.match(A.$("#dov").textContent, /30Total books/);

  // total page edit syncs too
  const t = A.$('[data-t="2"]'); t.value = "400"; t.dispatchEvent(new A.w.Event("input", { bubbles: true })); await A.w.RCS.sync();
  await B.w.RCS.sync(); assert.match(B.$("#pp2").textContent, /400/);

  // conflict: both change, B syncs first
  A.$('[data-m="3"][data-n="10"]').click(); B.$('[data-m="4"][data-n="10"]').click(); await B.w.RCS.sync();
  await A.w.RCS.sync(); assert.ok(A.$("#sdlg").classList.contains("on"), "conflict dialog shown");
  A.$('[data-sc="device"]').click(); await sleep(200);
  assert.equal(mock.rows.u0.data.b[3].r, 10); assert.ok(Object.keys(A.w.localStorage).some((k) => k.startsWith("rc2_backup_")), "other copy backed up");
  await B.w.RCS.sync(); assert.match(B.$("#pl3").textContent, /10 \//);
  // conflict resolved the other way
  A.$('[data-m="5"][data-n="10"]').click(); B.$('[data-m="6"][data-n="10"]').click(); await B.w.RCS.sync(); await A.w.RCS.sync();
  A.$('[data-sc="cloud"]').click(); await sleep(50);
  assert.match(A.$("#pl6").textContent, /10 \//); assert.match(A.$("#pl5").textContent, /^\s*0 \//);

  // offline edits sync later
  B.state.online = false; B.$('[data-m="7"][data-n="10"]').click(); await B.w.RCS.sync(); assert.match(B.$("#sstat").textContent, /Offline/);
  assert.equal(mock.rows.u0.data.b[7], undefined); B.state.online = true; await B.w.RCS.sync(); assert.equal(mock.rows.u0.data.b[7].r, 10);

  // export / import round trip on a device without cloud
  A.$('[data-sa="export"]').click(); const dump = A.$("#sjson").value; assert.equal(JSON.parse(dump).data.b[1].r, 20);
  const C = device(null); await sleep(300); assert.match(C.$("#sstat").textContent, /not set up/);
  C.$('[data-sa="import"]').click(); C.$("#sjson").value = "not json"; C.$('[data-sa="doimport"]').click(); assert.match(C.$("#serr2").textContent, /does not look/);
  C.$("#sjson").value = dump; C.$('[data-sa="doimport"]').click(); C.$('[data-sa="confirm"]').click();
  assert.match(C.$("#pl1").textContent, /20 \/ 512/); assert.ok(JSON.parse(C.w.localStorage.getItem("rc2")).b[1].r === 20, "persisted");
  assert.match(C.$("#dov").textContent, /30Total books/);
  for (const d of [A, B, C]) d.close(); mock.server.close();
});

test("local-only mode (no config): all features still work and persist", async () => {
  build({}); const D1 = device(null); await sleep(300);
  D1.$('[data-m="0"][data-n="10"]').click(); D1.$('[data-d="0"]').click(); D1.$('#mb [data-star="b0"][data-n="5"]').click();
  const saved = D1.w.localStorage.getItem("rc2");
  const D2 = device(null, JSON.parse(saved)); await sleep(300);
  assert.match(D2.$("#pl0").textContent, /10 \/ 485/); assert.equal(D2.$("#rcb0").textContent, "★ 5");
  D2.$('[data-v="uni"]').click(); assert.ok(D2.$$("#und .un").length > 40, "knowledge graph renders");
  D1.close(); D2.close();
});
