// Brings in the channels a Google account follows (docs/youtube.md): a code for the phone, then the list, all ticked.
import { tr, trn, useKeys, useLanguage } from "@secretary/tv-kit";
import { BirdLoader, ButtonRow, InfoPanel } from "@secretary/tv-kit/src/glass/index.ts";
import type { Channel } from "@secretary/youtube";
import { useEffect, useMemo, useState } from "preact/hooks";
import { usePanelHeader } from "../panel-header.tsx";
import { QrCode } from "../qr.tsx";
import type { AccountRead } from "./api.ts";
import { CHANNEL, CHANNEL_COLS as COLS, ChannelCard } from "./channel-parts.tsx";
import { stepGrid } from "./nav.ts";
import { Grid, PAD, PAGE_W, type ScreenProps } from "./parts.tsx";

const STRIDE = CHANNEL.h + CHANNEL.gap;

export function ImportScreen({ active, lib, api, header, back, flash }: ScreenProps & { flash(m: string): void }) {
  useLanguage();
  const ph = usePanelHeader(header, -1);
  const [code, setCode] = useState<AccountRead["code"] | null>(null);
  const [list, setList] = useState<Channel[] | null>(null);
  const [had, setHad] = useState(0);
  const [failed, setFailed] = useState<"" | "code" | "youtube">("");
  const [tries, setTries] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    const live = () => !stop.signal.aborted;
    setCode(null);
    setFailed("");
    api
      .account(stop.signal)
      .then(async (r) => {
        if (live()) setCode(r.code ?? null);
        const all = await r.channels;
        if (!live()) return;
        if (!all) return setFailed("code");
        const fresh = all.filter((c) => !lib.follows(c.id));
        setHad(all.length - fresh.length);
        setCode(null);
        setList(fresh);
      })
      .catch(() => live() && setFailed("youtube"));
    return () => stop.abort();
  }, [tries]);

  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const picked = useMemo(() => (list ?? []).filter((c) => !off.has(c.id)), [list, off]);
  const buttons = failed
    ? [{ id: "again", label: tr("Try again"), run: () => setTries((n) => n + 1) }]
    : list?.length
      ? [
          {
            id: "follow",
            label: trn(picked.length, "Follow {n} channel", "Follow {n} channels"),
            primary: true,
            run() {
              if (!picked.length) return;
              lib.followAll(picked);
              flash(trn(picked.length, "{n} channel followed", "{n} channels followed"));
              back();
            },
          },
          { id: "all", label: picked.length ? tr("Untick all") : tr("Tick all"), run: () => setOff(picked.length ? new Set(list.map((c) => c.id)) : new Set()) },
        ]
      : [];
  /** `at` -1: the buttons. */
  const [at, setAt] = useState(-1);
  const [button, setButton] = useState(0);
  const n = list?.length ?? 0;
  const mine = active && ph.head === null;
  useKeys(active, (key, e) => {
    if (ph.key(key)) return;
    if (key === "Back") return back();
    if (key === "Enter") {
      if (e.repeat) return;
      if (at < 0) return buttons[Math.min(button, buttons.length - 1)]?.run();
      const { id } = list![at];
      return setOff((s) => new Set(s.has(id) ? [...s].filter((x) => x !== id) : [...s, id]));
    }
    if (key !== "Left" && key !== "Right" && key !== "Up" && key !== "Down") return false;
    if (at < 0) {
      if (key === "Up") ph.enter();
      else if (key === "Down") n && setAt(0);
      else setButton((b) => Math.max(0, Math.min(buttons.length - 1, b + (key === "Right" ? 1 : -1))));
      return;
    }
    const to = stepGrid(at, key, n, COLS);
    setAt(to === "up" ? -1 : to);
  });

  const said = failed
    ? { title: failed === "code" ? tr("The code ran out or was refused") : tr("YouTube is not answering"), meta: undefined }
    : list
      ? { title: n ? trn(n, "{n} channel to bring in", "{n} channels to bring in") : tr("Nothing to bring in"), meta: [had ? trn(had, "{n} is followed already", "{n} are followed already") : "", n ? tr("OK on a channel takes it out") : ""] }
      : { title: tr("Your YouTube subscriptions"), meta: code ? tr("Secretary reads the list once, and does not stay signed in.") : undefined };
  return (
    <>
      {ph.view}
      <InfoPanel x={PAD} y={150} w={1000} kicker={tr("From Google")} {...said} />
      {buttons.length > 0 && (
        <div class="yt-bar">
          <ButtonRow items={buttons} focusIndex={mine && at < 0 ? Math.min(button, buttons.length - 1) : -1} />
        </div>
      )}
      {!list && !failed && !code && <BirdLoader />}
      {code && (
        <div class="yt-code">
          <QrCode text={code.url} size={300} />
          <div>
            <small>{tr("On your phone, open")}</small>
            <b>{code.url.replace(/^https?:\/\/(www\.)?/, "")}</b>
            <small>{tr("and enter")}</small>
            <strong>{code.userCode}</strong>
          </div>
        </div>
      )}
      {list && (
        <Grid
          x={PAD}
          y={300}
          w={PAGE_W}
          n={n}
          cols={COLS}
          stride={STRIDE}
          below={5}
          at={Math.max(0, at)}
          tile={(i) => {
            const c = list[i];
            return <ChannelCard key={c.id} x={(i % COLS) * (CHANNEL.w + CHANNEL.gap)} y={Math.floor(i / COLS) * STRIDE} name={c.name} face={c.avatar} lines={[]} picked={!off.has(c.id)} quiet={off.has(c.id)} focused={mine && at === i} />;
          }}
        />
      )}
    </>
  );
}
