import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, readFileSync, realpathSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freezeStudioRole, type ExternalKind } from "@socrates/core";
import { openDb } from "../db";
import { WorkspaceManager } from "../workspace/manager";
import { WorkspaceLeaseManager } from "../workspace/leases";
import { AttachmentResolver } from "../attachments/resolver";
import { ExecutionEventStore } from "../store/execution-event-store";
import { RuntimeManager } from "../runtime/runtime-manager";
import { StudioStore } from "./store";
import { studioRoutes } from "./routes";
import { probe, registerOfficialRuntimes } from "./external";
import { trustedBlend } from "./blender";

const clean: (() => void)[] = [];
afterEach(() => {
  for (const fn of clean.splice(0).reverse()) fn();
});
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "studio-"));
  clean.push(() => rmSync(root, { recursive: true, force: true }));
  const directory = join(root, "project");
  mkdirSync(directory);
  const db = openDb(join(root, "db"));
  clean.push(() => db.close());
  const manager = new WorkspaceManager(db, join(root, "managed"));
  const store = new StudioStore(
    db,
    root,
    manager,
    new WorkspaceLeaseManager(db, "test"),
    new AttachmentResolver(db, root),
  );
  const s = store.create(manager.select(directory).id, "Test", null);
  const runtimes = new RuntimeManager(db, new ExecutionEventStore(db));
  registerOfficialRuntimes(runtimes);
  return { s, root, directory, store, runtimes };
}
test("Work project with no provider persists bindings, rejects foreign rooms and symlinks", async () => {
  const { store, s, directory, root } = fixture();
  const app = studioRoutes(store);
  const bindings: import("@socrates/core").StudioBindings = {
    orchestrator: { runtime: "codex", model: "test-model" },
    executor: { runtime: "antigravity", model: "test-model" },
  };
  const res = await app.request("/" + s.id + "/bindings", {
    method: "PUT",
    body: JSON.stringify({ level: "project", bindings }),
  });
  expect(res.status).toBe(200);
  expect(store.settings(s).project).toEqual(bindings);
  expect(store.native(s).models).toEqual([]);
  expect(() => store.create(s.workspaceId, "Test", "unknown")).toThrow("studio_room_unavailable");
  writeFileSync(join(root, "outside.blend"), "secret");
  symlinkSync(join(root, "outside.blend"), join(directory, "a.blend"));
  expect(() => trustedBlend(directory, "a.blend")).toThrow("studio_symlink");
  expect(() => trustedBlend(directory, "../outside.blend")).toThrow();
  store.db.query("UPDATE workspaces SET archived=1").run();
  expect(() => store.session(s.id)).toThrow("studio_project_unavailable");
});
for (const kind of ["antigravity", "codex"] as ExternalKind[]) {
  test(
    kind + " official transport handles capability snapshots, resume, denial, exit, quota, timeout and cancellation",
    async () => {
      const { s, root, runtimes } = fixture();
      const log = join(root, "trace");
      const launch = (behavior: string) => ({
        file: process.execPath,
        args: [join(import.meta.dir, "fixtures/agent.mjs"), kind, behavior, log],
        cwd: root,
        timeout: behavior === "wait" ? 350 : 2000,
      });
      const connection = await probe(kind, launch("ok"));
      const binding = freezeStudioRole("orchestrator", { runtime: kind, model: "test-model" }, connection);
      if (kind === "antigravity")
        expect(() => freezeStudioRole("executor", { ...binding, subscriptionOnly: true }, connection)).toThrow(
          "unconfirmed",
        );
      let thread: string | undefined;
      const run = async (behavior: string, signal?: AbortSignal) => {
        const handle = await runtimes.open({
          runtimeKind: kind,
          sessionId: s.id,
          agentSessionId: "job",
          agentId: "orchestrator",
          workspaceId: s.workspaceId,
          runtimeOptions: {
            studio: {
              binding,
              directory: root,
              thread,
              saveThread: (value: string) => {
                thread = value;
              },
              images: [],
              launch: launch(behavior),
            },
          },
        });
        try {
          return await runtimes.run(handle.id, { taskId: "task", prompt: "Review", signal });
        } finally {
          await runtimes.close(handle.id);
        }
      };
      expect(await run("ok")).toEqual([{ type: "text_delta", text: "controlled" }]);
      await expect(run("exit")).rejects.toThrow("offline");
      await run("ok");
      expect(readFileSync(log, "utf8")).toContain(kind === "codex" ? "thread/resume" : "session/load");
      await expect(run("deny")).rejects.toThrow("permission_denied");
      await expect(run("quota")).rejects.toThrow("quota");
      await expect(run("wait")).rejects.toThrow("timeout");
      await expect(run("wait", AbortSignal.timeout(160))).rejects.toThrow();
    },
    12000,
  );
}

test("new Work conversations can start in an isolated managed workspace without a project or Blender", async () => {
  const { store, root, s } = fixture();
  const app = studioRoutes(store);
  const lead = { runtime: "codex", model: "test-model" } as const;
  store.bind(s, "global", { orchestrator: lead });
  store.bind(s, "project", { executor: lead });
  const defaults = await app.request("/defaults");
  expect(await defaults.json()).toEqual({ global: { orchestrator: lead }, project: {} });
  const create = (room: string | null) =>
    app.request("/sessions", { method: "POST", body: JSON.stringify({ title: "hello", workspace: null, room }) });
  expect((await create("foreign")).status).toBe(409);
  const res = await create(null);
  expect(res.status).toBe(200);
  const session = store.session(((await res.json()) as { id: string }).id);
  const workspace = store.project(session.workspaceId).ws;
  expect(workspace.ownership).toBe("managed");
  expect(workspace.ownerSessionId).toBe(session.id);
  // macOS exposes the temporary root via /var, while managed workspaces store its physical path.
  const expectedPath = join(realpathSync(root), "managed", session.id).normalize("NFC");
  expect(workspace.displayPath).toBe(expectedPath);
  expect(workspace.canonicalPath).toBe(expectedPath);
  expect(store.list(workspace.id).map((item) => item.title)).toEqual(["hello"]);
  expect(session.baseline).toBeNull();
  expect(store.versions(session.id)).toEqual([]);
  expect(store.settings(session).global.orchestrator).toEqual(lead);
});
