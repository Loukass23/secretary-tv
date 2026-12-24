import { installBackAdapter, registerMediaKeys, runBootAnimation } from "@secretary/tv-kit";
import { render } from "preact";
import { App } from "./app.tsx";
import { isHome } from "./home-button.ts";
import { startLanguage } from "./language.ts";
import "./style.css";

try {
  installBackAdapter(window);
  registerMediaKeys();
} catch (err) {
  console.warn("[boot] platform install failed", err);
}

const root = document.getElementById("root")!;
// The glass lab (src/lab) loads as its own chunk, only when asked for.
let lab: string | null = null;
try {
  lab = new URLSearchParams(location.search).get("lab") ?? localStorage.getItem("nest.lab");
} catch {
  // no storage: normal launcher
}
// The proof of YouTube's player on this TV (src/lab/youtube.tsx), likewise.
let proof = false;
try {
  proof = new URLSearchParams(location.search).has("yt") || localStorage.getItem("nest.yt") !== null;
} catch {
  // no storage: normal launcher
}
if (proof) {
  void import("./lab/youtube.tsx").then(({ YoutubeProof, proofVideo }) => {
    const id = proofVideo();
    render(id ? <YoutubeProof initial={id} /> : <App />, root);
  });
} else if (lab) {
  void import("./lab/lab.tsx").then(({ Lab, labMode }) => {
    const mode = labMode();
    render(mode ? <Lab initial={mode} /> : <App />, root);
  });
} else {
  // app.tsx has said by now who is watching, so the first frame is in their language already.
  void startLanguage().then(() => render(<App />, root));
}

// With the splash on, the bird gets its time (any key skips it); off, the boot screen leaves as quickly as before. As the
// device's home it never waits: it starts again whenever the device needed its memory, and Home has to answer at once.
runBootAnimation(isHome() ? { mode: "fade", holdMs: 0 } : document.documentElement.dataset.splash === "off" ? {} : { holdMs: 5200 });
