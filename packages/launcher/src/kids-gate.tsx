// Shown in place of the home while a profile's settings were never read on this TV: it may be a child's, so nothing
// else shows until Nuvio answers (catalog-kit lib/profilemode.ts).
import { useKeys } from "@secretary/tv-kit";
import { BirdLoader, Glass } from "@secretary/tv-kit/src/glass/index.ts";
import { useState } from "preact/hooks";

export function KidsGate({ failed, onRetry, onSwitch }: { failed: boolean; onRetry: () => void; onSwitch: () => void }) {
  const [at, setAt] = useState(0);
  useKeys(true, (key) => {
    if (key === "Back") return void onSwitch();
    if (!failed) return;
    if (key === "Left" || key === "Right") return void setAt(key === "Left" ? 0 : 1);
    if (key === "Enter") return void (at === 0 ? onRetry() : onSwitch());
  });
  if (!failed) return <div class="nest-catalog-loading"><BirdLoader /></div>;
  return (
    <Glass x={460} y={380} w={1000} h={320} class="nest-account">
      <div class="nest-profiles-head">
        <h1>Nuvio can't be reached</h1>
        <p class="nest-signin-note">This profile is new on this TV. Its home shows once its settings are read.</p>
      </div>
      <div class="nest-account-buttons">
      {["Try again", "Switch profile"].map((label, i) => (
        <Glass key={label} x={90 + i * 430} y={210} w={390} h={72} page={[550 + i * 430, 590]} focused={at === i} class="nest-button">
          <span>{label}</span>
        </Glass>
      ))}
      </div>
    </Glass>
  );
}
