// Standalone real Blender test. Vendor transports use two isolated, unprivileged test peers.
import { home } from "./smoke";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { openDb } from "../../apps/sidecar/src/db";
import { WorkspaceManager } from "../../apps/sidecar/src/workspace/manager";
import { WorkspaceLeaseManager } from "../../apps/sidecar/src/workspace/leases";
import { AttachmentResolver } from "../../apps/sidecar/src/attachments/resolver";
import { ExecutionEventStore } from "../../apps/sidecar/src/store/execution-event-store";
import { RuntimeManager } from "../../apps/sidecar/src/runtime/runtime-manager";
import { StudioStore } from "../../apps/sidecar/src/studio/store";
import { Driver } from "../../apps/sidecar/src/studio/driver";
import { Tasks, startSchema, type Task } from "../../apps/sidecar/src/studio/tasks";
import { registerOfficialRuntimes } from "../../apps/sidecar/src/studio/external";
import { candidate } from "../../apps/sidecar/src/studio/candidate";
const dir = join(home, "data"),
  db = openDb(join(dir, "socrates.db"));
const workspaces = new WorkspaceManager(db);
const store = new StudioStore(
  db,
  dir,
  workspaces,
  new WorkspaceLeaseManager(db, "loop"),
  new AttachmentResolver(db, dir),
);
const session = store.list(workspaces.select(join(home, "project")).id)[0]!.id;
const manager = new RuntimeManager(db, new ExecutionEventStore(db));
registerOfficialRuntimes(manager);
const log = join(home, "controlled.ndjson");
const driver = new Driver(store, manager, (kind, cwd) => ({
  file: process.execPath,
  cwd,
  args: [join(import.meta.dir, "../../apps/sidecar/src/studio/fixtures/agent.mjs"), kind, "studio", log],
}));
const swarm = process.argv.includes("--swarm");
const tasks = new Tasks(store, driver);
store.bind(store.session(session), "session", {
  coordinator: { runtime: "antigravity", model: "test-model" },
  lookdev: { runtime: "codex", model: "test-model" },
  technical_artist: { runtime: "antigravity", model: "test-model" },
  verifier: { runtime: "codex", model: "test-model" },
  orchestrator: { runtime: "antigravity", model: "test-model" },
  executor: { runtime: "codex", model: "test-model" },
});
async function settle(id: string) {
  for (let i = 0; i < 3000; i++) {
    const task = tasks.get<Task>(session, id);
    if (task.status !== "running") return task;
    await Bun.sleep(100);
  }
  throw Error("timeout");
}
for (const goal of ["dim the brightest near lamps", "brighten only the nearest pair"]) {
  const base = store.session(session).baseline!;
  const input = startSchema.parse({
    request: crypto.randomUUID(),
    mode: swarm ? "swarm" : "orchestrator",
    goal,
    base,
    confirm: true,
  });
  const { id } = await tasks.start(session, input);
  assert.equal((await tasks.start(session, input)).id, id);
  const pending = await settle(id);
  assert.equal(pending.status, "approval", pending.error);
  tasks.control(session, id, { action: "approve", epoch: pending.epoch });
  const done = await settle(id);
  assert.equal(done.status, "needs_review", done.error);
  if (swarm) {
    const events = tasks.events(done);
    const count = events.filter((e) => e.kind === "call").length;
    assert.equal(events.filter((e) => e.kind === "return").length, 1);
    assert.ok(events.find((e) => e.kind === "ask" && e.author === "coordinator"));
    assert.equal(events.filter((e) => e.kind === "retired").length, 3);
    console.log({ count, swarm: done.lines?.map((l) => [l.assignment, l.state, l.cycle]) });
  }
  const next = store.version(session, done.candidate!);
  assert.notEqual(store.version(session, base).pixelHash, next.pixelHash);
  assert.equal(next.changes!.length, 2);
  assert.equal(store.session(session).baseline, base);
  const before = readFileSync(log).length;
  const row = db.query<{ body: string }, [string]>("SELECT body FROM studio_versions WHERE id=?").get(next.id)!;
  // Simulate process death after the private receipt, before the database commit.
  db.query("DELETE FROM studio_versions WHERE id=?").run(next.id);
  const recovered = await candidate(store, session, base, base, tasks.writeKey(done), done.edits!);
  assert.equal(recovered.hash, JSON.parse(row.body).hash);
  assert.equal(recovered.id, next.id);
  assert.equal(readFileSync(log).length, before);
  console.log({
    goal,
    folder: store.folder(next.id),
    changes: next.changes,
    checks: next.checks,
    hash: next.pixelHash,
  });
  if (goal.startsWith("dim")) store.promote(session, base, next.id);
}
const logs = readFileSync(log, "utf8");
assert.ok(
  logs.includes(swarm ? "担任本轮美术负责人" : "担任美术指导") &&
    logs.includes("thread/start") &&
    logs.includes("session/load"),
);
db.close();
