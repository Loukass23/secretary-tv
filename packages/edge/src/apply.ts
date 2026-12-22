import { canonical, type NuvioClient, type ProfileState, readState, type SourceRow, writeState } from "@secretary/nuvio";

/** The two parts of a profile this Worker may change. */
export interface Shape {
  addons: SourceRow[];
  collections: unknown[];
}
export interface Saved {
  profile: number;
  before: Shape;
  /** The state it left behind, as a hash: undoing over someone's later change is refused. */
  after: string;
}

export const shapeOf = (s: ProfileState): Shape => ({ addons: s.addons, collections: s.collections });
export async function hashOf(s: Shape): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical({ addons: s.addons, collections: s.collections })));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Writes `to` only over the exact state that was looked at (`expect`), keeps the old one, and reads it back. */
export async function apply(c: NuvioClient, { profile, expect, to }: { profile: number; expect: string; to: Shape }, save: (s: Saved) => void) {
  const before = await readState(c, profile);
  if ((await hashOf(shapeOf(before))) !== expect) throw new Error("the profile changed meanwhile: nothing was written");
  // Nuvio's lists are replaced whole: an empty one here is a mistake, not a wish.
  if (!to.addons?.length || !to.collections?.length) throw new Error("this would empty a list: nothing was written");
  const after: ProfileState = { ...before, addons: to.addons, collections: to.collections };
  save({ profile, before: shapeOf(before), after: await hashOf(to) });
  await writeState(c, profile, before, after, "secretary-edge");
  const kept = (await hashOf(shapeOf(await readState(c, profile)))) === (await hashOf(to));
  return { status: kept ? "done" : "not-kept", addons: to.addons.length, collections: to.collections.length };
}
