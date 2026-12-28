import { tr } from "@secretary/tv-kit/src/i18n.ts";
import { useEffect, useState } from "preact/hooks";
import { whyNot } from "../actions.tsx";
import { details, mayEdit } from "../data.ts";
import { carry, go } from "../nav.ts";
import { readShared, takeShared } from "../share.ts";
import { Button, Empty, Spinner } from "../ui.tsx";
import { Bar } from "./collections.tsx";
import { onceHere } from "../remote.ts";
import { searchFor } from "./search.tsx";
import { video, videoOfLink } from "./videos.tsx";

/** Where something shared from another app lands: it goes on to the title, or to the search. */
export function SharePage() {
  const [why, setWhy] = useState("");
  useEffect(() => {
    let live = true;
    const search = (words: string) => (searchFor(words), go("#/search", true));
    (async () => {
      const m = readShared((await takeShared()) ?? {});
      if (!live) return;
      if (!m) return setWhy(tr("There is no title in what was shared"));
      if (m.is === "youtube") {
        if (!mayEdit()) return setWhy(tr("Not on a child's profile"));
        if (!m.id) return setWhy(tr("Only a link to one video can be opened here"));
        await onceHere();
        const v = await videoOfLink(m.id).catch((e: Error) => e.message);
        if (!live) return;
        if (typeof v === "string") return setWhy(whyNot(v));
        video.set(v);
        return go("#/search", true);
      }
      if (m.is === "words") return search(m.words);
      for (const type of m.is === "tmdb" ? [m.type] : (["movie", "series"] as const)) {
        const t = await details(type, m.id).catch(() => null);
        if (!live) return;
        if (t) return carry(type, t), go(`#/t/${type}/${encodeURIComponent(t.id)}`, true);
      }
      if (m.is === "tmdb" && m.words) return search(m.words);
      setWhy(tr("This title has no page here"));
    })().catch(() => live && setWhy(tr("There is no title in what was shared")));
    return () => {
      live = false;
    };
  }, []);
  return (
    <>
      <Bar title={tr("Shared")} />
      {why ? <Empty title={why}><Button onClick={() => go("#/search", true)}>{tr("Search")}</Button></Empty> : <Spinner label={tr("Looking for the title…")} />}
    </>
  );
}
