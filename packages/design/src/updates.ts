// A made-up release for Settings › Updates: Check finds it, OK downloads it at a pace that can be read, and the restart
// starts over. The logic is the TV's own (launcher updates.ts); only GitHub and the TV's storage are played here.
import { createUpdates, type Updates } from "@secretary/launcher/src/updates.ts";

const SOURCE = "https://example.com/releases";
const PIECES = 40;

export function updatesFixture(): Updates {
  const page = new TextEncoder().encode(JSON.stringify({ version: "1.3.0", build: 200, needs: 1, js: "//".padEnd(4000, " "), css: "" }));
  const kept = new Map<string, string>();
  const latest = async () => ({
    version: "1.3.0",
    build: 200,
    notes: ["The home cards keep the picked one in the middle", "Films start sooner when a source is slow", "Settings speaks French on every line"],
    page: { url: `${SOURCE}/download/v1.3.0/page.json`, bytes: page.length, needs: 1, sha256: [...new Uint8Array(await crypto.subtle.digest("SHA-256", page))].map((b) => b.toString(16).padStart(2, "0")).join("") },
  });
  const slowly = () => {
    let i = 0;
    const size = Math.ceil(page.length / PIECES);
    return new ReadableStream<Uint8Array>({
      async pull(c) {
        if (i >= page.length) return c.close();
        await new Promise((r) => setTimeout(r, 90));
        c.enqueue(page.slice(i, (i += size)));
      },
    });
  };
  const u: Updates = createUpdates({
    version: "1.2.0",
    build: 100,
    source: SOURCE,
    store: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v), removeItem: (k) => void kept.delete(k) },
    fetch: (async (url: string) => (url.endsWith("latest.json") ? Response.json(await latest()) : new Response(slowly()))) as unknown as typeof fetch,
    now: () => Date.now(),
    own: { build: 100, shell: 1 },
    android: null,
    restart: () => location.reload(),
  });
  void u.check();
  return u;
}
