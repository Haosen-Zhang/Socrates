import { expect, test } from "bun:test";
import { DEFAULT_COLLABORATION_SETTINGS } from "@socrates/core";
import { canAddressRoom, canRunVariant, isLegacyWorkRoom } from "./nativeRoom";
import { PROJECT_CONTEXTS, nextWorkContext } from "./workNavigation";

test("project tools and keyboard navigation skip retired squads", () => {
  expect([...PROJECT_CONTEXTS]).toEqual(["rooms", "tasks", "inbox", "memory", "arena"]);
  expect(nextWorkContext("inbox", "ArrowRight", false, PROJECT_CONTEXTS)).toBe("memory");
  expect(nextWorkContext("memory", "ArrowLeft", false, PROJECT_CONTEXTS)).toBe("inbox");
});

const room = { kind: "cowork", collaboration: DEFAULT_COLLABORATION_SETTINGS } as const;
const a = { type: "agent", agentId: "a" } as const;
const b = { type: "agent", agentId: "b" } as const;

test("Native rooms can target one model and several files, even with many available members", () => {
  expect(canAddressRoom(room, [])).toBe(true);
  expect(canAddressRoom(room, [a, a, { type: "file", refId: "note" }])).toBe(true);
  expect(canAddressRoom(room, [a, b])).toBe(false);
  expect(canAddressRoom(room, [{ type: "all" }])).toBe(false);
  expect(canAddressRoom(room, [{ type: "squad", squadId: "v1" }])).toBe(false);
});

test("old strategy snapshots are preserved for recovery, new group discussions remain available in Chat", () => {
  for (const strategy of ["team", "adaptive"] as const) {
    const previous = { ...room, collaboration: { ...room.collaboration, strategy } };
    expect(isLegacyWorkRoom(previous)).toBe(true);
    expect(canAddressRoom(previous, [])).toBe(false);
  }
  const collaboration = { ...room.collaboration, discussion: { ...room.collaboration.discussion, enabled: true } };
  expect(isLegacyWorkRoom({ kind: "cowork", collaboration })).toBe(true);
  expect(canAddressRoom({ kind: "chat", collaboration }, [a,b])).toBe(true);
  expect(canAddressRoom({ kind: "chat", collaboration }, [{ type: "all" }])).toBe(true);
});


test("Arena cannot relaunch team variants, even if a frozen squad used a single strategy", () => {
  expect(canRunVariant(room)).toBe(true);
  expect(canRunVariant({ ...room, squadId: "previous" })).toBe(false);
  expect(canRunVariant({ collaboration: { ...room.collaboration, strategy: "team" } })).toBe(false);
  expect(canRunVariant({ collaboration: { ...room.collaboration, strategy: "adaptive" } })).toBe(false);
});
