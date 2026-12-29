// Nest's "Watch together" (docs/watch-party.md): type the code a friend's TV shows, see what the party is watching,
// and open the catalog app that plays it, on that title, joining the room (the launch payload's `room`).
import { contentApp, normalizeCode, partyErrorText, type RoomSummary, roomTitle } from "@secretary/party/src/client.ts";
import { getTvInputBridge, tr, trn, useKeys } from "@secretary/tv-kit";
import { ButtonRow, Glass, Kicker } from "@secretary/tv-kit/src/glass/index.ts";
import { useEffect, useState } from "preact/hooks";
import { cloud, partyApi } from "./cloud.ts";
import { HEADER_PARTY } from "./nest-nav.ts";
import { type PanelHeader, usePanelHeader } from "./panel-header.tsx";

const PANEL = { x: 360, y: 200, w: 1200, h: 680 };

type Step =
  | { kind: "idle"; note?: string }
  | { kind: "typing" }
  | { kind: "checking"; code: string }
  | { kind: "found"; room: RoomSummary };

const STATE_TEXT: Record<RoomSummary["state"], string> = {
  paused: "Paused",
  waiting: "Starting soon",
  playing: "Playing now",
  ended: "Ended",
};

export function WatchTogether({
  onClose,
  onJoinHere,
  header,
}: {
  onClose: () => void;
  /** Secretary's one header over the panel (panel-header.tsx). */
  header: PanelHeader;
  /** Join the room in Secretary's own catalog. */
  onJoinHere: (open: { type: "movie" | "series" | "anime"; title: { id: string; name: string }; room: string }) => void;
}) {
  const [step, setStep] = useState<Step>(() =>
    !partyApi.configured
      ? { kind: "idle", note: tr("Watch together is not set up in this build.") }
      : cloud.session.signedIn()
        ? { kind: "idle" }
        : { kind: "idle", note: tr("Sign in to Nuvio first: the party knows you by your profile.") },
  );
  const [focus, setFocus] = useState(0);
  const head = usePanelHeader(header, HEADER_PARTY);
  const ready = partyApi.configured && cloud.session.signedIn();

  const look = (raw: string) => {
    const code = normalizeCode(raw);
    if (!code) return setStep({ kind: "idle", note: raw.trim() ? tr('"{code}" is not a party code: six letters and digits.', { code: raw.trim() }) : undefined });
    setStep({ kind: "checking", code });
    partyApi.summary(code).then(
      (room) => {
        setStep(room.state === "ended" ? { kind: "idle", note: tr("That party has ended.") } : { kind: "found", room });
        setFocus(0);
      },
      (e) => setStep({ kind: "idle", note: tr(partyErrorText(e)) }),
    );
  };

  const type = () => {
    setStep({ kind: "typing" });
    const ok = getTvInputBridge().open("", {
      label: "Party code",
      onCommit: look,
      onCancel: () => setStep({ kind: "idle" }),
    });
    if (!ok) setStep({ kind: "idle", note: tr("The TV keyboard isn't available here.") });
  };

  // The panel opens on its first button: the TV's own keyboard covers the lower half of the screen, so it opens only
  // when the viewer chooses "Type a code" (the review's screen 26). Leaving closes it.
  useEffect(() => () => getTvInputBridge().close(), []);

  const join = (room: RoomSummary) => {
    const { type: kind, titleId } = contentApp(room.contentId);
    onJoinHere({ type: kind, title: { id: titleId, name: roomTitle(room.title) }, room: room.code });
  };

  const buttons = step.kind === "found" ? [tr("Join the party"), tr("Another code")] : ready ? [tr("Type a code")] : [];

  useKeys(step.kind !== "typing", (key) => {
    if (head.key(key)) return;
    if (key === "Back") return void onClose();
    if (key === "Up") return void head.enter();
    if (key === "Left") return void setFocus((f) => Math.max(0, f - 1));
    if (key === "Right") return void setFocus((f) => Math.min(buttons.length - 1, f + 1));
    if (key === "Enter") {
      if (step.kind === "found" && focus === 0) return join(step.room);
      if (buttons.length) type();
      return;
    }
    return false;
  });

  const status =
    step.kind === "typing"
      ? tr("Type the code on the TV keyboard")
      : step.kind === "checking"
        ? tr("Looking for {code}…", { code: step.code })
        : step.kind === "found"
          ? `${trn(step.room.members, "{n} watching [one]", "{n} watching")} · ${tr(STATE_TEXT[step.room.state])}`
          : (step.note ?? "");

  return (
    <>
    {head.view}
    <Glass {...PANEL} class="nest-account nest-party">
      <div class="nest-party-text">
        <Kicker>{tr("Watch together")}</Kicker>
        <h1>{step.kind === "found" ? step.room.title || tr("A party") : tr("Join a party")}</h1>
        <p class="nest-signin-note">
          {step.kind === "found"
            ? tr("Code {code}. Everyone plays the same release from their own debrid account; play, pause and seek are shared.", { code: step.room.code })
            : tr("The host's TV shows a six-character code in its Watch together panel. Type it here to join on this TV, with this profile.")}
        </p>
        <div class="nest-signin-status">{status}</div>
      </div>
      <ButtonRow x={60} y={PANEL.h - 112} items={buttons.map((label, i) => ({ id: label, label, primary: i === 0 }))} focusIndex={head.head == null ? focus : -1} />
    </Glass>
    </>
  );
}
