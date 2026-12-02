/* Offline support for a weak signal: try the network first, fall back to the last copy we saved.
   The country file is saved the first time it loads, so no country is named here. */
var CACHE = 'onedoor-v1';
var SHELL = ['./', 'index.html', 'config.js', 'engine.js', 'pdf.js', 'app.js', 'assets/family.jpg', 'i18n/en.json', 'i18n/es.json', 'i18n/fr.json', 'i18n/ht.json'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) { e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); })); });
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(function (r) { var copy = r.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, copy); }); return r; }).catch(function () { return caches.match(e.request).then(function (r) { return r || caches.match('index.html'); }); }));
});
