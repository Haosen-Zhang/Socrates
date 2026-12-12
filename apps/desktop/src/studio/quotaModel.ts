import type { StudioQuota, StudioQuotaWindow } from "@socrates/core";
import type { Lang } from "./model";

export function windowsFor(quota: StudioQuota) {
  const weeklyOnly = quota.plan?.toLowerCase() === "pro" && quota.windows.some((w) => w.minutes === 10080);
  return quota.windows
    .filter((w) => !weeklyOnly || w.minutes === 10080)
    .sort((a, b) => a.group.localeCompare(b.group) || a.minutes - b.minutes);
}

export function labelFor(minutes: number, t: Lang) {
  if (minutes === 10080) return t("1 周", "1 week");
  return minutes % 60 === 0 ? minutes / 60 + "h" : minutes + "m";
}

export function isCurrent(quota: StudioQuota, window: StudioQuotaWindow, now: number) {
  return now >= quota.checkedAt && now - quota.checkedAt < 15 * 60_000 && (!window.resetsAt || window.resetsAt > now);
}

// Don't display a different model's allowance in the compact indicator.
// Shared groups (e.g. "Claude and GPT models") remain labelled in full in the popover.
export function compactQuota(q: StudioQuota, model: string, t: Lang, now: number) {
  const rows = windowsFor(q);
  const key = (name: string) => name.toLowerCase();
  const exact = rows.filter((w) => w.model === model);
  const current = exact.length
    ? exact
    : rows.filter((w) => {
        if (w.model) return false;
        if (q.source === "codex") return key(w.group) === "codex" || rows.every((r) => r.group === w.group);
        const family = key(model).match(/^(?:google\/|anthropic\/|openai\/)?(gemini|claude|gpt)(?:$|[\s._-])/i)?.[1];
        return (
          family &&
          key(w.group)
            .split(/[^a-z0-9]+/)
            .includes(family)
        );
      });
  if (
    new Set(current.map((w) => w.group)).size !== 1 ||
    current.length > 2 ||
    current.some((w) => !isCurrent(q, w, now))
  )
    return "";
  return current.map((w) => labelFor(w.minutes, t) + " " + Math.round(w.remaining) + "%").join(" · ");
}
