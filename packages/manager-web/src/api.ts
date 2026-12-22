import type { AccountView, PendingState } from "@secretary/manager/src/links.ts";
import type { Backup } from "@secretary/manager/src/backups.ts";
import type { Invite, Lang, Member, Role } from "@secretary/manager/src/members.ts";

export type { AccountView, Backup, Invite, Lang, Member, PendingState, Role };
export type { ProfileView, SourceView } from "@secretary/manager/src/links.ts";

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
