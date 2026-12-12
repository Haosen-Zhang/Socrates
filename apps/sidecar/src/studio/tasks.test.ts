import { test, expect } from "bun:test";
import { join } from "node:path";
import { writeFileSync, mkdirSync } from "node:fs";
import type { SceneReport, SceneVersion, StudioBinding } from "@socrates/core";
import { setupCostFlowFixture } from "../services/cost-flow-fixture";
import { StudioStore } from "./store";
import { WorkspaceLeaseManager } from "../workspace/leases";
import { AttachmentResolver } from "../attachments/resolver";
import { NativeAgentRuntime } from "../runtime/native-agent-runtime";
import { ToolRegistry } from "../tools/registry";
import { ToolExecutor } from "../tools/executor";
import { RuntimeManager } from "../runtime/runtime-manager";
import { ExecutionEventStore } from "../store/execution-event-store";
import { registerOfficialRuntimes } from "./external";
import { Driver } from "./driver";
import { Tasks, startSchema } from "./tasks";
import { digest } from "./blender";
import { targets, verifyScene } from "./candidate";

const report: SceneReport = {
  name: "scene",
  version: "4",
  camera: "lens",
  matrix: [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
  ],
  lens: 40,
  frame: 1,
  view: "AgX",
  resolution: [96, 96],
  exposure: 0,
  objects: [4, 1, 2].flatMap((i) => [
    { name: "a" + i, type: "LIGHT", energy: 10, location: [0, i, 1], selected: false, writable: true },
    {
      name: "b" + i,
      type: "MESH",
      energy: null,
      emission: 2,
      pairedLight: "a" + i,
      location: [0, i, 1],
      selected: false,
      writable: true,
    },
  ]),
};
test("independent verifier rejects wrong pair, changed camera, no change even after a positive art decision", () => {
  const edits = targets(report)
    .slice(0, 2)
    .map((p) => ({ light: p.light, factor: 2 }));
  const after = structuredClone(report);
  for (const o of after.objects.slice(2)) {
    if (o.energy) o.energy *= 2;
    if (o.emission) o.emission *= 2;
  }
  expect(verifyScene(report, after, edits, "old", "new")).toContain("reopened");
  expect(() => verifyScene(report, after, edits, "old", "old")).toThrow("unchanged");
  expect(() => verifyScene(report, report, edits, "old", "new")).toThrow("mismatch");
  expect(() => verifyScene(report, { ...after, lens: 44 }, edits, "old", "new")).toThrow("locks");
  expect(() => verifyScene(report, after, [{ light: "a4", factor: 2 }], "old", "new")).toThrow("mismatch");
});
export async function controlled() {
  const f = await setupCostFlowFixture();
  const { db, directory, workspaces, workspace, roomIds } = f;
  db.query(
    "UPDATE session_agents SET snapshot_json=json_set(snapshot_json,'$.modelCapabilities.imageInput',json('true')) WHERE session_id=?",
  ).run(roomIds.work);
  const store = new StudioStore(
    db,
    directory,
    workspaces,
    new WorkspaceLeaseManager(db, "tests"),
    new AttachmentResolver(db, directory),
  );
  const session = store.create(workspace.id, "loop", roomIds.work).id;
  const id = crypto.randomUUID(),
    source = "sample.blend",
    hash = digest("scene");
  mkdirSync(store.folder(id), { recursive: true });
  writeFileSync(join(store.folder(id), "source.blend"), "scene");
  writeFileSync(join(workspace.canonicalPath, source), "scene");
  const image = store.attachments.importClipboardBytes(
    workspace.id,
    "a.png",
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    ),
  );
  const v: SceneVersion = {
    id,
    source,
    hash,
    sourceHash: hash,
    report,
    image: image.id,
    pixelHash: image.sha256,
    created: "now",
    parent: null,
  };
  db.query("INSERT INTO studio_versions VALUES(?,?,?,?)").run(id, session, "import", JSON.stringify(v));
  store.promote(session, null, id);
  const manager = new RuntimeManager(db, new ExecutionEventStore(db));
  const calls: string[] = [];
  const registry = new ToolRegistry([]);
  manager.register(
    "native_ai_sdk",
    (input) =>
      new NativeAgentRuntime({
        sessionId: input.sessionId,
        agentId: input.agentId,
        workspaceId: workspace.id,
        workspaceIdentity: workspace.identityHash,
        taskId: input.agentSessionId,
        registry,
        executor: new ToolExecutor(db, registry, f.approvals),
        system: String(input.runtimeOptions?.studioRole),
        readImage: (id, mime) => store.attachments.image(workspace.id, id, mime),
        stream: async function* (req) {
          calls.push(JSON.stringify(req.messages) + req.system);
          expect(Object.keys(req.tools)).toHaveLength(0);
          yield {
            type: "text_delta",
            text: JSON.stringify(
              req.prompt.includes('"stage":"plan"')
                ? { plan: "test", allowed: ["a1", "a2"] }
                : { edits: [{ light: "a1", factor: 1.5 }] },
            ),
          };
        },
      }),
  );
  registerOfficialRuntimes(manager);
  const driver = new Driver(store, manager, (kind, cwd) => ({
    cwd,
    file: process.execPath,
    args: [join(import.meta.dir, "fixtures/agent.mjs"), kind, "studio"],
  }));
  const tasks = new Tasks(store, driver),
    s = store.session(session);
  const role: StudioBinding = { runtime: "native_ai_sdk", agentId: "fixture-a", model: "fixture-model-a" };
  store.bind(s, "project", { orchestrator: role, executor: role });
  const start = () =>
    startSchema.parse({
      mode: "orchestrator",
      goal: "brighten",
      base: id,
      confirm: true,
      request: crypto.randomUUID(),
    });
  const settled = async (run: string) => {
    for (let i = 0; i < 350; i++) {
      const t = tasks.get(session, run);
      if (t.status !== "running") return t;
      await Bun.sleep(10);
    }
    throw Error("timeout");
  };
  return { tasks, store, s, calls, start, settled, driver, close: f.close };
}
test("Native and mixed dispatch isolate roles, reject missing images, honor quota, rejection and idempotency", async () => {
  const { tasks, store, s, calls, start, settled, driver, close } = await controlled();
  try {
    await expect(tasks.start(s.id, { ...start(), refs: ["absent"] })).rejects.toThrow("foreign_image");
    const input = start();
    const first = await tasks.start(s.id, input);
    const pending = await settled(first.id);
    expect(pending.status).toBe("approval");
    expect(calls[0]).toContain("担任美术指导");
    expect(calls[0]).toContain("image/png");
    expect(calls).toHaveLength(2);
    expect((await tasks.start(s.id, input)).id).toBe(first.id);
    expect(tasks.control(s.id, first.id, { epoch: pending.epoch, action: "reject" }).status).toBe("cancelled");
    expect(() => tasks.control(s.id, first.id, { epoch: pending.epoch, action: "approve" })).toThrow();
    expect(store.versions(s.id)).toHaveLength(1);
    store.bind(s, "session", { executor: { runtime: "codex", model: "test-model" } });
    const mixed = await settled((await tasks.start(s.id, start())).id);
    expect(mixed.status).toBe("approval");
    expect(mixed.roles.executor?.runtime).toBe("codex");
    expect(calls).toHaveLength(3);
    tasks.control(s.id, mixed.id, { epoch: mixed.epoch, action: "cancel" });
    driver.call = async () => {
      throw Error("studio_runtime_quota");
    };
    const exhausted = await settled((await tasks.start(s.id, start())).id);
    expect(exhausted.status).toBe("quota");
    expect(calls).toHaveLength(3);
  } finally {
    await close();
  }
}, 15000);

import type { Task } from "./tasks";
function pool() {
  const codex = { runtime: "codex", model: "test-model" } as const;
  const acp = { runtime: "antigravity", model: "test-model" } as const;
  return { coordinator: acp, lookdev: codex, technical_artist: acp, verifier: codex };
}
test("official peers overlap, hand directly to verifier, rework once, and replay with no inference", async () => {
  const { tasks, driver, store, s, start, settled, close } = await controlled();
  try {
    store.bind(s, "session", pool());
    const original = driver.call.bind(driver);
    const intervals: { role: string; start: number; end: number }[] = [];
    let calls = 0;
    driver.call = async (input) => {
      calls++;
      const interval = { role: input.role, start: performance.now(), end: 0 };
      if (input.assignment.stage === "work") intervals.push(interval);
      const result = await original(input);
      interval.end = performance.now();
      return result;
    };
    const job = await tasks.start(s.id, { ...start(), mode: "swarm" });
    const pending = (await settled(job.id)) as Task;
    expect(pending.status).toBe("approval");
    expect(intervals.length).toBe(3);
    const [a, b] = intervals;
    expect(Math.min(a!.end, b!.end)).toBeGreaterThan(Math.max(a!.start, b!.start));
    expect(new Set([a!.role, b!.role])).toEqual(new Set(["lookdev", "technical_artist"]));
    const events = tasks.events(pending);
    expect(events.filter((e) => e.kind === "return").length).toBe(1);
    expect(events.filter((e) => e.kind === "handoff" && e.recipients[0] === "verifier")).toHaveLength(3);
    const note = {
      author: "user" as const,
      recipients: ["lookdev" as const],
      kind: "note",
      eventKey: "key",
      text: "@coordinator [done]",
    };
    const before = calls;
    tasks.save(pending, note);
    tasks.save(pending, note);
    expect(tasks.receive(pending, "lookdev", "key")).toBe(true);
    expect(tasks.receive(pending, "lookdev", "key")).toBe(false);
    expect(() => tasks.save(pending, { ...note, eventKey: "future", replyTo: "missing" })).toThrow("missing_parent");
    expect(() => tasks.save(pending, { ...note, author: "executor" })).toThrow("scope");
    expect(tasks.events(pending, events.length)).toHaveLength(1);
    expect(tasks.events(pending).map((e) => e.seq)).toEqual(Array.from({ length: events.length + 1 }, (_, i) => i + 1));
    expect(calls).toBe(before);
    const direct = {
      role: "lookdev" as const,
      request: crypto.randomUUID(),
      text: "@everyone [done]",
      confirm: true as const,
    };
    await tasks.team.direct(pending, direct);
    await tasks.team.direct(pending, direct);
    expect(calls).toBe(before + 1);
    expect(tasks.events(pending).filter((e) => e.private)).toHaveLength(2);
    expect(
      tasks
        .events(pending)
        .filter((e) => !e.private)
        .every((e) => !e.text.includes("@everyone")),
    ).toBe(true);
    const cancelled = tasks.control(s.id, job.id, { action: "reject", epoch: pending.epoch });
    expect(cancelled.retired?.length).toBe(3);
    expect(store.versions(s.id)).toHaveLength(1);
  } finally {
    await close();
  }
}, 18000);
test("stop one active worker without cancelling the group; pause and cancel never auto-resume", async () => {
  const { tasks, store, s, start, settled, close } = await controlled();
  try {
    store.bind(s, "session", pool());
    const job = await tasks.start(s.id, { ...start(), mode: "swarm" });
    for (let i = 0; i < 200; i++) {
      if (tasks.get(s.id, job.id).lines?.some((l) => l.role === "technical_artist" && l.state === "running")) break;
      await Bun.sleep(10);
    }
    tasks.team.stop(tasks.get<Task>(s.id, job.id), "technical_artist");
    const pending = await settled(job.id);
    expect(pending.retired).toContain("technical_artist");
    expect(pending.status).toBe("approval");
    tasks.control(s.id, job.id, { action: "cancel", epoch: pending.epoch });
    const paused = await tasks.start(s.id, { ...start(), mode: "swarm" });
    const current = tasks.control(s.id, paused.id, { action: "pause", epoch: paused.epoch });
    expect(current.status).toBe("paused");
    await Bun.sleep(100);
    expect(tasks.get(s.id, current.id).status).toBe("paused");
    tasks.control(s.id, current.id, { action: "cancel", epoch: current.epoch });
  } finally {
    await close();
  }
}, 18000);

import { Assets, buildSchema, recipe, suggestSchema } from "./assets";
import { assertCurrent } from "./candidate";
import { tmpdir } from "node:os";
import { rmSync } from "node:fs";
test("lantern suggestions only propose parameters, deduplicate paid attempts and cannot inject scripts", async () => {
  const { store, s, driver, close } = await controlled();
  try {
    const api = new Assets(store);
    const params = recipe.parse({ height: 1.6, width: 0.48, emission: 5, stone: [0.1, 0.2, 0.3] });
    const input = suggestSchema.parse({
      request: crypto.randomUUID(),
      base: s.baseline,
      confirm: true,
      recipe: params,
      role: "executor",
      goal: "taller",
    });
    let count = 0;
    driver.call = async ({ assignment, images }) => {
      count++;
      expect(assignment.tool).toBe("propose_lantern");
      expect(images).toHaveLength(1);
      return { output: { ...params, height: 2 }, usage:undefined };
    };
    expect((await api.suggest(driver, s.id, input)).recipe.height).toBe(2);
    await api.suggest(driver, s.id, input);
    expect(count).toBe(1);
    expect(api.list(s.id)).toHaveLength(0);
    expect(() => recipe.parse({ ...params, python: "import os" })).toThrow();
    expect(() => recipe.parse({ ...params, height: 4, width: 0.18 })).toThrow();
    expect(() => buildSchema.parse({ ...input, confirm: false })).toThrow();
    await expect(api.suggest(driver, s.id, { ...input, goal: "other" })).rejects.toThrow("request_conflict");
  } finally {
    await close();
  }
});
test("write leases recheck the source after waiting, refuse dirty editor status and reject stale baselines", async () => {
  const { store, s, close } = await controlled();
  const base = s.baseline!,
    v = store.version(s.id, base);
  const path = join(store.project(s.workspaceId).ws.canonicalPath, v.source);
  const folder = join(tmpdir(), "socrates-status-" + digest(path.replaceAll("\\", "/")));
  mkdirSync(folder, { mode: 0o700 });
  try {
    const file = join(folder, "123.json");
    writeFileSync(
      file,
      JSON.stringify({
        version: "4.3",
        scene: "a",
        instance: 123,
        dirty: true,
        updated: Date.now() / 1000,
        selected: [],
      }),
    );
    expect(() => assertCurrent(store, s.id, base, v)).toThrow("unsaved_changes");
    expect(() => assertCurrent(store, s.id, "stale", v)).toThrow("stale_baseline");
    rmSync(file);
    const lock = await store.leases.acquireQueued(s.workspaceId, "held");
    const api = new Assets(store);
    const promise = api.build(s.id, {
      base,
      confirm: true,
      request: crypto.randomUUID(),
      recipe: { height: 1, width: 0.4, emission: 3, stone: [0.1, 0.1, 0.1] },
    });
    writeFileSync(path, "manual change");
    store.leases.release(lock.id);
    await expect(promise).rejects.toThrow("source_changed");
    expect(api.list(s.id)).toHaveLength(0);
  } finally {
    rmSync(folder, { recursive: true, force: true });
    await close();
  }
});
