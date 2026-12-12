import { onTestFinished, setSystemTime } from "bun:test";

/** Use the November 2026 tariff during its validity window, outside peak hours. */
export function useBundledPriceClock() {
  setSystemTime(new Date("2026-11-08T12:00:00Z"));
  onTestFinished(() => setSystemTime());
}
