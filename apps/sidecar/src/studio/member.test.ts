import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { controlled } from "./fixtures/work";
import { messageSchema } from "./conversation";
import { type Task } from "./tasks";

const peer = { runtime: "codex", model: "test-model" } as const;
const roles = { coordinator: peer, lookdev: peer, technical_artist: peer, verifier: peer };
const message = (text: string) => ({
  request: crypto.randomUUID(),
  role: "lookdev" as const,
  text,
  confirm: true as const,
});

test("live Swarm worker can answer privately, keeps scope, deduplicates and retires", async () => {
  const { s, store, tasks, driver, settled, close } = await controlled();
  let finish = () => {};
  let ready = () => {};
  const running = new Promise<void>((resolve) => {
    ready = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    finish = resolve;
  });
  try {
    store.bind(s, "session", roles);
    const original = driver.call.bind(driver);
    driver.call = async (input) => {
      if (input.role === "lookdev" && input.assignment.stage === "contribute") {
        ready();
        await gate;
      }
      if (input.assignment.stage === "direct") {
        expect(input.private).toBe(true);
        expect(input.assignment.assignment).toBeTruthy();
      }
      return original(input);
    };
    const run = await tasks.message(
      s.id,
      messageSchema.parse({
        mode: "swarm",
        goal: "plan",
        expected: roles,
        confirm: true,
        request: crypto.randomUUID(),
      }),
    );
    await running;
    const stale = tasks.get<Task>(s.id, run.id);
    const input = message("private remark");
    await tasks.team.direct(stale, input);
    const cost = tasks.get(s.id, run.id).calls;
    await tasks.team.direct(stale, input);
    await expect(tasks.team.direct(stale, { ...input, text: "forged" })).rejects.toThrow("request_conflict");
    expect(tasks.get(s.id, run.id).calls).toBe(cost);
    expect(
      tasks
        .events(stale)
        .filter((e) => e.private)
        .map((e) => e.text),
    ).toEqual(["private remark", "Private response"]);
    finish();
    const final = await settled(run.id);
    expect(final.status).toBe("ready");
    expect(final.retired).toContain("lookdev");
    await expect(tasks.team.direct(stale, message("late"))).rejects.toThrow("member_idle");
    expect(
      tasks
        .events(final)
        .filter((e) => !e.private)
        .some((e) => /private remark|Private response/.test(e.text)),
    ).toBe(false);
  } finally {
    finish();
    await close();
  }
}, 18000);

test("private calls respect worker concurrency, membership and task epoch", async () => {
  const { s, store, tasks, driver, start, close } = await controlled();
  let ready = () => {};
  const running = new Promise<void>((resolve) => {
    ready = resolve;
  });
  try {
    store.bind(s, "session", roles);
    const original = driver.call.bind(driver);
    driver.call = async (input) => {
      if (input.assignment.stage === "work") {
        ready();
        throw await new Promise<Error>((resolve) => {
          input.signal.addEventListener("abort", () => resolve(Error("cancelled")), { once: true });
        });
      }
      return original(input);
    };
    const job = await tasks.start(s.id, { ...start(), mode: "swarm", concurrency: 1 });
    await running;
    const worker = tasks.get<Task>(s.id, job.id);
    await expect(tasks.team.direct(worker, message("no slot"))).rejects.toThrow("member_busy");
    await expect(tasks.team.direct(worker, { ...message("unassigned"), role: "modeler" })).rejects.toThrow(
      "member_idle",
    );
    tasks.control(s.id, job.id, { action: "cancel", epoch: worker.epoch });
    await expect(tasks.team.direct(worker, message("stale"))).rejects.toThrow("task_changed");
    expect(tasks.events(worker).filter((e) => e.private)).toEqual([]);
    await Bun.sleep(25);
  } finally {
    await close();
  }
}, 12000);

test("private conversation leaves authorizations unchanged and stopping one member invalidates only its tool", async () => {
  const { s, store, tasks, settled, close } = await controlled();
  try {
    store.bind(s, "session", roles);
    writeFileSync(join(store.project(s.workspaceId).ws.canonicalPath, "brief.md"), "review only");
    const run = await tasks.message(
      s.id,
      messageSchema.parse({
        request: crypto.randomUUID(),
        expected: roles,
        mode: "swarm",
        workspaceTools: "ask",
        goal: "read the brief",
        confirm: true,
      }),
    );
    let task = tasks.get<Task>(s.id, run.id);
    for (let i = 0; i < 800 && task.toolSteps?.length !== 2; i++) {
      await Bun.sleep(10);
      task = tasks.get<Task>(s.id, run.id);
    }
    const left = task.toolSteps!.find((step) => step.role === "lookdev")!;
    const right = task.toolSteps!.find((step) => step.role === "technical_artist")!;
    await tasks.team.direct(task, message("status?"));
    expect(tasks.get(s.id, task.id).toolSteps).toEqual(task.toolSteps);
    tasks.team.stop(task, "lookdev");
    const snapshot = tasks.get(s.id, run.id);
    expect(snapshot.toolSteps?.find((step) => step.id === left.id)?.status).toBe("interrupted");
    expect(snapshot.toolSteps?.find((step) => step.id === right.id)?.status).toBe("pending");
    expect(() => tasks.tools.preview(s.id, task.id, left.id)).toThrow("expired");
    tasks.tools.decide(s.id, run.id, { id: right.id, epoch: task.epoch, decision: "allow" });
    const done = await settled(run.id);
    expect(done.status).toBe("ready");
    expect(done.review).toContain("review only");
    expect(done.review).not.toContain("Private response");
  } finally {
    await close();
  }
}, 18000);
