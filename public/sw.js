// Bump VERSION whenever this file changes. The cache is named after it, so the
// files a previous deployment cached are thrown away instead of being served
// for ever.
const VERSION = "2";
const CACHE = `family-purse-${VERSION}`;
const PRECACHE = ["./offline.html", "./icon.svg", "./app-icon-192.png", "./app-icon-512.png"];
// A page is never left waiting on the network longer than this before the
// offline page is shown. Without it a stuck request hangs the whole app.
const NAV_TIMEOUT = 10000;

// One file failing must not fail the install. A half-installed worker used to
// take over anyway and then answer navigations with nothing at all.
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => Promise.all(PRECACHE.map((u) => c.add(u).catch(() => undefined))))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** The network, but never slower than NAV_TIMEOUT. */
function withTimeout(request) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), NAV_TIMEOUT);
    fetch(request).then(
      (res) => {
        clearTimeout(timer);
        resolve(res);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Build files carry a hash in their name, so a cached one is never stale.
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE).then((c) => c.put(req, clone));
          }
          return res;
        });
      }),
    );
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith(
      withTimeout(req).catch(() =>
        caches.match("./offline.html").then((cached) => cached || Response.error()),
      ),
    );
  }
});
