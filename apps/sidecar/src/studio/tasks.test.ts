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
