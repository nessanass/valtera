// Kilométrage : garde l'application sur le téléphone pour l'ouvrir sans réseau (les données passent par le cache de Firebase, pas par ici).
// Réseau d'abord (version à jour), mais jamais plus de 3 s s'il y a une copie : sur le terrain, un réseau faible ne bloque pas l'ouverture.
const V = "km-v10";
const SHELL = ["./", "index.html", "app.js", "style.css", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png",
  "../config.js", "../vendor/firebase/firebase-app-compat.js", "../vendor/firebase/firebase-auth-compat.js", "../vendor/firebase/firebase-firestore-compat.js",
  "../vendor/fonts/inter-latin-400-normal.woff2", "../vendor/fonts/inter-latin-500-normal.woff2", "../vendor/fonts/inter-latin-600-normal.woff2", "../vendor/fonts/inter-latin-700-normal.woff2",
  "../vendor/exceljs/exceljs.min.js"];
self.addEventListener("install", e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("km-") && k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return;
  const nav = e.request.mode === "navigate";
  const copy = () => caches.match(e.request, { ignoreSearch: true }).then(r => r || (nav ? caches.match("index.html") : undefined));
  const net = fetch(e.request, { cache: "no-cache" }).then(r => { if (r.ok) { const cp = r.clone(); caches.open(V).then(c => c.put(e.request, cp)); } return r; });
  e.respondWith(new Promise(done => {
    let over = false; const fin = r => { if (!over && r) { over = true; done(r); } };
    const t = setTimeout(() => copy().then(fin), 3000);
    net.then(r => { clearTimeout(t); fin(r); }).catch(() => { clearTimeout(t); copy().then(r => { fin(r); if (!over) { over = true; done(Response.error()); } }); });
  }));
});
