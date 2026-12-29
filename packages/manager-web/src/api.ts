import type { AccountView, PendingState } from "@secretary/manager/src/links.ts";
import type { Backup } from "@secretary/manager/src/backups.ts";
import type { Invite, Lang, Member, Role } from "@secretary/manager/src/members.ts";

export type { AccountView, Backup, Invite, Lang, Member, PendingState, Role };
export type { ProfileView, SourceView } from "@secretary/manager/src/links.ts";
export type { Change, Outcome, Plan, Target } from "@secretary/manager/src/changes.ts";
export type { CopySection, Line, Mode, Scope, Tag } from "@secretary/manager/src/rules.ts";
export type { RuleView } from "@secretary/manager/src/policy.ts";
export type { AvatarView } from "@secretary/manager/src/avatars.ts";
export type { HistoryView } from "@secretary/manager/src/history.ts";
export type { StreamGive, StreamLang, StreamsView } from "@secretary/manager/src/streams.ts";
import type { StreamGive } from "@secretary/manager/src/streams.ts";
export type { YoutubeView } from "@secretary/manager/src/youtube.ts";
export type { Channel, Subscription } from "@secretary/youtube";
import type { Subscription } from "@secretary/youtube";
export type { ProfileLocale } from "@secretary/manager/src/collections.ts";
import type { ProfileLocale } from "@secretary/manager/src/collections.ts";

export interface CollectionsInfo {
  /** False without a TMDB key on the server. */
  ready: boolean;
  regions: string[];
  presets: { id: string; title: Record<Lang, string>; about: Record<Lang, string>; emoji: string[] }[];
  locales: ProfileLocale[];
}
import type { AppPreset, NuvioApp } from "@secretary/manager/src/apps.ts";
import type { HomeCard } from "@secretary/manager/src/home.ts";
import type { Outcome, Plan, Target } from "@secretary/manager/src/changes.ts";
import type { CopySection } from "@secretary/manager/src/rules.ts";

/** What can be asked of the profiles. The server plans it, and applies it as planned or not at all. */
/** The TV set-up's sets of collections. */
export type Kit = "anime" | "films" | "balanced" | "general";
export type Order =
  | { do: "rules"; targets?: Target[] }
  | { do: "copy"; from: Target; targets: Target[]; sections: CopySection[]; how: "add" | "replace" }
  | { do: "collections"; targets: Target[]; presets: string[] }
  | { do: "tv"; targets: Target[]; off: boolean; mdblist: Record<string, string>; kit: Record<string, Kit> }
  | { do: "streams"; targets: Target[]; give: Record<string, StreamGive>; keep: Record<string, string>; remove: boolean }
  | { do: "home"; targets: Target[]; cards: Record<string, Partial<Record<HomeCard, boolean>>> }
  | { do: "apps"; targets: Target[]; preset: Record<string, AppPreset>; apps: NuvioApp[] }
  | { do: "youtube"; targets: Target[]; channels: Record<string, Subscription[]> }
  | { do: "undo"; change: string }
  | { do: "look"; target: Target; name?: string; color?: string; avatar?: string | null };

export interface Grant {
  linkId: string;
  profile: number;
}
export interface Family {
  members: (Member & { grants: Grant[] })[];
  invites: Invite[];
}
export interface Event {
  id: number;
  at: number;
  who: string;
  action: string;
  detail: string;
}

/** `code` is a key of the translations (`error-…`). */
export class ApiError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

let onSignedOut = () => {};
/** Called when a call finds the session over. */
export const whenSignedOut = (f: () => void) => void (onSignedOut = f);

export async function api<T>(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("offline");
  }
  const data: unknown = await res.json().catch(() => null);
  if (res.ok) return data as T;
  const code = (data as { error?: string } | null)?.error ?? "server";
  if (res.status === 401 && code === "signed-out") onSignedOut();
  throw new ApiError(code);
}

export const plan = (order: Order) => api<Plan[]>("POST", "/plan", { order });
export const apply = (order: Order, plans: readonly Plan[]) =>
  api<Outcome[]>("POST", "/apply", { order, tokens: Object.fromEntries(plans.flatMap((p) => (p.token ? [[`${p.linkId}/${p.profile}`, p.token]] : []))) });

export async function upload<T>(path: string, file: Blob): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method: "POST", body: file });
  } catch {
    throw new ApiError("offline");
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError((data as { error?: string } | null)?.error ?? (res.status === 413 ? "bad-image" : "server"));
  return data as T;
}
