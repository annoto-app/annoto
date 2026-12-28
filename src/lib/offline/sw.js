// Annoto opens without a connection (a service worker, written to /sw.js by vite.offline.ts, which fills in FILES
// and VERSION). The page itself comes from the server whenever that answers, so a new version is never held back; the
// last version kept whole is for when it does not. The notes are not here: they are in the browser's own database.
const FILES = __FILES__;
const CACHE = 'annoto-__VERSION__';
const SERVER_WAIT_MS = 3000;

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith('annoto-') && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== 'GET' || origin !== self.location.origin) return;
  if (request.mode === 'navigate' && pathname === '/') event.respondWith(page(request));
  else if (pathname.startsWith('/assets/')) event.respondWith(caches.match(request).then((kept) => kept ?? fetch(request)));
});

async function page(request) {
  const silence = new Promise((resolve) => setTimeout(resolve, SERVER_WAIT_MS));
  const answer = await Promise.race([fetch(request).catch(() => undefined), silence]);
  if (answer?.status === 401) {
    // The browser asks for the password only when it loads the page itself.
    await self.registration.unregister();
    return Response.redirect('/');
  }
  if (answer && answer.status < 500) return answer;
  return (await caches.match('/')) ?? answer ?? Response.error();
}
