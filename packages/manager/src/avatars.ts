import { randomBytes } from "node:crypto";
import sharp from "sharp";
import type { Db } from "./db.ts";
import { type Member, Refused } from "./members.ts";

export interface AvatarView {
  id: string;
  name: string;
  url: string;
  /** `waiting`: a child's upload, until an admin has looked at it. Only its owner and admins see it. */
  status: "ready" | "waiting";
  mine: boolean;
}

export const AVATAR_MAX_BYTES = 5_000_000;
const SIZE = 512;
const PER_MEMBER = 40;

export interface Crop {
  /** The square's left, top and side, as parts of the picture's width, height and shorter side. */
  x: number;
  y: number;
  size: number;
}

/** Redraws the picture as a 512 px square WebP. Nothing of the file itself is kept: no place, camera or date. */
export async function toAvatar(file: Uint8Array, crop: Crop): Promise<Buffer> {
  try {
    const input = sharp(file, { limitInputPixels: 50_000_000, failOn: "error" });
    const { format } = await input.metadata();
    if (format !== "jpeg" && format !== "png" && format !== "webp") throw new Refused(400, "bad-image");
    // Turned upright first: a phone's photo is stored on its side, and the crop was chosen on the upright one.
    const { data, info } = await input.rotate().toBuffer({ resolveWithObject: true });
    const side = Math.max(1, Math.round(Math.min(info.width, info.height) * crop.size));
    const place = (part: number, whole: number) => Math.min(whole - side, Math.max(0, Math.round(part * whole)));
    return await sharp(data)
      .extract({ left: place(crop.x, info.width), top: place(crop.y, info.height), width: side, height: side })
      .resize(SIZE, SIZE)
      .webp({ quality: 84 })
      .toBuffer();
  } catch (e) {
    throw e instanceof Refused ? e : new Refused(400, "bad-image");
  }
}

export function createAvatars({ db, publicUrl, now = Date.now }: { db: Db; publicUrl: string; now?: () => number }) {
  const urlOf = (id: string) => `${publicUrl}/avatars/${id}.webp`;
  type Row = { id: string; member_id: string | null; name: string; status: AvatarView["status"] };
  const row = (id: string) => db.get<Row>("SELECT id, member_id, name, status FROM avatars WHERE id = ?", id);
  const seenBy = (me: Member, r: Row) => r.status === "ready" || r.member_id === me.id || me.role === "admin";
  const view = (me: Member, r: Row): AvatarView => ({ id: r.id, name: r.name, url: urlOf(r.id), status: r.status, mine: r.member_id === me.id });

  return {
    list: (me: Member) => db.all<Row>("SELECT id, member_id, name, status FROM avatars ORDER BY created_at DESC").filter((r) => seenBy(me, r)).map((r) => view(me, r)),
    async add(me: Member, file: Uint8Array, crop: Crop, rawName: string, child: boolean): Promise<AvatarView> {
      if (Number(db.get<{ n: number }>("SELECT count(*) n FROM avatars WHERE member_id = ?", me.id)!.n) >= PER_MEMBER) throw new Refused(409, "too-many-avatars");
      const image = await toAvatar(file, crop);
      // The address is the only lock: a TV cannot sign in to fetch a picture. So it must not be guessable.
      const id = randomBytes(16).toString("hex");
      const status = child && me.role !== "admin" ? "waiting" : "ready";
      db.run("INSERT INTO avatars (id, member_id, name, status, image, created_at) VALUES (?, ?, ?, ?, ?, ?)", id, me.id, rawName.trim().slice(0, 40) || me.name, status, image, now());
      return view(me, row(id)!);
    },
    approve(id: string): string {
      const r = row(id);
      if (!r) throw new Refused(404, "not-found");
      db.run("UPDATE avatars SET status = 'ready' WHERE id = ?", id);
      return r.name;
    },
    remove(me: Member, id: string): void {
      const r = row(id);
      if (!r || !seenBy(me, r)) throw new Refused(404, "not-found");
      if (r.member_id !== me.id && me.role !== "admin") throw new Refused(403, "not-yours");
      db.run("DELETE FROM avatars WHERE id = ?", id);
    },
    /** The address to put on a profile. */
    usable(id: string): string {
      if (row(id)?.status !== "ready") throw new Refused(409, "avatar-waiting");
      return urlOf(id);
    },
    image: (id: string): Uint8Array | undefined => db.get<{ image: Uint8Array }>("SELECT image FROM avatars WHERE id = ? AND status = 'ready'", id)?.image,
    /** For the gallery, where a waiting picture is shown to who may see it. */
    preview(me: Member, id: string): Uint8Array | undefined {
      const r = row(id);
      return r && seenBy(me, r) ? db.get<{ image: Uint8Array }>("SELECT image FROM avatars WHERE id = ?", id)!.image : undefined;
    },
  };
}

export type Avatars = ReturnType<typeof createAvatars>;
