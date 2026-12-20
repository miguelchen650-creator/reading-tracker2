/* Service worker: caches the app shell so the app opens offline.
   Supabase (cross-origin) requests are never cached or intercepted. */
const BUILD = "__BUILD__";
const CACHE = "reading-" + BUILD;
const CORE = [
  "./", "index.html", "manifest.webmanifest", "config.js",
  "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/favicon.svg",
  "fonts/fonts.css", "fonts/fraunces-latin-opsz-normal.woff2", "fonts/fraunces-latin-ext-opsz-normal.woff2",
  "fonts/fraunces-latin-opsz-italic.woff2", "fonts/jost-latin-wght-normal.woff2", "fonts/jost-latin-ext-wght-normal.woff2"
];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("reading-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
async function networkFirst(req, fallbackKey) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    return (await cache.match(req)) || (fallbackKey && (await cache.match(fallbackKey))) || Response.error();
  }
}
async function staleWhileRevalidate(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  const net = fetch(req).then((res) => { if (res && res.ok) cache.put(req, res.clone()); return res; }).catch(() => null);
  return hit || (await net) || Response.error();
}
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase and anything cross-origin: network only
  if (req.mode === "navigate") return void e.respondWith(networkFirst(req, "index.html"));
  if (url.pathname.endsWith("/config.js") || url.pathname.endsWith("/sw.js")) return void e.respondWith(networkFirst(req));
  e.respondWith(staleWhileRevalidate(req));
});
