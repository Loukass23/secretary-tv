// One calm line for the detail page while the plugins look for sources, instead of every provider's own state. Pure, so it
// is unit tested.
import type { ProviderStatus } from "@secretary/plugins";
import { tr, trn } from "@secretary/tv-kit/src/i18n.ts";

export function searchSummary(status: readonly Pick<ProviderStatus, "state" | "count">[]): string {
  if (!status.length) return "";
  const waiting = status.filter((p) => p.state === "searching").length;
  const failed = status.filter((p) => p.state === "error").length;
  const found = status.reduce((n, p) => n + p.count, 0);
  const tail = failed ? ` · ${trn(failed, "{n} could not be reached [one]", "{n} could not be reached")}` : "";
  if (waiting === 0) return trn(found, "{n} source found", "{n} sources found") + tail;
  return tr("Searching · {n} of {all} answered", { n: status.length - waiting, all: status.length }) + (found ? ` · ${trn(found, "{n} found so far [one]", "{n} found so far")}` : "") + tail;
}
