var CACHE_NAME = 'purvaj-crm-shell-v5';
var SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css?v=5',
  './supabase-config.js?v=5',
  './supabase-client.js?v=5',
  './app.js?v=5',
  './manifest.webmanifest',
  '../assets/brand/icon-192.png',
  '../assets/brand/icon-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(SHELL_ASSETS).catch(function () {});
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.filter(function (k) { return k !== CACHE_NAME; }).map(function (k) { return caches.delete(k); })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  if (req.url.indexOf('/api/') !== -1) return; // Never cache live API responses

  event.respondWith(
    fetch(req).catch(function () {
      return caches.match(req).then(function (cached) {
        return cached || caches.match('./index.html');
      });
    })
  );
});
