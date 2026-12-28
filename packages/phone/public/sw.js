// Keeps the app's own files, so that it opens at once and without a network. Nothing else is kept: what comes from
// Nuvio, the catalogs or the TV never passes through here.
const CACHE = "secretary-1";
/** What another app shared, until the page has read it (src/app/share.ts). */
const SHARED = "secretary-share";
/** Earlier versions of the collections (src/app/attic.ts). */
const ATTIC = "secretary-attic";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => ![CACHE, SHARED, ATTIC].includes(n)).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  ),
);

async function keep(req, res) {
  if (res.ok) await (await caches.open(CACHE)).put(req, res.clone());
  return res;
}

/** The page names the files it needs: the ones it no longer names are old. */
async function tidy(html) {
  const cache = await caches.open(CACHE);
  for (const req of await cache.keys()) {
    const { pathname } = new URL(req.url);
    // Chunks are named by the scripts, not by the page: they go when the page's own script has changed.
    if (pathname.startsWith("/assets/index-") && !html.includes(pathname)) {
      for (const old of await cache.keys()) if (new URL(old.url).pathname.startsWith("/assets/") && !html.includes(new URL(old.url).pathname)) await cache.delete(old);
      return;
    }
  }
}

/** Shared from another app: kept here for the page, so that it is sent to nobody. */
async function takeShare(req) {
  const form = await req.formData();
  const said = Object.fromEntries(["title", "text", "url"].map((k) => [k, String(form.get(k) ?? "").slice(0, 2000)]));
  await (await caches.open(SHARED)).put("/shared", Response.json(said));
  return Response.redirect("/#/share", 303);
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === "POST" && url.origin === location.origin && url.pathname === "/share") return e.respondWith(takeShare(e.request));
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/tv/") || url.pathname.startsWith("/mdblist/") || url.pathname.startsWith("/lists/")) return;
  if (e.request.mode === "navigate") {
    // The newest page when there is a network, the kept one when there is none.
    e.respondWith(
      fetch(e.request)
        .then(async (res) => {
          if (res.ok) e.waitUntil(res.clone().text().then(tidy));
          return keep("/", res);
        })
        .catch(async () => (await caches.match("/")) ?? Response.error()),
    );
    return;
  }
  // Built files are named after their content.
  if (url.pathname.startsWith("/assets/")) e.respondWith(caches.match(e.request).then((hit) => hit ?? fetch(e.request).then((res) => keep(e.request, res))));
});
