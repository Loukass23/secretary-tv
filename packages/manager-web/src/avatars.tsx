import { useEffect, useRef, useState } from "preact/hooks";
import { api, type AvatarView, type Member, upload } from "./api.ts";
import { Confirm, Dialog, Field, Problem, useAction, useLoad, useWords } from "./ui.tsx";

const BOX = 240;

function AddAvatar({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const { t } = useWords();
  const a = useAction();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [picture, setPicture] = useState<ImageBitmap | null>(null);
  const [bad, setBad] = useState(false);
  const [name, setName] = useState("");
  const [zoom, setZoom] = useState(1);
  const [across, setAcross] = useState(0.5);
  const [down, setDown] = useState(0.5);

  const open = async (f: File | undefined) => {
    setBad(false);
    if (!f) return;
    try {
      // Upright, as the server turns it too: both then cut the same square.
      const p = await createImageBitmap(f, { imageOrientation: "from-image" });
      setPicture(p);
      setFile(f);
      setZoom(1);
      setAcross(0.5);
      setDown(0.5);
      if (!name) setName(f.name.replace(/\.\w+$/, "").slice(0, 40));
    } catch {
      setBad(true);
    }
  };
  const side = picture ? Math.min(picture.width, picture.height) / zoom : 0;
  const left = picture ? (picture.width - side) * across : 0;
  const top = picture ? (picture.height - side) * down : 0;
  useEffect(() => {
    const c = canvas.current?.getContext("2d");
    if (!c || !picture) return;
    c.clearRect(0, 0, BOX, BOX);
    c.drawImage(picture, left, top, side, side, 0, 0, BOX, BOX);
  }, [picture, left, top, side]);

  const send = async () => {
    if (!file || !picture) return;
    const query = new URLSearchParams({ x: String(left / picture.width), y: String(top / picture.height), size: String(1 / zoom), name });
    if (await a.run(() => upload(`/avatars?${query}`, file))) onAdded();
  };
  const slider = (label: string, value: number, set: (n: number) => void, min: number, max: number, on = true) => (
    <label class="slider">{label}<input type="range" min={min} max={max} step="0.01" value={value} disabled={!on} onInput={(e) => set(Number(e.currentTarget.value))} /></label>
  );
  return (
    <Dialog title={t("add-avatar")} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <div class="field">
          <label for="avatar-file">{t("choose-file")}</label>
          <input id="avatar-file" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => open(e.currentTarget.files?.[0])} />
          <small>{t("file-hint")}</small>
        </div>
        {picture && (
          <>
            <canvas ref={canvas} class="crop" width={BOX} height={BOX} />
            {slider(t("zoom"), zoom, setZoom, 1, 4)}
            {slider(t("horizontal"), across, setAcross, 0, 1, picture.width > side)}
            {slider(t("vertical"), down, setDown, 0, 1, picture.height > side)}
            <Field label={t("picture-name")} value={name} onValue={setName} maxLength={40} />
          </>
        )}
        <Problem code={bad ? "bad-image" : a.error} />
        <div class="actions">
          <button type="button" onClick={onClose}>{t("cancel")}</button>
          <button class="primary" disabled={!picture || a.busy}>{t(a.busy ? "uploading" : "upload")}</button>
        </div>
      </form>
    </Dialog>
  );
}

export function Avatars({ me }: { me: Member }) {
  const { t } = useWords();
  const list = useLoad(() => api<AvatarView[]>("GET", "/avatars"));
  const a = useAction();
  const [adding, setAdding] = useState(false);
  const [doomed, setDoomed] = useState<AvatarView | null>(null);
  const admin = me.role === "admin";
  return (
    <main>
      <header class="page"><h1>{t("avatars")}</h1><button type="button" class="primary" onClick={() => setAdding(true)}>{t("add-avatar")}</button></header>
      <p>{t("avatars-text")}</p>
      <Problem code={list.error ?? a.error} retry={list.error ? list.reload : undefined} />
      {!list.data && !list.error && <p role="status">{t("loading")}</p>}
      {list.data && !list.data.length && <div class="empty"><h2>{t("no-avatars")}</h2></div>}
      <ul class="gallery">
        {list.data?.map((x) => (
          <li key={x.id}>
            <img src={`/api/avatars/${x.id}`} alt="" width="120" height="120" loading="lazy" />
            <strong>{x.name}</strong>
            {x.status === "waiting" && <small>{t("avatar-waiting")}</small>}
            {admin && x.status === "waiting" && <button type="button" onClick={() => a.run(async () => { await api("POST", `/admin/avatars/${x.id}/approve`, {}); await list.reload(); })}>{t("approve")}</button>}
            {(admin || x.mine) && <button type="button" aria-label={`${t("delete")} · ${x.name}`} onClick={() => setDoomed(x)}>{t("delete")}</button>}
          </li>
        ))}
      </ul>
      {adding && <AddAvatar onClose={() => setAdding(false)} onAdded={() => { setAdding(false); void list.reload(); }} />}
      {doomed && <Confirm title={`${t("delete")} · ${doomed.name}`} text={t("delete-avatar")} action={t("delete")} onClose={() => setDoomed(null)} run={async () => { await api("DELETE", `/avatars/${doomed.id}`); await list.reload(); }} />}
    </main>
  );
}
