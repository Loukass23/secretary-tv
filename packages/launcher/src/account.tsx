// Nest's account screens (docs/nuvio-cloud.md): sign in to Nuvio with a QR code or email and password, and pick
// a profile. Both sit on the glass page in place of the home screen; Back returns to it.
import {
  avatarCatalog,
  avatarImage,
  listProfiles,
  NuvioError,
  type Profile,
  type QrLogin,
  signInPassword,
  startQrLogin,
  verifyPin,
  waitForQrLogin,
} from "@secretary/nuvio";
import { getTvInputBridge, tr, useKeys, useLanguage } from "@secretary/tv-kit";
import { ButtonRow, Glass, Kicker } from "@secretary/tv-kit/src/glass/index.ts";
import { useEffect, useRef, useState } from "preact/hooks";
import { accounts, leaveAccount } from "./cloud.ts";
import { firstRow, type PickerAt, pickerStep, ROWS_SHOWN, tileWidth } from "./picker-nav.ts";
import { QrCode } from "./qr.tsx";

const PANEL = { x: 300, y: 150, w: 1320, h: 780 };

type QrState = { phase: "starting" } | { phase: "waiting"; login: QrLogin } | { phase: "error"; message: string };

const message = (e: unknown) =>
  e instanceof NuvioError && e.status === 400 ? tr("Wrong email or password") : tr("Nuvio Cloud can't be reached right now");

export function SignIn({ onDone, onClose }: { onDone: (account: string) => void; onClose: () => void }) {
  useLanguage();
  // Signs in apart from the accounts already here, then hands the session over.
  const [guest] = useState(() => accounts.guest());
  const done = () => onDone(accounts.adopt(guest.session.get()!));
  const [qr, setQr] = useState<QrState>({ phase: "starting" });
  const [focus, setFocus] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // One QR login at a time; an expired one is replaced by a new one, and leaving the screen stops polling.
  useEffect(() => {
    const ac = new AbortController();
    setQr({ phase: "starting" });
    (async () => {
      try {
        const login = await startQrLogin(guest, { deviceName: "Secretary TV" });
        if (ac.signal.aborted) return;
        setQr({ phase: "waiting", login });
        const outcome = await waitForQrLogin(guest, login, { signal: ac.signal });
        if (ac.signal.aborted) return;
        if (outcome === "signed-in") return done();
        setAttempt((n) => n + 1);
      } catch (e) {
        if (!ac.signal.aborted) setQr({ phase: "error", message: message(e) });
      }
    })();
    return () => ac.abort();
  }, [attempt]);

  const typeCredentials = () => {
    const bridge = getTvInputBridge();
    setNote(tr("Type your Nuvio email on the TV keyboard"));
    setTyping(true);
    const ok = bridge.open("", {
      onCommit: (email) => {
        if (!email.trim()) return void (setTyping(false), setNote(null));
        setNote(tr("Now your password"));
        // The keyboard closes as it commits; open the next field once it has.
        setTimeout(() => {
          bridge.open("", {
            onCommit: (password) => {
              setTyping(false);
              if (!password) return setNote(null);
              setNote(tr("Signing in…"));
              signInPassword(guest, email, password).then(done, (e) => setNote(message(e)));
            },
            onCancel: () => (setTyping(false), setNote(null)),
          });
        }, 0);
      },
      onCancel: () => (setTyping(false), setNote(null)),
    });
    if (!ok) {
      setTyping(false);
      setNote(tr("The TV keyboard isn't available here; use the QR code"));
    }
  };

  useKeys(!typing, (key) => {
    if (key === "Left" || key === "Up") return void setFocus(0);
    if (key === "Right" || key === "Down") return void setFocus(1);
    if (key === "Enter") {
      if (qr.phase === "error" && focus === 1) return void setAttempt((n) => n + 1);
      return void (focus === 0 ? typeCredentials() : onClose());
    }
    if (key === "Back") return void onClose();
    return false;
  });

  const status =
    note ??
    (qr.phase === "starting" ? tr("Getting a code…") : qr.phase === "error" ? qr.message : tr("Waiting for your phone…"));
  const buttons = [tr("Use email & password"), qr.phase === "error" ? tr("Try again") : tr("Not now")];

  return (
    <Glass {...PANEL} class="nest-account">
      <div class="nest-signin">
        <div class="nest-qr-box">
          {qr.phase === "waiting" ? <QrCode text={qr.login.url} size={440} /> : <div class="nest-qr-wait" />}
        </div>
        <div class="nest-signin-text">
          <Kicker>{tr("Nuvio account")}</Kicker>
          <h1>{tr("Sign in to Nuvio")}</h1>
          <ol>
            <li>{tr("Scan the code with your phone")}</li>
            <li>{tr("Sign in on nuvio.tv")}</li>
            <li>{tr("Approve “Secretary TV”")}</li>
          </ol>
          <p class="nest-signin-note">{tr("Continue Watching, your library, addons and plugins follow your Nuvio profile on every app and device.")}</p>
          <div class="nest-signin-status">{status}</div>
        </div>
      </div>
      <ButtonRow x={60} y={PANEL.h - 112} items={buttons.map((label, i) => ({ id: label, label, primary: i === 0 }))} focusIndex={focus} />
    </Glass>
  );
}

const TILE = { max: 220, gap: 40, small: 170 };
const ROW_H = 275;
/** The account rows, inside the panel. */
const AREA = { x: 60, y: 190, w: PANEL.w - 120 };
/** Two rows need a taller panel. */
const TALL = { ...PANEL, y: 80, h: 920 };
const whose = (name: string) => (/s$/i.test(name) ? tr("{name}’ account", { name }) : tr("{name}’s account", { name }));

interface PickerRow {
  id: string;
  profiles: Profile[];
  /** Its session ended, on Nuvio or for want of use: the row has one tile, to sign in again. */
  ended: boolean;
}

const readRows = (): PickerRow[] => accounts.all().map((a) => ({ id: a.id, profiles: a.profiles, ended: !a.client.session.signedIn() }));

export function Profiles({ start, asked, must, locked, onPicked, onSignIn, onSignedOut, onClose }: {
  /** The account to start on: the one just signed in. */
  start?: string;
  /** Picked on a phone: as if the remote had pressed OK on it, so its PIN is asked for at once. */
  asked?: { account: string; index: number };
  /** Asked at start: Back does not leave without a choice. */
  must?: boolean;
  /** A child watched last: no Sign out and no Add account until someone else is picked. */
  locked?: boolean;
  onPicked: (account: string, p: Profile) => void;
  /** Another account, or one whose session ended. */
  onSignIn: () => void;
  /** An account left this TV. */
  onSignedOut: () => void;
  onClose: () => void;
}) {
  useLanguage();
  const [rows, setRows] = useState(readRows);
  const [images, setImages] = useState<ReadonlyMap<string, string>>(new Map());
  const active = accounts.activeId();
  const watching = (r: PickerRow, p: Profile) => r.id === active && p.index === accounts.client().session.profile();
  /** On who is watching, or watched last. */
  const first = (list: PickerRow[]): PickerAt => {
    const row = Math.max(0, list.findIndex((r) => r.id === (start ?? active ?? accounts.last)));
    const index = accounts.all()[row]?.client.session.profile();
    return { row, col: Math.max(0, list[row]?.profiles.findIndex((p) => p.index === index) ?? 0) };
  };
  const [at, setAt] = useState<PickerAt>(() => first(rows));
  /** Until a key moves it, focus follows the lists as they come. */
  const moved = useRef(false);
  const [note, setNote] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  /** The account whose Sign out was pressed once. */
  const [leaving, setLeaving] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    // Each on its own: one that fails or was signed out says nothing about the others.
    for (const { id, client } of accounts.all()) {
      if (!client.session.signedIn()) continue;
      listProfiles(client).then(
        (list) => {
          accounts.keepProfiles(id, list);
          if (!live) return;
          const next = readRows();
          setRows(next);
          if (!moved.current) setAt(first(next));
        },
        () => {
          if (!live) return;
          setRows(readRows());
          if (client.session.signedIn()) setNote(tr("Nuvio Cloud can't be reached right now"));
        },
      );
    }
    void avatarCatalog(accounts.guest()).then((m) => live && setImages(m));
    return () => {
      live = false;
    };
  }, []);

  const cols = rows.map((r) => (r.ended ? 1 : r.profiles.length) + (locked ? 0 : 1));
  const pick = (r: PickerRow, p: Profile) => {
    if (!p.locked || watching(r, p)) return onPicked(r.id, p);
    const client = accounts.all().find((a) => a.id === r.id)?.client;
    if (!client) return;
    setTyping(true);
    setNote(tr("Type {name}'s PIN on the TV keyboard", { name: p.name }));
    const ok = getTvInputBridge().open("", {
      onCommit: (pin) => {
        setTyping(false);
        if (!pin) return setNote(null);
        verifyPin(client, p.index, pin).then(
          (res) =>
            res.unlocked
              ? onPicked(r.id, p)
              : setNote(res.retryAfterSec ? tr("Too many tries; wait {n} s", { n: res.retryAfterSec }) : tr("That PIN isn't right")),
          () => setNote(tr("Couldn't check the PIN")),
        );
      },
      onCancel: () => (setTyping(false), setNote(null)),
    });
    if (!ok) {
      setTyping(false);
      setNote(tr("The TV keyboard isn't available here"));
    }
  };
  useEffect(() => {
    const row = rows.findIndex((r) => r.id === asked?.account && !r.ended);
    const col = rows[row]?.profiles.findIndex((p) => p.index === asked?.index) ?? -1;
    if (col < 0) return;
    moved.current = true;
    setAt({ row, col });
    pick(rows[row], rows[row].profiles[col]);
  }, []);
  const leave = (r: PickerRow) => {
    if (leaving !== r.id) {
      setLeaving(r.id);
      return setNote(tr("OK again signs out and forgets this account's home and settings on this TV"));
    }
    setLeaving(null);
    setNote(null);
    leaveAccount(r.id);
    const left = readRows();
    setRows(left);
    setAt({ row: Math.min(at.row, left.length), col: 0 });
    onSignedOut();
  };

  useKeys(!typing, (key) => {
    if (key === "Left" || key === "Right" || key === "Up" || key === "Down") {
      moved.current = true;
      setLeaving(null);
      if (leaving) setNote(null);
      return void setAt((a) => pickerStep(a, key, cols, !locked));
    }
    if (key === "Back") return must && !accounts.activeId() && rows.length ? void setNote(tr("Pick who's watching")) : void onClose();
    if (key === "Enter") {
      const r = rows[at.row];
      if (!r) return void onSignIn();
      if (!locked && at.col === cols[at.row] - 1) return void leave(r);
      return void (r.ended ? onSignIn() : r.profiles[at.col] && pick(r, r.profiles[at.col]));
    }
    return false;
  });

  const several = rows.length > 1;
  const panel = several ? TALL : PANEL;
  const top = firstRow(at.row, rows.length);
  return (
    <Glass {...panel} class="nest-account">
      <div class="nest-profiles-head">
        <Kicker>{several ? tr("Nuvio accounts") : tr("Nuvio account")}</Kicker>
        <h1>{tr("Who's watching?")}</h1>
      </div>
      {rows.map((r, y) => {
        // Rows out of view are not drawn, so the tiles need no clipping and keep their focus ring whole.
        if (y < top || y >= top + ROWS_SHOWN) return null;
        const w = tileWidth(cols[y], AREA.w, TILE.gap, several ? TILE.small : TILE.max);
        const left = AREA.x + (AREA.w - cols[y] * w - (cols[y] - 1) * TILE.gap) / 2;
        const place = (x: number) => ({ left: `${left + x * (w + TILE.gap)}px`, top: `${AREA.y + (several ? 40 + (y - top) * ROW_H : 90)}px`, width: `${w}px`, "--disc": `${several ? 110 : Math.min(180, w)}px` });
        const on = (x: number) => (at.row === y && at.col === x ? " is-focus" : "");
        return [
          several && (
            <Kicker key={`${r.id}:name`} class="nest-profiles-of" style={{ top: `${AREA.y + (y - top) * ROW_H}px` }}>
              {r.profiles[0] ? whose(r.profiles[0].name) : tr("Account {n}", { n: y + 1 })}
            </Kicker>
          ),
          ...(r.ended
            ? [
                <div key={`${r.id}:in`} class={`nest-profile is-action${on(0)}`} style={place(0)}>
                  <span class="nest-profile-disc">↻</span>
                  <b>{tr("Sign in again")}</b>
                  <small>{tr("Nuvio ended the session")}</small>
                </div>,
              ]
            : r.profiles.map((p, x) => {
                const img = avatarImage(p, images);
                return (
                  <div key={`${r.id}:${p.index}`} class={`nest-profile${on(x)}${watching(r, p) ? " is-picked" : ""}`} style={place(x)}>
                    <span class="nest-profile-disc" style={{ background: img ? `${p.color} center / cover url("${img}")` : p.color }}>
                      {img ? null : p.name.charAt(0).toUpperCase()}
                    </span>
                    <b>{p.name}</b>
                    <small>{p.locked ? `🔒 ${tr("PIN")}` : watching(r, p) ? tr("On this TV") : " "}</small>
                  </div>
                );
              })),
          !locked && <div key={`${r.id}:out`} class={`nest-profile is-action${on(cols[y] - 1)}`} style={place(cols[y] - 1)}>
            <span class="nest-profile-disc">⎋</span>
            <b>{tr("Sign out")}</b>
            <small>{tr("of this TV")}</small>
          </div>,
        ];
      })}
      <div class="nest-signin-status nest-profiles-note">
        {note ?? (rows.some((r) => !r.ended && !r.profiles.length) ? tr("Loading profiles…") : "")}
      </div>
      {!locked && (
        <div class="nest-account-foot">
          <ButtonRow items={[{ id: "add", label: rows.length ? tr("Add account") : tr("Sign in to Nuvio") }]} focusIndex={at.row === rows.length ? 0 : -1} />
        </div>
      )}
    </Glass>
  );
}
