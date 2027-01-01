// Secretary's page-tailored bottom Assistant Dock and full-screen Conversation view.
import { ratingLabel } from "@secretary/catalog-kit/src/lib/cinemeta.ts";
import { tr } from "@secretary/tv-kit";
import { Button, MediaTile, VoiceWave, WAVE_ORB, WAVE_ORB_LISTEN, type WaveState } from "@secretary/tv-kit/src/glass/index.ts";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { posterUrl, type SearchResult } from "./apps.ts";
import type { TailoredAssistant } from "./assistant-context.ts";
import type { AssistantTurn } from "./assistant.ts";
import type { ConversationFocus } from "./conversation-nav.ts";
import type { AudioRouteState } from "./voice.ts";

export const MAX_INLINE_RESULTS = 6;
const POSTER_W = 172;
const POSTER_H = 258;
const POSTER_GAP = 22;
const THREAD_H = 696;
const KIND_TAG: Record<SearchResult["type"], string> = { movie: "Film", series: "Series", anime: "Anime" };

const Orb = ({ cls, cool }: { cls: string; cool?: boolean }) => (
  <span class={cls} style={{ backgroundImage: cool ? WAVE_ORB_LISTEN : WAVE_ORB }} />
);

function audioBadgeText(a: AudioRouteState): string {
  return a.bluetooth ? tr("Bluetooth AI audio") : a.roomMic || a.sinkId ? tr("Room speakerphone") : a.hasMic ? tr("Microphone ready") : tr("Remote & keyboard");
}

export interface AssistantDockProps {
  wave: WaveState;
  status: string;
  reply: string;
  tailored: TailoredAssistant;
  focused: boolean;
  focusIndex: number;
  compact: boolean;
  hidden: boolean;
  listening: boolean;
  /** The build can listen; without it the first button opens the keyboard. */
  canListen: boolean;
  audio: AudioRouteState;
}

/** How long the remote rests on something before the assistant has a word to say about it. */
export const REST_MS = 4_000;

/** Whether no key was pressed for `REST_MS`, while `on`. */
function useRested(on: boolean): boolean {
  const [rested, setRested] = useState(false);
  useEffect(() => {
    if (!on) return;
    let t: ReturnType<typeof setTimeout>;
    const wait = () => {
      clearTimeout(t);
      setRested(false);
      t = setTimeout(() => setRested(true), REST_MS);
    };
    wait();
    document.addEventListener("keydown", wait, true);
    return () => {
      document.removeEventListener("keydown", wait, true);
      clearTimeout(t);
      setRested(false);
    };
  }, [on]);
  return on && rested;
}

/**
 * The assistant at the bottom of the screens. At rest it is a ball and nothing more: it says nothing while the remote
 * moves. Once the remote has rested on something, it opens and suggests what to ask about it; the next key closes it.
 * While it listens, thinks or answers it is open with what it is doing, and the ball has gone up into the wave's: there is
 * one at a time. With the remote on it, its bar takes its place.
 */
export function AssistantDock({ wave, status, reply, tailored, focused, focusIndex, compact, hidden, listening, canListen, audio }: AssistantDockProps) {
  const busy = wave !== "idle";
  const active = focused || busy;
  const chips = tailored.dockChips;
  const working = busy || !!status;
  const open = (useRested(!focused && !hidden && !working) || working) && !focused;
  // What it says is set as it opens and stays while it closes: only its own work changes it in between.
  const said = useRef({ open: false, badge: "", line: "", busy });
  if (open && (working || !said.current.open)) said.current = { open, badge: tailored.badge, line: status || (busy && reply ? reply : tailored.hint), busy };
  said.current.open = open;

  return (
    <div class={`nest-dock-wrap${compact ? " is-compact" : ""}${active ? " is-active" : ""}${focused ? " is-focused" : ""}${hidden ? " is-hidden" : ""}`}>
      <div class={`nest-dock-wave${active ? " is-shown" : ""}`}>
        <VoiceWave x={0} y={0} w={1920} h={84} state={wave} />
      </div>
      <div class={`nest-dock-tell${open ? " is-open" : ""}${busy ? " is-busy" : ""}${focused ? " is-out" : ""}`}>
        <i class="nest-dock-plate" />
        <Orb cls="nest-dock-orb" cool={listening} />
        <div class={`nest-dock-words${said.current.busy ? " is-alone" : ""}`}>
          <span class="nest-dock-badge">{said.current.badge}</span>
          <span class={`nest-dock-line${busy ? " is-live" : ""}`}>{said.current.line}</span>
          {audio.bluetooth && <span class="nest-dock-bt">BT</span>}
        </div>
      </div>
      <div class={`nest-dock-bar${focused ? " is-in" : ""}`}>
        <div class="nest-dock-head">
          <span class="nest-dock-badge">{tailored.badge}</span>
          <span class="nest-dock-sub">{status || tailored.hint}</span>
        </div>
        <div class="nest-dock-items">
          <Button small primary focused={focusIndex === 0} lead={<Orb cls="nest-chip-dot" cool={listening} />} label={!canListen ? tr("Type") : listening ? tr("Stop listening") : tr("Speak")} />
          {chips.map((c, idx) => (
            <Button key={c} small focused={focusIndex === idx + 1} label={c} />
          ))}
          <Button small focused={focusIndex === chips.length + 1} label={tr("Conversation")} />
        </div>
      </div>
    </div>
  );
}

export interface ConversationOverlayProps {
  open: boolean;
  turns: readonly AssistantTurn[];
  wave: WaveState;
  status: string;
  listening: boolean;
  asking: boolean;
  /** What is understood so far, while it is being said. */
  said?: string;
  pendingPrompt?: string;
  tailored: TailoredAssistant;
  focus: ConversationFocus;
  audio: AudioRouteState;
  speakOn: boolean;
  canSpeak: boolean;
  canListen: boolean;
}

export function ConversationOverlay({ open, turns, wave, status, listening, asking, said, pendingPrompt, tailored, focus, audio, speakOn, canSpeak, canListen }: ConversationOverlayProps) {
  const scrollInner = useRef<HTMLDivElement>(null);
  const [scrollY, setScrollY] = useState(0);

  const turnResultRow = new Map<number, number>();
  let nextRow = 0;
  for (const t of turns) if (t.results?.length) turnResultRow.set(t.id, nextRow++);

  useLayoutEffect(() => {
    if (!open) return;
    const el = scrollInner.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.offsetHeight - THREAD_H);
    if (focus.zone === "results" && focus.row !== undefined) {
      const target = el.querySelector<HTMLElement>(`[data-res-row="${focus.row}"]`);
      if (target) {
        const ideal = target.offsetTop - Math.max(24, Math.floor((THREAD_H - target.offsetHeight) / 2));
        setScrollY(Math.max(0, Math.min(maxScroll, ideal)));
        return;
      }
    }
    const lastTurn = el.querySelector<HTMLElement>(".nest-turn:last-child");
    const lastTop = lastTurn && lastTurn.offsetHeight <= THREAD_H ? lastTurn.offsetTop : maxScroll;
    setScrollY(Math.max(0, Math.min(maxScroll, lastTop)));
  }, [open, turns.length, asking, listening, said, pendingPrompt, focus.zone, focus.row]);

  if (!open) return null;
  const chips = tailored.chatChips;

  return (
    <div class="nest-conv">
      <div class="nest-conv-top">
        <div class="nest-conv-brand">
          <Orb cls="nest-conv-orb" cool={listening} />
          <b>Secretary</b>
          <span class="nest-dock-badge">{tailored.badge}</span>
          <span class={`nest-conv-audio${audio.bluetooth ? " is-bt" : ""}`}>{audioBadgeText(audio)}</span>
        </div>
        <small class="nest-conv-hint">{tr("Arrows choose suggestions or titles · OK selects · Back closes")}</small>
      </div>

      <div class="sg-clip nest-conv-thread">
        <div ref={scrollInner} class="nest-conv-scroll" style={{ transform: `translate3d(0, -${scrollY}px, 0)` }}>
          {turns.length === 0 && !asking && !said && (
            <div class="nest-msg nest-msg-bot">
              <Orb cls="nest-msg-avatar" />
              <div class="nest-msg-bubble"><p>{tailored.welcome}</p></div>
            </div>
          )}

          {turns.map((t) => {
            const resRow = turnResultRow.get(t.id);
            const items = t.results ? t.results.slice(0, MAX_INLINE_RESULTS) : [];
            const rowFocused = resRow !== undefined && focus.zone === "results" && focus.row === resRow;
            const picked = items[rowFocused ? Math.min(focus.i, items.length - 1) : 0];
            return (
              <div key={t.id} class="nest-turn" data-res-row={resRow}>
                <div class="nest-msg nest-msg-you">
                  <div class="nest-msg-bubble is-you"><b>{t.prompt}</b></div>
                </div>
                <div class="nest-msg nest-msg-bot">
                  <Orb cls="nest-msg-avatar" />
                  <div class="nest-msg-body">
                    <div class="nest-msg-bubble"><p>{t.reply}</p></div>
                    {items.length > 0 && resRow !== undefined && (
                      <div class="nest-conv-recs">
                        <div class="nest-conv-posters" style={{ height: `${POSTER_H}px` }}>
                          {items.map((r, c) => (
                            <MediaTile
                              key={`${r.type}:${r.title.id}`}
                              x={c * (POSTER_W + POSTER_GAP)}
                              y={0}
                              w={POSTER_W}
                              h={POSTER_H}
                              src={posterUrl(r.title)}
                              badge={c === 0 && t.action === "resume" ? `▶ ${tr("Resume")}` : undefined}
                              focused={rowFocused && focus.i === c}
                            />
                          ))}
                        </div>
                        {picked && (
                          <div class={`nest-conv-cap${rowFocused ? " is-focus" : ""}`}>
                            <div class="nest-conv-cap-head">
                              <b>{picked.title.name}</b>
                              <span>
                                {[tr(KIND_TAG[picked.type]), picked.title.year, ratingLabel(picked.title.rating), t.action === "resume" ? tr("OK plays") : tr("OK opens details")]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                            </div>
                            {picked.title.description && <p>{picked.title.description}</p>}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {(asking || said) && (
            <div class="nest-turn is-pending">
              {(pendingPrompt ?? said) && (
                <div class="nest-msg nest-msg-you">
                  <div class="nest-msg-bubble is-you"><b>{pendingPrompt ?? said}</b></div>
                </div>
              )}
              {asking && (
                <div class="nest-msg nest-msg-bot">
                  <Orb cls="nest-msg-avatar" />
                  <div class="nest-msg-bubble is-thinking"><p>{status || tr("Thinking…")}</p></div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div class="nest-conv-foot">
        {chips.length > 0 && (
          <div class="nest-conv-chips">
            {chips.map((c, i) => (
              <Button key={c} small focused={focus.zone === "chips" && focus.i === i} label={c} />
            ))}
          </div>
        )}
        <div class="nest-conv-wave-row">
          <VoiceWave x={0} y={0} w={1920} h={76} state={wave} />
        </div>
        <div class="nest-conv-controls">
          <Button
            small
            primary
            focused={focus.zone === "controls" && focus.i === 0}
            lead={<Orb cls="nest-chip-dot" cool={listening} />}
            label={!canListen ? tr("Type question") : listening ? status || tr("Listening · OK to finish") : tr("Speak")}
          />
          {canListen && <Button small focused={focus.zone === "controls" && focus.i === 1} label={tr("Type question")} />}
          {canSpeak && <Button small focused={focus.zone === "controls" && focus.i === 2} label={speakOn ? `🔊 ${tr("Voice replies: On")}` : `🔇 ${tr("Voice replies: Off")}`} />}
          {status && !listening && <span class="nest-conv-state">{status}</span>}
        </div>
      </div>
    </div>
  );
}
