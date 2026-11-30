/* Cache the shell eagerly and slices as they are visited, so the viewer keeps
 * working in the animal house when the wifi does not. */
const SHELL = "bregma-shell-v1";
const DATA = "bregma-data-v1";
const SHELL_FILES = [
  "./", "index.html", "style.css", "app.js", "coords.js",
  "icon.svg", "icon-192.png", "manifest.webmanifest",
];

self.addEventListener("install", (ev) => {
  ev.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (ev) => {
  ev.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== SHELL && k !== DATA).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (ev) => {
  const url = new URL(ev.request.url);
  if (ev.request.method !== "GET" || url.origin !== self.location.origin) return;

  const isData = url.pathname.includes("/data/");
  ev.respondWith(
    caches.match(ev.request).then((hit) => {
      if (hit) return hit;
      return fetch(ev.request).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(isData ? DATA : SHELL).then((c) => c.put(ev.request, copy));
        }
        return res;
      });
    })
  );
});
