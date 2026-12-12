import { expect, test } from "bun:test";
import { freezeStudioRole, type StudioBindings, type StudioTask } from "@socrates/core";
import { controlled } from "./fixtures/work";
import { Tasks, startSchema, type Task } from "./tasks";
import { studioRoutes } from "./routes";
import { messageSchema, recentDialogue } from "./conversation";

const codex = { runtime: "codex", model: "test-model" } as const;
const agy = { runtime: "antigravity", model: "test-model" } as const;
const expected = {
  orchestrator: codex,
  executor: agy,
  coordinator: agy,
  lookdev: codex,
  technical_artist: agy,
  verifier: codex,
};
function message(goal: string, options: object = {}) {
  return messageSchema.parse({
    request: crypto.randomUUID(),
    goal,
    mode: "direct",
    expected,
    confirm: true,
    ...options,
  });
}
async function fresh() {
  const f = await controlled();
  const s = f.store.create(f.s.workspaceId, "Conversation", null);
  f.store.bind(s, "session", expected);
  const wait = async (job: StudioTask) => {
    for (let i = 0; i < 800; i++) {
      const t = f.tasks.get<Task>(job.session, job.id);
      if (t.status !== "running") return t;
      await Bun.sleep(10);
    }
    throw Error("conversation did not finish");
  };
  return { ...f, session: s.id, wait };
}

test("no scene: official Codex and ACP peers follow up in one session, never auto-switch or replay", async () => {
  const { tasks, store, session, wait, calls, close } = await fresh();
  try {
    const first = message("Which camera?", { documents: [{ name: "notes.md", text: "first document" }] });
    const [a, b] = await Promise.all([tasks.message(session, first), tasks.message(session, first)]);
    expect(a.id).toBe(b.id);
    const result = await wait(a);
    expect(result.status).toBe("ready");
    expect(result.base).toBeNull();
    expect(result.review).toContain("notes.md");
    expect(result.calls).toBe(1);
    expect(Object.keys(result.roles)).toEqual(["orchestrator"]);
    expect(tasks.events(result).filter((e) => e.kind === "answer")).toHaveLength(1);
    expect(tasks.events(result).every((e) => e.baseRevision === null)).toBe(true);
    await expect(tasks.message(session, { ...first, goal: "Different" })).rejects.toThrow("request_conflict");
    const s = store.session(session);
    store.bind(s, "session", { orchestrator: agy });
    await expect(tasks.message(session, message("stale"))).rejects.toThrow("binding_changed");
    const next = await wait(await tasks.message(session, message("Next?", { expected: { orchestrator: agy } })));
    expect(next.review).toContain("antigravity");
    expect(next.review).toContain("Which camera?");
    expect(next.review).not.toContain("first document");
    const other = store.create(s.workspaceId, "Other", null);
    store.bind(other, "session", { orchestrator: agy });
    const isolated = await wait(
      await tasks.message(other.id, message("unrelated", { expected: { orchestrator: agy } })),
    );
    expect(isolated.review).not.toContain("Which camera?");
    expect(store.versions(session)).toEqual([]);
    expect(calls).toHaveLength(0);
    const reopened = new Tasks(store, tasks.driver);
    expect(reopened.history(session).map((t) => t.review)).toEqual([next.review, result.review]);
    expect(() => reopened.get(other.id, result.id)).toThrow("task_missing");
  } finally {
    await close();
  }
}, 20000);

test("ordinary collaboration hands work to executor, Swarm coordinates workers and verifier with no Blender approval", async () => {
  const { tasks, session, wait, calls, close } = await fresh();
  try {
    const dual = await wait(await tasks.message(session, message("outline", { mode: "orchestrator" })));
    expect(dual.review).toContain("Executor reviewed Plan for outline");
    expect(dual.calls).toBe(3);
    const group = await wait(await tasks.message(session, message("compare", { mode: "swarm" })));
    expect(group.status).toBe("ready");
    expect(group.review).toContain("lookdev report");
    expect(group.review).toContain("technical_artist report");
    expect(group.calls).toBe(6);
    expect(group.lines?.every((line) => line.state === "verified")).toBe(true);
    expect(tasks.events(group).filter((e) => e.kind === "handoff" && e.recipients.includes("verifier"))).toHaveLength(
      2,
    );
    expect(tasks.events(group).some((e) => e.kind === "approval")).toBe(false);
    expect(group.edits).toBeUndefined();
    const limited = await wait(
      await tasks.message(session, message("bounded", { mode: "swarm", pool: ["technical_artist"], budget: 1 })),
    );
    expect(limited.status).toBe("failed");
    expect(limited.error).toBe("studio_call_limit");
    expect(limited.calls).toBe(1);
    expect(calls).toHaveLength(0);
  } finally {
    await close();
  }
}, 20000);

test("read-only messages reject edits, stale consent, extra fields, invalid images and unbound agents", async () => {
  const { store, session, close, tasks, start } = await fresh();
  try {
    const draft = message("hello");
    for (const invalid of [
      { confirm: false },
      { base: null },
      { objects: [] },
      { region: {} },
      { goal: " " },
      { documents: [{ name: "x", text: "a".repeat(16001) }] },
    ])
      expect(messageSchema.safeParse({ ...draft, ...invalid }).success).toBe(false);
    expect(startSchema.safeParse({ ...start(), base: null }).success).toBe(false);
    await expect(tasks.start(session, start())).rejects.toThrow("revision_unknown");
    await expect(tasks.message(session, { ...draft, refs: ["missing"] })).rejects.toThrow("foreign_image");
    store.bind(store.session(session), "session", {});
    await expect(tasks.message(session, draft)).rejects.toThrow("unavailable");
    expect(tasks.history(session)).toEqual([]);
    const textOnly = {
      runtime: "codex" as const,
      status: "ready" as const,
      models: [{ id: codex.model, label: "Text", efforts: [], vision: false }],
      resume: false,
      funding: "unknown" as const,
    };
    expect(() => freezeStudioRole("orchestrator", codex, textOnly)).toThrow("vision_required");
    expect(freezeStudioRole("orchestrator", codex, textOnly, "conversation").vision).toBe(false);
  } finally {
    await close();
  }
});

test("stream previews are transient; cancellation, crash and restart cannot repeat a call", async () => {
  const { tasks, driver, store, session, close } = await fresh();
  try {
    let count = 0;
    let finish = () => {};
    driver.call = async ({ signal, onText }) => {
      count++;
      onText?.("partial answer");
      return new Promise((resolve, reject) => {
        finish = () => resolve({ output: "late", usage: undefined });
        signal.addEventListener("abort", () => reject(Error("aborted")), { once: true });
      });
    };
    const t = await tasks.message(session, message("stop"));
    expect(tasks.partial(t)).toBe("partial answer");
    await expect(tasks.message(session, message("overlap"))).rejects.toThrow("busy");
    for (const action of ["approve", "reject", "append"] as const)
      expect(() => tasks.control(session, t.id, { epoch: t.epoch, action, text: "change" })).toThrow(
        "transition_invalid",
      );
    const cancelled = tasks.control(session, t.id, { epoch: t.epoch, action: "cancel" });
    expect(tasks.partial(cancelled)).toBe("");
    expect(tasks.events(cancelled).some((e) => e.kind === "answer")).toBe(false);
    const pending = await tasks.message(session, message("restart"));
    const restored = new Tasks(store, driver);
    expect(restored.get(session, pending.id).status).toBe("interrupted");
    expect(count).toBe(2);
    expect(recentDialogue(restored.history(session))).toEqual([]);
    finish();
    await Bun.sleep(10);
    expect(restored.get(session, pending.id).status).toBe("interrupted");
    expect(restored.events(pending).some((event) => event.kind === "answer")).toBe(false);
  } finally {
    await close();
  }
});

test("native HTTP conversation accepts text before import and while a scene is open, with no tool grants", async () => {
  const { store, driver, s, calls, close, wait } = await fresh();
  try {
    const app = studioRoutes(store, driver.manager);
    const bindings: StudioBindings = { orchestrator: store.settings(s).project.orchestrator };
    const post = (session: string, body: unknown) =>
      app.request("/" + session + "/messages", { method: "POST", body: JSON.stringify(body) });
    const blank = store.create(s.workspaceId, "No scene", s.roomId);
    for (const id of [blank.id, s.id]) {
      const payload = message("hi", { expected: bindings });
      expect((await post(id, { ...payload, base: s.baseline })).status).toBe(409);
      const res = await post(id, payload);
      expect(res.status).toBe(200);
      const ready = await wait((await res.json()) as StudioTask);
      expect(ready.review).toContain("Native conversation response");
      expect(ready.base).toBeNull();
      const feed = await app.request("/" + id + "/tasks/" + ready.id + "/events?after=1");
      expect(await feed.text()).toContain('"kind":"answer"');
    }
    expect(store.session(s.id).baseline).toBe(s.baseline);
    expect(calls).toHaveLength(2);
    expect(calls[1]).not.toContain("image/png");
  } finally {
    await close();
  }
}, 15000);
