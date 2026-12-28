// Keeps the app's own files, so that it opens at once and without a network. Nothing else is kept: what comes from
// Nuvio, the catalogs or the TV never passes through here.
const CACHE = "secretary-1";
/** What another app shared, until the page has read it (src/app/share.ts). */
const SHARED = "secretary-share";
/** Earlier versions of the collections (src/app/attic.ts). */
const ATTIC = "secretary-attic";
/** The bells of this phone and what it calls the shows (src/app/bells.ts). */
const ALERTS = "secretary-alerts";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => ![CACHE, SHARED, ATTIC, ALERTS].includes(n)).map((n) => caches.delete(n))))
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
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/tv/") || url.pathname.startsWith("/mdblist/") || url.pathname.startsWith("/lists/") || url.pathname.startsWith("/alerts/")) return;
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

// --- New episodes: the phone is only woken, and fetches the text itself ---

async function ring() {
  const kept = (await (await (await caches.open(ALERTS)).match("/kept"))?.json().catch(() => null)) ?? {};
  let shown = 0;
  for (const b of kept.bells ?? []) {
    const note = await fetch(`/alerts/${b.id}/note`, { method: "POST", headers: { "x-alerts-key": b.key } }).then((r) => (r.ok ? r.json() : null), () => null);
    if (!note?.title) continue;
    const named = (s) => s.replace(/\{(tt\d+)\}/g, (_, id) => kept.names?.[id]?.name || note.names?.[id] || "…");
    const poster = note.show && (kept.names?.[note.show]?.poster ?? `https://images.metahub.space/poster/small/${note.show}/img`);
    await self.registration.showNotification(named(note.title), { body: named(note.body), icon: poster || "/icon-192.png", badge: "/badge-96.png", tag: `episodes:${b.id}`, renotify: true, data: { to: note.to } });
    shown++;
  }
  // A browser takes the right to notify from an app that is woken and shows nothing.
  if (!shown) await self.registration.showNotification("Secretary", { body: kept.words || "New episodes of your shows", icon: "/icon-192.png", badge: "/badge-96.png", tag: "episodes", data: { to: "#/alerts" } });
}
self.addEventListener("push", (e) => e.waitUntil(ring()));

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const to = e.notification.data?.to ?? "#/alerts";
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (open) => {
      const [page] = open;
      if (!page) return self.clients.openWindow(`/${to}`);
      page.postMessage({ to });
      return page.focus();
    }),
  );
});
