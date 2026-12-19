import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../db";
import { WorkspaceManager } from "../workspace/manager";
import { WorkspaceLeaseManager } from "../workspace/leases";
import { AttachmentResolver } from "../attachments/resolver";
import { ConversationMemoryStore } from "../store/conversation-memory-store";
import { HistoryStore } from "../store/history-store";
import { SessionStore } from "../store/session-store";
import { StudioStore } from "./store";
import { studioRoutes } from "./routes";
import { convertRoom, inheritedDialogue, organize, publicDialogue } from "./library";
import { recentDialogue } from "./conversation";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const clear of cleanup.splice(0)) clear();
});
function project() {
  const root = mkdtempSync(join(tmpdir(), "studio-library-"));
  const db = openDb(":memory:");
  cleanup.push(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  const manager = new WorkspaceManager(db, join(root, "managed"));
  const store = new StudioStore(
    db,
    root,
    manager,
    new WorkspaceLeaseManager(db, "test"),
    new AttachmentResolver(db, root),
  );
  const select = (name: string) => {
    mkdirSync(join(root, name));
    return manager.select(join(root, name)).id;
  };
  const s = store.create(select("project"), "Conversation", null);
  const other = select("destination");
  const task = (body: object) =>
    db.query("INSERT INTO studio_tasks VALUES(?,?,?,?,?)").run(
      crypto.randomUUID(),
      s.id,
      crypto.randomUUID(),
      "hash",
      JSON.stringify({
        goal: "Question",
        review: "Answer",
        status: "ready",
        base: null,
        messages: [{ text: "private" }],
        documents: [{ text: "secret" }],
        roles: { executor: { model: "private" } },
        ...body,
      }),
    );
  return { store, db, s, other, task, root };
}

test("Work menu persists pin, group, read state and archive without mutating the transcript", async () => {
  const { store, s, task } = project();
  task({});
  const newer = store.create(s.workspaceId, "New", null);
  const app = studioRoutes(store);
  const act = (body: unknown) =>
    app.request("/" + s.id + "/navigation", { method: "POST", body: JSON.stringify(body) });
  expect(store.list(s.workspaceId)[0]?.id).toBe(newer.id);
  for (const update of [
    { action: "rename", title: "  Test  " },
    { action: "pin", value: true },
    { action: "unread", value: true },
    { action: "section", name: "Scenes" },
  ]) {
    expect((await act(update)).status).toBe(200);
  }
  expect(store.list(s.workspaceId)[0]).toMatchObject({
    id: s.id,
    title: "Test",
    pinned: true,
    unread: true,
    section: "Scenes",
    archived: false,
  });
  for (const update of [
    { action: "rename", title: " " },
    { action: "section", name: "a\u202Eb" },
    { action: "move", workspace: s.workspaceId },
    { action: "pin", value: true, archived: true },
  ]) {
    expect((await act(update)).status).toBe(409);
  }
  const before = await app.request("/" + s.id + "/transcript");
  expect(before.headers.get("cache-control")).toBe("no-store");
  expect(await before.json()).toEqual([{ user: "Question", assistant: "Answer", context: true }]);
  expect((await act({ action: "archive", value: true })).ok).toBeTrue();
  expect(store.list(s.workspaceId)[0]?.archived).toBeTrue();
  expect((await app.request("/" + s.id + "/transcript")).ok).toBeFalse();
  expect((await act({ action: "rename", title: "Unexpected" })).ok).toBeFalse();
  expect((await act({ action: "archive", value: false })).ok).toBeTrue();
  expect(store.session(s.id).title).toBe("Test");
  expect(publicDialogue(store, s.id)).toHaveLength(1);
});

test("fork and move copy only public text, with separate execution identity and no inherited authority", () => {
  const { store, s, other, task } = project();
  store.bind(s, "session", { executor: { runtime: "codex", model: "test" } });
  task({});
  task({ goal: "With tools", review: "Summary", toolSteps: [{ result: "secret" }] });
  task({ goal: "With scene", review: "Scene", base: "base" });
  task({ goal: "Failed", status: "failed", review: null });
  organize(store, s.id, { action: "section", name: "Work" });
  const fork = organize(store, s.id, { action: "fork", title: "Branch" });
  expect(fork.workspaceId).toBe(s.workspaceId);
  expect(fork.id).not.toBe(s.id);
  expect(store.list(s.workspaceId).find((row) => row.id === fork.id)?.section).toBe("Work");
  const snapshot = inheritedDialogue(store, fork.id);
  expect(snapshot).toHaveLength(4);
  expect(JSON.stringify(snapshot)).not.toMatch(/private|secret/);
  expect(recentDialogue([], snapshot)).toEqual([{ user: "Question", assistant: "Answer" }]);
  expect(store.settings(store.session(fork.id)).session).toEqual({});
  expect(store.session(fork.id)).toMatchObject({ roomId: null, baseline: null });
  task({ goal: "Later" });
  expect(publicDialogue(store, fork.id)).toHaveLength(4);
  expect(publicDialogue(store, s.id)).toHaveLength(5);
  expect(() => organize(store, fork.id, { action: "move", workspace: s.workspaceId, confirm: true })).toThrow(
    "studio_project_unavailable",
  );
  const moved = organize(store, fork.id, { action: "move", workspace: other, confirm: true });
  expect(store.session(moved.id).workspaceId).toBe(other);
  expect(publicDialogue(store, moved.id)).toEqual(snapshot);
  expect(() => store.session(fork.id)).toThrow("studio_session_archived");
  organize(store, fork.id, { action: "archive", value: false });
  expect(publicDialogue(store, fork.id)).toEqual(snapshot);
});

test("pending tool decisions cannot be hidden or moved; failed transfers roll back", () => {
  const { store, s, other, task, db } = project();
  task({ status: "approval" });
  expect(() => organize(store, s.id, { action: "archive", value: true })).toThrow("studio_busy");
  expect(() => organize(store, s.id, { action: "move", workspace: other, confirm: true })).toThrow("studio_busy");
  expect(store.list(other)).toHaveLength(0);
  expect(store.list(s.workspaceId)[0]?.archived).toBeFalse();
  db.query("UPDATE studio_tasks SET body=json_set(body,'$.status','ready')").run();
  db.query("UPDATE workspaces SET archived=1 WHERE id=?").run(other);
  expect(() => organize(store, s.id, { action: "move", workspace: other, confirm: true })).toThrow(
    "studio_project_unavailable",
  );
  expect(store.session(s.id).workspaceId).toBe(s.workspaceId);
});

const member = {
  primaryAgentId: "a",
  agents: [{ agentId: "a", snapshot: { nickname: "A" }, executionEligible: true }],
};
test("Chat fork has its own durable history, and moving to Work leaves the archived Chat workspace-free", async () => {
  const { store, root, db, other } = project();
  const history = new HistoryStore(db, join(root, "history"));
  const sessions = new SessionStore(db, history);
  const chat = sessions.create({ kind: "chat", mode: "chat", title: "Chat", ...member });
  const thread = new ConversationMemoryStore(db).ensureDefaultThread(chat.id);
  for (const role of ["user", "assistant"] as const) {
    await history.appendMessage({
      roomId: chat.id,
      threadId: thread.id,
      agentId: role === "assistant" ? "a" : null,
      runId: null,
      turnId: null,
      role,
      kind: "text",
      content: role,
      parts: [{ type: "text", text: role }],
      status: "completed",
      idempotencyKey: crypto.randomUUID(),
    });
  }
  await history.appendMessage({
    roomId: chat.id,
    threadId: thread.id,
    agentId: "a",
    runId: null,
    turnId: null,
    role: "assistant",
    kind: "tool_call",
    content: "",
    parts: [{ type: "tool_call", callId: "operation", name: "read_file", input: { path: "private" } }],
    status: "completed",
    idempotencyKey: crypto.randomUUID(),
  });
  const branch = await sessions.forkChat(chat.id, "Fork");
  expect(branch).toMatchObject({ title: "Fork", kind: "chat", archived: false, workspaceId: null });
  expect(sessions.listMessages(branch.id).map((m) => m.content)).toEqual(["user", "assistant"]);
  const journal = readFileSync(history.roomPath(branch.id), "utf8");
  expect(journal).not.toContain("private");
  expect(journal.trim().split("\n")).toHaveLength(2);
  // All desktop platforms must preserve a fork across staging, rollback and recovery.
  const staged = await history.stageSessionDeletion(branch.id);
  expect(existsSync(history.roomPath(branch.id))).toBeFalse();
  staged.rollback();
  expect(readFileSync(history.roomPath(branch.id), "utf8")).toBe(journal);
  await history.stageSessionDeletion(branch.id);
  await new HistoryStore(db, join(root, "history")).bootstrapAll();
  expect(readFileSync(history.roomPath(branch.id), "utf8")).toBe(journal);
  const moved = convertRoom(store, {
    action: "move",
    source: "session",
    id: chat.id,
    workspace: other,
    confirm: true,
    title: "Moved",
  });
  expect(sessions.get(chat.id)).toMatchObject({ archived: true, workspaceId: null });
  expect(sessions.get(branch.id)?.archived).toBeFalse();
  expect(publicDialogue(store, moved.id)).toEqual([{ user: "user", assistant: "assistant", context: true }]);
  expect(store.session(moved.id)).toMatchObject({ workspaceId: other, roomId: null, baseline: null });
});

test("a Work binding protects its Native room from a move", () => {
  const { store, db, s, other } = project();
  const sessions = new SessionStore(db);
  const room = sessions.create({
    kind: "cowork",
    mode: "single_agent",
    title: "Native",
    workspaceId: s.workspaceId,
    ...member,
  });
  store.create(s.workspaceId, "Bound", room.id);
  expect(() =>
    convertRoom(store, {
      action: "move",
      source: "session",
      id: room.id,
      workspace: other,
      confirm: true,
      title: "Move",
    }),
  ).toThrow("studio_room_bound");
  expect(sessions.get(room.id)?.archived).toBeFalse();
  expect(store.list(other)).toHaveLength(0);
});
