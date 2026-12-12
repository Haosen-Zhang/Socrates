import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { controlled } from "./fixtures/work";
import { messageSchema, recentDialogue } from "./conversation";
import { Tasks, type Task } from "./tasks";
import { toolDecision } from "./tool-loop";
import { studioRoutes } from "./routes";

async function job() {
  const f = await controlled({ stateless: true });
  const { store, s, tasks } = f;
  const codex = { runtime: "codex", model: "test-model" } as const;
  const other = { runtime: "antigravity", model: "test-model" } as const;
  const expected = {
    orchestrator: codex,
    executor: other,
    coordinator: other,
    verifier: codex,
    lookdev: codex,
    technical_artist: other,
  };
  store.bind(s, "session", expected);
  const content = crypto.randomUUID();
  writeFileSync(join(store.project(s.workspaceId).ws.canonicalPath, "brief.md"), content);
  const start = (mode = "direct", budget = 14) =>
    tasks.message(
      s.id,
      messageSchema.parse({
        request: crypto.randomUUID(),
        expected,
        goal: "read the brief",
        confirm: true,
        workspaceTools: "ask",
        mode,
        budget,
      }),
    );
  const wait = async (id: string, count = 1) => {
    for (let i = 0; i < 900; i++) {
      const task = tasks.get<Task>(s.id, id);
      if (task.status !== "running") throw Error("early " + task.status + " " + task.error);
      if (task.toolSteps?.filter((step) => step.status === "pending").length === count) return task;
      await Bun.sleep(10);
    }
    throw Error("waiting for approval timed out");
  };
  return { ...f, content, wait, start };
}

test("Codex and stateless ACP use fresh approval per role, continue with real file contents and do not include them in future history", async () => {
  const { s, wait, settled, content, tasks, start, close } = await job();
  try {
    for (const mode of ["direct", "orchestrator", "swarm"]) {
      const task = await start(mode);
      const run = await wait(task.id, mode === "swarm" ? 2 : 1);
      for (const step of run.toolSteps!) {
        expect(step.output).toBeUndefined();
        expect(tasks.tools.preview(s.id, run.id, step.id).preview).toContain("brief.md");
        const allow = { id: step.id, epoch: run.epoch, decision: "allow" } as const;
        expect(() => tasks.tools.decide(s.id, run.id, { ...allow, epoch: allow.epoch + 1 })).toThrow("expired");
        expect(() => tasks.tools.decide("another", run.id, allow)).toThrow("expired");
        expect(() => tasks.tools.decide(s.id, "another", allow)).toThrow("expired");
        expect(toolDecision.safeParse({ ...allow, path: "elsewhere" }).success).toBe(false);
        tasks.tools.decide(s.id, run.id, allow);
        expect(() => tasks.tools.decide(s.id, run.id, allow)).toThrow("expired");
      }
      const done = await settled(run.id);
      expect(done.status).toBe("ready");
      expect(done.calls).toBe(mode === "direct" ? 2 : mode === "orchestrator" ? 4 : 8);
      expect(done.review).toContain(content);
      expect(done.toolSteps?.every((step) => step.status === "done" && step.output?.includes(content))).toBe(true);
      expect(recentDialogue(tasks.history(s.id))).toEqual([]);
      expect(
        tasks
          .events(done)
          .filter((e) => e.kind.startsWith("tool_"))
          .every((e) => !e.text.includes(content)),
      ).toBe(true);
    }
  } finally {
    await close();
  }
}, 40000);

test("decline, cancellation, restart and call limit cannot spend a continuation or replay an approval", async () => {
  const { s, wait, settled, tasks, start, close, store, driver } = await job();
  try {
    const blocked = await settled((await start("direct", 1)).id);
    expect(blocked.error).toBe("studio_call_limit");
    expect(blocked.toolSteps).toBeUndefined();
    for (const choice of ["deny", "cancel", "interrupt"]) {
      const t = await wait((await start()).id);
      const step = t.toolSteps![0]!;
      const ref = { id: step.id, epoch: t.epoch };
      if (choice === "deny") tasks.tools.decide(s.id, t.id, { ...ref, decision: "deny" });
      else if (choice === "cancel") tasks.control(s.id, t.id, { action: "cancel", epoch: t.epoch });
      else new Tasks(store, driver);
      const done = await settled(t.id);
      expect(done.calls).toBe(1);
      expect(done.review).toBeUndefined();
      expect(done.toolSteps![0]!.status).toBe(choice === "deny" ? "denied" : "interrupted");
      expect(() => tasks.tools.decide(s.id, t.id, { ...ref, decision: "allow" })).toThrow("expired");
    }
  } finally {
    await close();
  }
}, 20000);

test("Native message route requires the ask flag and a scoped HTTP decision before executing a tool", async () => {
  const { store, driver, s, close, settled } = await controlled();
  try {
    const app = studioRoutes(store, driver.manager);
    const endpoint = "/" + s.id;
    const post = (path: string, body: object) =>
      app.request(endpoint + path, { method: "POST", body: JSON.stringify(body) });
    const expected = { orchestrator: store.settings(s).project.orchestrator };
    const body = {
      confirm: true,
      expected,
      mode: "direct",
      goal: "list files",
      request: crypto.randomUUID(),
      workspaceTools: "ask",
    };
    expect((await post("/messages", { ...body, workspaceTools: true })).status).toBe(409);
    const result = await post("/messages", body);
    const { id } = (await result.json()) as Task;
    const url = "/tasks/" + id;
    let task: Task | undefined;
    for (let i = 0; i < 100; i++) {
      task = ((await (await app.request(endpoint + url)).json()) as { task: Task }).task;
      if (task.toolSteps?.length) break;
      await Bun.sleep(10);
    }
    const step = task!.toolSteps![0]!;
    expect((await app.request(endpoint + url + "/tools/" + step.id)).status).toBe(200);
    const decision = { id: step.id, epoch: task!.epoch, decision: "allow" };
    expect((await post(url + "/tools", { ...decision, path: "elsewhere" })).status).toBe(409);
    expect((await post(url + "/tools", decision)).status).toBe(200);
    const done = await settled(id);
    expect(done.status).toBe("ready");
    expect(done.toolSteps![0]!.output).toContain("sample.blend");
    expect((await post(url + "/tools", decision)).status).toBe(409);
    expect(
      (await post("/tasks/" + id + "/tools", { decision: "allow", epoch: task!.epoch, id: crypto.randomUUID() }))
        .status,
    ).toBe(409);
  } finally {
    await close();
  }
});

test("pausing before approval requires a fresh proposal, while an uncertain mutation stays blocked", async () => {
  const { s, wait, start, tasks, close, driver, store } = await job();
  try {
    const t = await wait((await start()).id);
    // Simulate the write step persisted by a macOS host before an application restart.
    const step = t.toolSteps![0]!;
    step.tool = "write";
    tasks.save(t);
    const paused = tasks.control(s.id, t.id, { action: "pause", epoch: t.epoch });
    expect(paused.toolSteps![0]!.approvedAt).toBeUndefined();
    const resumed = tasks.control(s.id, t.id, { action: "resume", epoch: paused.epoch });
    const pending = await wait(resumed.id);
    expect(pending.toolSteps).toHaveLength(2);
    expect(() => tasks.tools.decide(s.id, t.id, { id: step.id, epoch: t.epoch, decision: "allow" })).toThrow("expired");
    const next = pending.toolSteps![1]!;
    next.tool = "write";
    next.status = "running";
    next.approvedAt = new Date().toISOString();
    tasks.save(pending);
    await store.leases.acquireQueued(s.workspaceId, "studio:write:" + next.id);
    const recovered = new Tasks(store, driver);
    expect(store.db.query("SELECT 1 FROM workspace_leases").get()).toBeNull();
    const interrupted = recovered.get(s.id, t.id);
    expect(() => recovered.control(s.id, t.id, { action: "resume", epoch: interrupted.epoch })).toThrow(
      "studio_tool_unresolved",
    );
    recovered.control(s.id, t.id, { action: "cancel", epoch: interrupted.epoch });
  } finally {
    await close();
  }
}, 15000);
