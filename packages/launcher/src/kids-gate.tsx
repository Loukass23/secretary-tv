// Shown in place of the home while a profile's settings were never read on this TV: it may be a child's, so nothing
// else shows until Nuvio answers (catalog-kit lib/profilemode.ts).
import { tr, useKeys } from "@secretary/tv-kit";
import { BirdLoader, Glass } from "@secretary/tv-kit/src/glass/index.ts";

export function KidsGate({ failed, onRetry, onSwitch }: { failed: boolean; onRetry: () => void; onSwitch: () => void }) {
  useKeys(true, (key) => {
    if (key === "Back") onSwitch();
    else if (key === "Enter" && failed) onRetry();
  });
  if (!failed) return <div class="nest-catalog-loading"><BirdLoader /></div>;
  return (
    <Glass x={460} y={410} w={1000} h={260} class="nest-account">
      <div class="nest-profiles-head">
        <h1>{tr("Nuvio can't be reached")}</h1>
        <p class="nest-signin-note">{tr("This profile is new here: its home waits for its settings")}</p>
        <p class="nest-signin-status">{tr("OK tries again · Back switches profile")}</p>
      </div>
    </Glass>
  );
}
