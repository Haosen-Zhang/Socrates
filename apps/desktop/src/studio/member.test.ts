import { expect, test } from "bun:test";
import type { BoardEvent, StudioTask } from "@socrates/core";
import { memberAccess, memberEvents } from "./member";

const task = {
  id: "a",
  mode: "swarm",
  roles: { lookdev: {}, verifier: {}, technical_artist: {}, coordinator: {} },
  status: "running",
  phase: "workers",
  lines: [{ role: "lookdev", state: "running" }],
} as StudioTask;
test("member view includes related public verification and tools, isolates private messages by role and task", () => {
  const events = [
    { author: "coordinator", recipients: ["lookdev"], kind: "assignment" },
    { author: "lookdev", recipients: ["user"], kind: "tool_result" },
    { author: "lookdev", recipients: ["verifier"], kind: "handoff", eventKey: "A" },
    { author: "technical_artist", recipients: ["verifier"], kind: "handoff", eventKey: "B" },
    { author: "verifier", recipients: ["coordinator"], kind: "pass", replyTo: "A" },
    { author: "verifier", recipients: ["coordinator"], kind: "pass", replyTo: "B" },
    { author: "user", recipients: ["lookdev"], kind: "direct", private: true },
    { author: "technical_artist", recipients: ["user"], kind: "reply", private: true },
    { author: "lookdev", recipients: ["user"], kind: "reply", private: true, runId: "other" },
    { author: "user", recipients: ["lookdev", "verifier"], kind: "direct", private: true },
  ].map((e, seq) => ({ seq, runId: "a", ...e })) as BoardEvent[];
  expect(memberEvents(task, events, "lookdev").map((e) => e.seq)).toEqual([0, 1, 2, 4, 6]);
  expect(memberEvents(task, events, "verifier").map((e) => e.seq)).toEqual([2, 3, 4, 5]);
  expect(memberEvents(task, events, "modeler")).toEqual([]);
});
test("assigned workers require available slots and budget, retired tasks always stay read-only", () => {
  expect(memberAccess(task, "lookdev")).toBe("open");
  expect(memberAccess({ ...task, concurrency: 1 }, "lookdev")).toBe("busy");
  expect(memberAccess({ ...task, calls: 8, budget: 8 }, "lookdev")).toBe("limit");
  expect(memberAccess(task, "technical_artist")).toBe("unassigned");
  expect(memberAccess(task, "coordinator")).toBe("main");
  expect(memberAccess({ ...task, status: "ready" }, "verifier")).toBe("ended");
  expect(memberAccess({ ...task, status: "approval", retired: ["lookdev"] }, "lookdev")).toBe("ended");
  expect(memberAccess({ ...task, status: "paused" }, "lookdev")).toBe("paused");
});
