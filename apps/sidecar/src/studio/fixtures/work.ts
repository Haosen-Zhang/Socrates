import { expect } from "bun:test";
import { join } from "node:path";
import { writeFileSync, mkdirSync } from "node:fs";
import type { SceneReport, SceneVersion, StudioBinding } from "@socrates/core";
import { setupCostFlowFixture } from "../../services/cost-flow-fixture";
import { StudioStore } from "../store";
import { WorkspaceLeaseManager } from "../../workspace/leases";
import { AttachmentResolver } from "../../attachments/resolver";
import { NativeAgentRuntime } from "../../runtime/native-agent-runtime";
import { ToolRegistry } from "../../tools/registry";
import { ToolExecutor } from "../../tools/executor";
import { RuntimeManager } from "../../runtime/runtime-manager";
import { ExecutionEventStore } from "../../store/execution-event-store";
import { registerOfficialRuntimes } from "../external";
import { Driver } from "../driver";
import { Tasks, startSchema } from "../tasks";
import { digest } from "../blender";

export const report: SceneReport = {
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
export async function controlled(options: { stateless?: boolean } = {}) {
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
              req.prompt.includes('"toolResults":[]')
                ? { socratesTool: { tool: "list", path: "." } }
                : req.prompt.includes('"stage":"answer"')
                  ? { answer: "Native conversation response" }
                  : req.prompt.includes('"stage":"plan"')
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
    args: [
      join(import.meta.dir, "agent.mjs"),
      kind,
      options.stateless && kind === "antigravity" ? "stateless" : "studio",
    ],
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
