// The Profile page: the avatar in the header opens it (it replaced the avatar's menu, whose items are the column on the
// left). On the right: numbers (Simkl's when it is connected, else what this TV has marked), friends and their invites
// (friends.ts, on the party Worker), what is in progress, and the linked accounts. Glass surfaces side by side, focus by
// the glass's own sheet; the friend menu is one panel over the page.
import { watchedCounts } from "@secretary/catalog-kit/src/lib/resume.ts";
import { simklStats } from "@secretary/catalog-kit/src/lib/simkl.ts";
import { type FriendView, type Invite, showFriendCode } from "@secretary/party/src/client.ts";
import type { SimklStats } from "@secretary/simkl";
import { friendLine, profileStats } from "./profile-lines.ts";
import { getTvInputBridge, rowView, useKeys } from "@secretary/tv-kit";
import { Glass, MediaTile } from "@secretary/tv-kit/src/glass/index.ts";
import { useEffect, useState } from "preact/hooks";
import { simkl } from "./accounts-settings.tsx";
import { addFriend, friendsAvailable, friendsState, inviteFriend, onFriends, removeFriend, syncFriends, turnFriendsOn } from "./friends.ts";
import { HEADER_PROFILE } from "./nest-nav.ts";
import { type PanelHeader, usePanelHeader } from "./panel-header.tsx";

export interface ProfileLine {
  label: string;
  value: string;
  run: () => void;
}

export interface ProfileRecent {
  poster: string;
  title: string;
  sub?: string;
  open: () => void;
}

export interface ProfileProps {
  header: PanelHeader;
  person: { name: string; color?: string; img?: string };
  /** The avatar menu's items (Switch profile, TV settings, theme…); `onMenu(i)` runs one. */
  menu: string[];
  onMenu: (i: number) => void;
  accounts: ProfileLine[];
  recent: ProfileRecent[];
  onJoinRoom: (code: string) => void;
  flash: (text: string) => void;
  onClose: () => void;
}

type Zone = "menu" | "friends" | "recent" | "accounts";
const ADD = "Add a friend";
const L = { x: 80, w: 500 };
const R = { x: 640, w: 1200 };
const TILE = { w: 280, h: 140, gap: 20 };
const POSTER = { w: 150, h: 225, gap: 20 };

type Pal = { kind: "invite"; invite: Invite } | { kind: "friend"; friend: FriendView } | { kind: "add" };

export function ProfilePage({ header, person, menu, onMenu, accounts, recent, onJoinRoom, flash, onClose }: ProfileProps) {
  const head = usePanelHeader(header, HEADER_PROFILE);
  const [, redraw] = useState(0);
  const [stats, setStats] = useState<SimklStats | null>(null);
  const [zone, setZone] = useState<Zone>("menu");
  const [at, setAt] = useState(0);
  const [sheet, setSheet] = useState<{ friend: FriendView; at: number } | null>(null);
  const [typing, setTyping] = useState(false);

  useEffect(() => {
    turnFriendsOn();
    const off = onFriends(() => redraw((n) => n + 1));
    const s = simkl();
    if (s) void simklStats(s).then(setStats);
    // While the page is open, friends' lines stay fresh.
    const t = setInterval(() => void syncFriends(), 30_000);
    return () => {
      off();
      clearInterval(t);
      getTvInputBridge().close();
    };
  }, []);

  const fs = friendsState();
  const data = fs.phase === "ready" ? fs.data : fs.phase === "failed" ? fs.data : undefined;
  const pals: Pal[] = [
    ...(data?.invites ?? []).map((invite) => ({ kind: "invite" as const, invite })),
    ...(data?.friends ?? []).map((friend) => ({ kind: "friend" as const, friend })),
    { kind: "add" as const },
  ];
  const items = [...menu, ADD];
  const counts: Record<Zone, number> = { menu: items.length, friends: pals.length, recent: recent.length, accounts: accounts.length };
  const right: Zone[] = (["friends", "recent", "accounts"] as const).filter((z) => counts[z] > 0);

  const typeCode = () => {
    if (!friendsAvailable()) return flash("Sign in to Nuvio first: friends know you by your profile");
    setTyping(true);
    const ok = getTvInputBridge().open("", {
      onCommit: (raw) => {
        setTyping(false);
        void addFriend(raw).then(flash);
      },
      onCancel: () => setTyping(false),
    });
    if (!ok) {
      setTyping(false);
      flash("The TV keyboard isn't available here");
    }
  };

  const sheetLines = (f: FriendView) => [...(f.room ? ["Join their party"] : []), "Invite to my party", "Remove friend"];
  const runSheet = (f: FriendView, label: string) => {
    setSheet(null);
    if (label === "Join their party" && f.room) return onJoinRoom(f.room);
    if (label === "Invite to my party") return void inviteFriend(f.code, f.name).then(flash);
    if (label === "Remove friend") return void removeFriend(f.code, f.name).then(flash);
  };

  const press = () => {
    if (zone === "menu") return at === items.length - 1 ? typeCode() : onMenu(at);
    if (zone === "recent") return recent[at]?.open();
    if (zone === "accounts") return accounts[at]?.run();
    const p = pals[at];
    if (!p) return;
    if (p.kind === "add") return typeCode();
    if (p.kind === "invite") {
      void syncFriends(p.invite.at);
      return onJoinRoom(p.invite.room);
    }
    setSheet({ friend: p.friend, at: 0 });
  };

  useKeys(!typing, (key) => {
    if (head.key(key)) return;
    if (sheet) {
      const lines = sheetLines(sheet.friend);
      if (key === "Back") return void setSheet(null);
      if (key === "Up" || key === "Down") return void setSheet({ ...sheet, at: Math.max(0, Math.min(lines.length - 1, sheet.at + (key === "Up" ? -1 : 1))) });
      if (key === "Enter") return runSheet(sheet.friend, lines[sheet.at]);
      return;
    }
    if (key === "Back") return void onClose();
    if (key === "Enter") return press();
    const go = (z: Zone, i = 0) => {
      setZone(z);
      setAt(Math.min(i, counts[z] - 1));
    };
    if (zone === "menu") {
      if (key === "Up") return at === 0 ? head.enter() : setAt(at - 1);
      if (key === "Down") return setAt(Math.min(items.length - 1, at + 1));
      if (key === "Right" && right.length) return go(right[0]);
      return;
    }
    const r = right.indexOf(zone);
    if (key === "Left") return at === 0 ? go("menu", Math.min(at, items.length - 1)) : setAt(at - 1);
    if (key === "Right") return setAt(Math.min(counts[zone] - 1, at + 1));
    if (key === "Up") return r === 0 ? head.enter() : go(right[r - 1], at);
    if (key === "Down" && r < right.length - 1) return go(right[r + 1], at);
    return false;
  });

  const focus = (z: Zone, i: number) => head.head == null && !sheet && zone === z && at === i;
  const numbers = profileStats(stats, watchedCounts(), recent.length);
  const code = data ? showFriendCode(data.code) : fs.phase === "failed" ? "—" : "…";
  // Rows slide so the focused tile is in the middle.
  const shift = (z: Zone, w: number, gap: number) => (zone === z ? rowView(at, counts[z], w + gap, w, R.w).shift : 0);
  let y = 180;
  const statsY = y;
  y += 150 + 90;
  const friendsY = y;
  y += TILE.h + 90;
  const recentY = y;
  if (recent.length) y += POSTER.h + 55;
  const accountsY = y;

  return (
    <>
      {head.view}
      <Glass x={L.x} y={180} w={L.w} h={300} class="nest-me">
        <span class="nest-me-disc" style={{ background: person.color }}>
          {person.img ? <img src={person.img} alt="" /> : (person.name[0] ?? "?").toUpperCase()}
        </span>
        <b>{person.name}</b>
        <small>Friend code</small>
        <em>{code}</em>
      </Glass>
      {items.map((label, i) => (
        <Glass key={label} x={L.x} y={510 + i * 76} w={L.w} h={64} focused={focus("menu", i)} class="nest-me-item">
          <span>{label}</span>
        </Glass>
      ))}
      {numbers.map((s, i) => (
        <Glass key={s.label} x={R.x + i * (TILE.w + TILE.gap)} y={statsY} w={TILE.w} h={150} class="nest-me-stat">
          <b>{s.value}</b>
          <small>{s.label}</small>
        </Glass>
      ))}
      <span class="nest-me-label" style={{ left: `${R.x}px`, top: `${friendsY - 40}px` }}>
        Friends{fs.phase === "failed" ? ` · ${fs.why}` : ""}
      </span>
      <div class="nest-me-row" style={{ left: `${R.x}px`, top: `${friendsY}px`, width: `${R.w}px`, height: `${TILE.h}px` }}>
        <div style={{ transform: `translate3d(${-shift("friends", TILE.w, TILE.gap)}px,0,0)` }}>
          {pals.map((p, i) => (
            <Glass key={p.kind === "friend" ? p.friend.code : p.kind === "invite" ? `i${p.invite.at}` : "add"} x={i * (TILE.w + TILE.gap)} y={0} w={TILE.w} h={TILE.h} page={[R.x + i * (TILE.w + TILE.gap), friendsY]} focused={focus("friends", i)} class={`nest-me-pal${p.kind === "invite" ? " is-invite" : ""}`}>
              {p.kind === "add" ? (
                <>
                  <b>＋ Add a friend</b>
                  <small>Type their friend code</small>
                </>
              ) : p.kind === "invite" ? (
                <>
                  <b>{p.invite.name} invites you</b>
                  <small>{p.invite.title || "A watch party"} · OK to join</small>
                </>
              ) : (
                <>
                  <b>
                    <i class={p.friend.online ? "is-on" : ""} style={{ background: p.friend.color }} />
                    {p.friend.name}
                  </b>
                  <small>{friendLine(p.friend)}</small>
                </>
              )}
            </Glass>
          ))}
        </div>
      </div>
      {recent.length > 0 && (
        <>
          <span class="nest-me-label" style={{ left: `${R.x}px`, top: `${recentY - 40}px` }}>
            Continue watching
          </span>
          <div class="nest-me-row" style={{ left: `${R.x}px`, top: `${recentY}px`, width: `${R.w}px`, height: `${POSTER.h}px` }}>
            <div style={{ transform: `translate3d(${-shift("recent", POSTER.w, POSTER.gap)}px,0,0)` }}>
              {recent.map((r, i) => (
                <MediaTile key={r.title + i} x={i * (POSTER.w + POSTER.gap)} y={0} w={POSTER.w} h={POSTER.h} src={r.poster} focused={focus("recent", i)} />
              ))}
            </div>
          </div>
        </>
      )}
      {accounts.map((a, i) => (
        <Glass key={a.label} x={R.x + i * 400} y={accountsY} w={380} h={80} focused={focus("accounts", i)} class="nest-me-acct">
          <b>{a.label}</b>
          <small>{a.value}</small>
        </Glass>
      ))}
      {sheet && (
        <Glass x={1180} y={360} w={560} h={96 + sheetLines(sheet.friend).length * 64} class="nest-me-sheet">
          <span class="nest-kicker">{sheet.friend.name}</span>
          {sheetLines(sheet.friend).map((l, i) => (
            <div key={l} class={`nest-me-line${sheet.at === i ? " is-focus" : ""}`}>
              {l}
            </div>
          ))}
        </Glass>
      )}
    </>
  );
}
