// Kilométrage : garde l'application en cache pour l'ouvrir sans réseau (les données passent par le cache de Firebase, pas par ici).
const V = "km-v8";
const SHELL = ["./", "index.html", "app.js", "style.css", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png",
  "../config.js", "../vendor/firebase/firebase-app-compat.js", "../vendor/firebase/firebase-auth-compat.js", "../vendor/firebase/firebase-firestore-compat.js",
  "../vendor/fonts/inter-latin-400-normal.woff2", "../vendor/fonts/inter-latin-500-normal.woff2", "../vendor/fonts/inter-latin-600-normal.woff2", "../vendor/fonts/inter-latin-700-normal.woff2"];
self.addEventListener("install", e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("km-") && k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: "no-cache" }).then(r => { if (r.ok) { const cp = r.clone(); caches.open(V).then(c => c.put(e.request, cp)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || (e.request.mode === "navigate" ? caches.match("index.html") : undefined))));
});
