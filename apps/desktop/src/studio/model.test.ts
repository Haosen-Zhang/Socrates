import { expect, test } from "bun:test";
import {
  box,
  sameCamera,
  isConversation,
  boundModels,
  messageBody,
  dispatchTurn,
  type Request,
  type Draft,
} from "./model";
import { studioParticipants, type SceneVersion, type StudioTask } from "@socrates/core";
test("region coordinates normalize reverse drags and camera comparisons reject a reframed view", () => {
  expect(box(1, 0.75, 0.5, 0)).toEqual([0.5, 0, 0.5, 0.75]);
  const a = { report: { camera: "View", matrix: [[1]], resolution: [900, 460], frame: 2, lens: 35 } } as SceneVersion;
  expect(sameCamera(a, structuredClone(a))).toBe(true);
  expect(sameCamera(a, { ...a, report: { ...a.report, lens: 55 } })).toBe(false);
});

const draft: Draft = {
  text: "question",
  mode: "orchestrator",
  objects: ["Lamp"],
  refs: [{ name: "reference", id: "file" }],
  region: { base: "v1", camera: "Camera", box: [0, 0, 1, 1] },
};
test("empty workbench always opens messages. The current active operation owns the composer", () => {
  expect(isConversation(draft, false)).toBe(true);
  expect(isConversation({ ...draft, target: "scene" }, false)).toBe(true);
  expect(isConversation(draft, true)).toBe(false);
  expect(isConversation({ ...draft, target: "conversation" }, true)).toBe(true);
  expect(isConversation(draft, true, { base: null } as StudioTask)).toBe(true);
  expect(isConversation({ ...draft, target: "conversation" }, true, { base: "v1" } as StudioTask)).toBe(false);
});
test("message submission cannot pass scene fields and uses only the requested roles", () => {
  const a = { runtime: "codex" as const, model: "a" };
  const b = { runtime: "antigravity" as const, model: "b" };
  const expected = boundModels({
    settings: { global: { executor: a, coordinator: b }, project: { orchestrator: b }, session: { orchestrator: a } },
  });
  expect(expected).toEqual({ executor: a, coordinator: b, orchestrator: a });
  const message = messageBody(draft, { orchestrator: a }, { pool: ["lookdev"], budget: 9, concurrency: 1 });
  expect(message.mode).toBe("direct");
  expect(studioParticipants(message.mode, ["lookdev"])).toEqual(["orchestrator"]);
  expect(studioParticipants("orchestrator", [])).toEqual(["orchestrator", "executor"]);
  expect(studioParticipants("swarm", ["technical_artist"])).toEqual(["coordinator", "technical_artist", "verifier"]);
  expect(message.refs).toEqual(["file"]);
  for (const key of ["base", "objects", "region", "edits"]) expect(message).not.toHaveProperty(key);
});
test("a lost response retries the same turn key, a new send after success gets a fresh key", async () => {
  const cache = new Map<string, string>();
  const storage = {
    getItem: (key: string) => cache.get(key) ?? null,
    setItem: (key: string, value: string) => {
      cache.set(key, value);
    },
    removeItem: (key: string) => {
      cache.delete(key);
    },
  };
  const recorded: string[] = [];
  const post: Request = async <T>(url: string, body?: unknown) => {
    expect(url).toBe("session/messages");
    recorded.push((body as { request: string }).request);
    if (recorded.length === 1) throw Error("offline");
    return {} as T;
  };
  const send = () => dispatchTurn(post, "session", "messages", { goal: "hello" }, storage);
  await expect(send()).rejects.toThrow("offline");
  await send();
  await send();
  expect(recorded[0]).toBe(recorded[1]);
  expect(recorded[2]).not.toBe(recorded[0]);
  expect(cache.size).toBe(0);
});
