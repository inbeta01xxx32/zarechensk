/**
 * Asset cache for repeat loads.
 *
 * Every file under `assets/` carries a content hash in its name, so a cached copy of one is never stale:
 * a new build produces new names and simply misses the cache. That makes cache-first safe, and it turns
 * the second and later visits from 23 MB of models, textures and audio into a local read.
 *
 * The document and the service worker itself are deliberately not touched — they must always come from
 * the network, or a new build would never be picked up.
 */
const CACHE = 'zarechensk-assets-1';
const MAX_ENTRIES = 420;

self.addEventListener('install', () => { self.skipWaiting(); });

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.pathname.includes('/assets/')) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreVary: true });
    if (hit) return hit;
    const res = await fetch(req);
    if (res && res.ok && res.type === 'basic') {
      await cache.put(req, res.clone());
      // keep the cache from growing without bound across deploys
      const keys = await cache.keys();
      if (keys.length > MAX_ENTRIES) for (const k of keys.slice(0, keys.length - MAX_ENTRIES)) await cache.delete(k);
    }
    return res;
  })());
});
