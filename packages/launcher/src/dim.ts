// Dimming for a dark room (Settings › Appearance › Dim): one flat dark layer over Secretary's own screens, never over a
// film (style.css). Pure, so it is unit tested.
import type { DimMode } from "@secretary/catalog-kit/src/lib/settings.ts";

const DARK: Record<Exclude<DimMode, "auto">, number> = { off: 0, low: 0.22, medium: 0.4, high: 0.58 };
/** A room this dark, by the TV's light sensor through SmartThings (lux). */
const LUX_DARK = 20;

/** How dark the layer is, 0 to 1. Automatic follows the room where there is a sensor, else the clock: 22:00 to 07:00. */
export function dimLevel(mode: DimMode, hour: number, lux: number | null): number {
  if (mode !== "auto") return DARK[mode];
  return (lux !== null ? lux <= LUX_DARK : hour >= 22 || hour < 7) ? DARK.medium : 0;
}
