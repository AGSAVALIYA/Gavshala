// Keeps the app's own screens on the phone so it opens quickly and still opens with weak network.
// Data is never kept here: every list and every save goes to the server, so nothing shown is stale.
const SHELL = "gausetu-shell-v1";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n !== SHELL).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

const keep = (request, response) => {
  if (response.ok) {
    const copy = response.clone();
    caches.open(SHELL).then((cache) => cache.put(request, copy));
  }
  return response;
};

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  // A screen: the newest from the server; the saved one only when the server cannot be reached.
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then((res) => keep("/", res)).catch(() => caches.match("/")));
    return;
  }
  // Built files have their content in their name, so a saved copy is always the right one.
  if (url.pathname.startsWith("/assets/") || /\.(png|svg|webmanifest)$/.test(url.pathname)) {
    event.respondWith(caches.match(request).then((hit) => hit ?? fetch(request).then((res) => keep(request, res))));
  }
});
