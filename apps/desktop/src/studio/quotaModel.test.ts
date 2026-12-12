import { expect, test } from "bun:test";
import { compactQuota, windowsFor } from "./quotaModel";
import type { StudioQuota } from "@socrates/core";
const en = (_: string, s: string) => s;
const q: StudioQuota = {
  source: "agy",
  checkedAt: 1000,
  windows: [
    { group: "Claude and GPT models", minutes: 10080, remaining: 30 },
    { group: "Gemini Models", minutes: 10080, remaining: 60 },
    { group: "Claude and GPT models", minutes: 300, remaining: 0 },
    { group: "Gemini Models", minutes: 300, remaining: 100, resetsAt: 2000 },
  ],
};
test("the compact indicator chooses a matching group, treating a Pro model name as distinct from a Pro plan", () => {
  expect(compactQuota(q, "gemini-3-pro", en, 1500)).toBe("5h 100% · 1 week 60%");
  expect(compactQuota(q, "claude-4", en, 1500)).toBe("5h 0% · 1 week 30%");
  expect(compactQuota(q, "custom-model", en, 1500)).toBe("");
  expect(compactQuota({ ...q, plan: "Pro" }, "claude-4", en, 1500)).toBe("1 week 30%");
  expect(windowsFor({ ...q, plan: "pro" })).toHaveLength(2);
});
test("expired snapshots and elapsed reset times never suggest restored allowance", () => {
  expect(compactQuota(q, "gemini-3-pro", en, 2000)).toBe("");
  expect(compactQuota(q, "claude-4", en, 901000)).toBe("");
});
