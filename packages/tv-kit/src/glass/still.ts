import { useEffect, useState } from "preact/hooks";
import { blob, canvas } from "./wallpaper.ts";

const stills = new Map<string, Promise<string>>();

/** The first frame of a picture, small; the picture itself when it cannot be read. */
function stillOf(src: string, size: number): Promise<string> {
  let hit = stills.get(src);
  if (!hit) {
    hit = new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        const [c, g] = canvas(size, size);
        // As `cover` would show it.
        const s = Math.max(size / img.naturalWidth, size / img.naturalHeight);
        g.drawImage(img, (size - img.naturalWidth * s) / 2, (size - img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s);
        blob(c, "image/png").then(resolve, () => resolve(src));
      };
      img.onerror = () => resolve(src);
      img.src = src;
    });
    stills.set(src, hit);
  }
  return hit;
}

/**
 * A picture that may be animated, still unless `playing`. A profile picture is up on every screen, all day on a device
 * whose home this is, and an animated one had the TV draw 25 times a second for it: 60 % of a core of a Chromecast HD
 * with nobody near the remote (docs/performance.md, "At rest"). Undefined until its first frame is there.
 */
export function useStill(src: string | undefined, playing: boolean, size = 152): string | undefined {
  const [still, setStill] = useState<{ src: string; url: string } | null>(null);
  useEffect(() => {
    if (!src) return;
    let live = true;
    void stillOf(src, size).then((url) => live && setStill({ src, url }));
    return () => {
      live = false;
    };
  }, [src]);
  if (!src || playing) return src;
  return still?.src === src ? still.url : undefined;
}
