// The menu of a video (a long OK), on the YouTube screens and on Secretary's home. Pure, so it is unit tested.
import { tr } from "@secretary/tv-kit";
import type { Video } from "@secretary/youtube";
import { isGoing, type Library } from "./library.ts";

export interface VideoLine {
  id: "leave" | "later" | "channel" | "follow" | "forget" | "app";
  label: string;
  /** What it did, in words, when the screen does not show it by itself. */
  run(): string | void;
}

export interface VideoActs {
  channel(c: { id: string; name: string }): void;
  /** YouTube's own app, on a video. */
  app(id: string): void;
}

export function videoMenu(v: Video, lib: Library, act: VideoActs): VideoLine[] {
  const seen = lib.history().find((s) => s.video.id === v.id);
  const later = lib.isLater(v.id);
  const of = v.channelId ? { id: v.channelId, name: v.channel } : null;
  const follows = !!of && lib.follows(of.id);
  return [
    ...(isGoing(seen) ? [{ id: "leave" as const, label: tr("Remove from Continue watching"), run: () => (lib.leave(v.id), tr("Removed from Continue watching")) }] : []),
    { id: "later", label: later ? tr("Remove from Watch later") : tr("Watch later"), run: () => (lib.setLater(v, !later), later ? tr("Removed from Watch later") : tr("Kept in Watch later")) },
    ...(of
      ? [
          { id: "channel" as const, label: tr("Go to the channel"), run: () => act.channel(of) },
          { id: "follow" as const, label: follows ? tr("Unfollow the channel") : tr("Follow the channel"), run: () => (lib.follow(of, !follows), follows ? tr("{name} is no longer followed", { name: of.name }) : tr("{name} is followed", { name: of.name })) },
        ]
      : []),
    ...(seen ? [{ id: "forget" as const, label: tr("Remove from the history"), run: () => (lib.forget(v.id), tr("Removed from the history")) }] : []),
    { id: "app", label: tr("Open in the YouTube app"), run: () => act.app(v.id) },
  ];
}
