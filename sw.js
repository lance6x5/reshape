/* Reshape · © 2026 Silverlight DevTech. All rights reserved. */
// Service worker: works offline after the first visit.
// - App shell: precached on install, and served network-first so a running
//   local server always wins, with the cache as the offline fallback.
// - Only same-origin GET requests are handled. Pictures never reach this
//   worker: they are blob: URLs in memory.
// - Paths are relative to this file, so the app works at / and under /reshape/.

// Bump when the shell changes in a way that must not mix with old files.
const VERSION = "0.2.0";
const CACHE = `reshape-shell-${VERSION}`;

// PRECACHE-START (tests/unit/sw.test.js checks this matches the files on disk)
const PRECACHE = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "src/styles.css",
  "src/theme-init.js",
  "src/main.js",
  "src/app.js",
  "src/version.js",
  "src/core/bytes.js",
  "src/core/crc32.js",
  "src/core/exif.js",
  "src/core/filenames.js",
  "src/core/format.js",
  "src/core/geometry.js",
  "src/core/pdf.js",
  "src/core/recipe.js",
  "src/core/sniff.js",
  "src/core/zip.js",
  "src/image/decode.js",
  "src/image/render.js",
  "src/ui/celebrate.js",
  "src/ui/compare.js",
  "src/ui/counter.js",
  "src/ui/motion.js",
  "src/ui/ring.js",
  "src/ui/theme.js",
  "icons/icon.svg",
  "icons/icon-180.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "fonts/manrope-latin-400-normal.woff2",
  "fonts/manrope-latin-600-normal.woff2",
  "fonts/manrope-latin-700-normal.woff2",
  "fonts/syne-latin-600-normal.woff2",
  "fonts/syne-latin-800-normal.woff2",
];
// PRECACHE-END

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((path) => new URL(path, self.registration.scope).href)))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("reshape-shell-") && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(networkFirst(request));
});

/** @param {Request} request */
async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok && response.type === "basic") cache.put(request, response.clone());
    return response;
  } catch {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (request.mode === "navigate") {
      const home = await cache.match(new URL("index.html", self.registration.scope).href);
      if (home) return home;
    }
    return new Response("Offline, and this file isn't saved on this device yet.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}
