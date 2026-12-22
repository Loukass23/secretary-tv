import { Hono } from "hono";
import { isMetaError, type MetaSource, PAGE, type Question } from "@secretary/meta";
import { ADDON_ID, ADDON_NAME, type AddonRow, catalogsFor, type Locale, readCatalogId } from "@secretary/presets";
import type { Collections } from "./collections.ts";
import type { createLimiter } from "./limits.ts";
import type { Policy } from "./policy.ts";

const DAY = 86_400_000;

/** The row's question with today's date and the region in it. */
export function questionFor(row: AddonRow, l: Locale, now: number): Question {
  const { ask, type } = row;
  if (ask.kind === "trending") return { kind: "trending", type };
  if (ask.kind === "list") return { kind: "list", type, imdb: ask.imdb };
  const fill = (v: string | number) => {
    if (v === "$region") return l.region;
    const m = typeof v === "string" ? /^\$today(?:-(\d+))?$/.exec(v) : null;
    return m ? new Date(now - Number(m[1] ?? 0) * DAY).toISOString().slice(0, 10) : v;
  };
  return { kind: "discover", type, sort: ask.sort, params: Object.fromEntries(Object.entries(ask.params).map(([k, v]) => [k, fill(v)])) };
}

/**
 * The addon the TVs and phones read (Stremio's protocol). Its address holds the profile's token instead of a sign-in.
 * It gives lists and title pages, never streams.
 */
export function createAddon({ collections, policy, meta, limiter, now = Date.now }: {
  collections: Collections;
  policy: Policy;
  meta: MetaSource | null;
  limiter: ReturnType<typeof createLimiter>;
  now?: () => number;
}) {
  const app = new Hono<{ Variables: { locales: Locale[]; details: boolean } }>();

  app.use("/:token/*", async (c, next) => {
    // The apps' web versions are other sites, and everything here is public to who has the address.
    c.header("Access-Control-Allow-Origin", "*");
    const token = c.req.param("token");
    const owner = token.length <= 64 ? collections.owner(token) : null;
    if (!owner || !meta) return c.json({ err: "not found" }, 404);
    if (!limiter.take(`${owner.linkId}/${owner.profile}`)) return c.json({ err: "too many requests" }, 429);
    c.set("locales", collections.localesOn(owner, policy.place));
    c.set("details", collections.localeOf(owner.linkId, owner.profile, policy.place(owner.linkId, owner.profile).tags).details);
    await next();
  });

  app.get("/:token/manifest.json", (c) => {
    const details = c.get("details");
    c.header("Cache-Control", "max-age=3600");
    return c.json({
      id: ADDON_ID,
      version: "1.0.0",
      name: ADDON_NAME,
      description: c.get("locales")[0].lang === "fr"
        ? "Les collections de la famille. Données : TMDB et TheTVDB. Utilise l'API TMDB sans être approuvé ni certifié par TMDB."
        : "The family's collections. Data: TMDB and TheTVDB. Uses the TMDB API but is not endorsed or certified by TMDB.",
      types: ["movie", "series"],
      resources: ["catalog", ...(details ? [{ name: "meta", types: ["movie", "series"], idPrefixes: ["tt"] }] : [])],
      idPrefixes: ["tt"],
      // Not on the home screen by themselves: the collections are how they are opened.
      catalogs: catalogsFor(c.get("locales")).map(({ id, type, name }) => ({ id, type, name, pageSize: PAGE, showInHome: false, extra: [{ name: "skip", isRequired: false }] })),
      behaviorHints: { configurable: false, configurationRequired: false },
    });
  });

  const row = async (id: string, type: string, skip: number) => {
    const found = readCatalogId(id);
    if (!found || found.row.type !== type) return null;
    return meta!.row(questionFor(found.row, found.locale, now()), found.locale.lang, skip);
  };
  const catalog = async (id: string, type: string, extra: string) => {
    const skip = Number(new URLSearchParams(extra).get("skip") ?? 0);
    return row(id, type, Number.isInteger(skip) && skip > 0 ? Math.min(skip, 10_000) : 0);
  };
  app.get("/:token/catalog/:type/:file", async (c) => answer(c, "metas", await catalog(bare(c.req.param("file")), c.req.param("type"), "")));
  app.get("/:token/catalog/:type/:id/:extra", async (c) => answer(c, "metas", await catalog(c.req.param("id"), c.req.param("type"), bare(c.req.param("extra")))));
  app.get("/:token/meta/:type/:file", async (c) => {
    const type = c.req.param("type");
    const id = bare(c.req.param("file"));
    if (!c.get("details") || (type !== "movie" && type !== "series") || !/^tt\d{5,12}$/.test(id)) return c.json({ err: "not found" }, 404);
    return answer(c, "meta", await meta!.title(type, id, c.get("locales")[0].lang));
  });

  app.onError((e, c) => {
    c.header("Access-Control-Allow-Origin", "*");
    if (!isMetaError(e)) console.error("addon:", e instanceof Error ? e.message : "failed");
    // Not cached, so the app asks again; its own copy of the row stays meanwhile.
    c.header("Cache-Control", "no-store");
    return c.json({ err: "unavailable" }, 502);
  });
  return app;
}

const bare = (file: string) => file.replace(/\.json$/, "");
function answer(c: { header(k: string, v: string): void; json(v: unknown, s?: 404): Response }, key: "metas" | "meta", value: unknown): Response {
  if (value === null) return c.json({ err: "not found" }, 404);
  c.header("Cache-Control", "max-age=3600, stale-while-revalidate=86400, stale-if-error=604800");
  return c.json({ [key]: value });
}
