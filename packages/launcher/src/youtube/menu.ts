// The menus of a video and of a channel (a long OK), on the YouTube screens and on Secretary's home. Pure, so they are unit
// tested.
import { tr } from "@secretary/tv-kit";
import type { Subscription, Video } from "@secretary/youtube";
import { groupLabel } from "./channel-lists.ts";
import { isGoing, type Library } from "./library.ts";

interface Line<Id extends string> {
  id: Id;
  label: string;
  value?: string;
  /** What it did, in words, when the screen does not show it by itself. */
  run(): string | void;
}
export type VideoLine = Line<"leave" | "later" | "channel" | "follow" | "forget" | "app">;
export type ChannelLine = Line<"follow" | "quiet" | "group">;

export interface VideoActs {
  channel(c: { id: string; name: string }): void;
  /** YouTube's own app, on a video. */
  app(id: string): void;
}

const followLine = (c: Subscription, follows: boolean, lib: Library) => ({
  id: "follow" as const,
  label: follows ? tr("Unfollow the channel") : tr("Follow the channel"),
  run: () => (lib.follow({ id: c.id, name: c.name }, !follows), follows ? tr("{name} is no longer followed", { name: c.name }) : tr("{name} is followed", { name: c.name })),
});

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
          followLine(of, follows, lib),
        ]
      : []),
    ...(seen ? [{ id: "forget" as const, label: tr("Remove from the history"), run: () => (lib.forget(v.id), tr("Removed from the history")) }] : []),
    { id: "app", label: tr("Open in the YouTube app"), run: () => act.app(v.id) },
  ];
}

/** `group` opens the choice of one. */
export function channelMenu(c: Subscription, lib: Library, act: { group(c: Subscription): void }): ChannelLine[] {
  if (!lib.follows(c.id)) return [followLine(c, false, lib)];
  const { group, quiet } = lib.notes().get(c.id) ?? { group: "", quiet: false };
  return [
    {
      id: "quiet",
      label: quiet ? tr("Show its new videos again") : tr("Leave out its new videos"),
      run: () => (lib.setQuiet(c.id, !quiet), quiet ? tr("{name} is no longer quiet", { name: c.name }) : tr("{name} is quiet", { name: c.name })),
    },
    { id: "group", label: tr("Group"), value: `${group ? groupLabel(group) : tr("None")} ›`, run: () => act.group(c) },
    followLine(c, true, lib),
  ];
}
