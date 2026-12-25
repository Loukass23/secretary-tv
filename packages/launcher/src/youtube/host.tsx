// YouTube's screens as a chunk that loads when they first open, as the catalog's (catalog-host.tsx).
import { BirdLoader } from "@secretary/tv-kit/src/glass/index.ts";
import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { YoutubeAppProps } from "./app.tsx";

export function YoutubeHost(props: YoutubeAppProps) {
  const [App, setApp] = useState<ComponentType<YoutubeAppProps> | null>(null);
  useEffect(() => {
    let live = true;
    void import("./app.tsx").then((m) => live && setApp(() => m.default));
    return () => {
      live = false;
    };
  }, []);
  if (App) return <App {...props} />;
  return props.ahead ? null : <div class="nest-catalog-loading"><BirdLoader /></div>;
}
