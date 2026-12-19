import { SessionStore } from "../store/session-store";
import { z } from "zod";
import { isStudioTaskActive, isReusableProjectWorkspace, type DialogueTurn, type StudioTask } from "@socrates/core";
import type { StudioStore } from "./store";

const name = z
  .string()
  .trim()
  .min(1)
  .max(250)
  .refine((s) => !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s));
export const navigationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("rename"), title: name }).strict(),
  z.object({ action: z.literal("pin"), value: z.boolean() }).strict(),
  z.object({ action: z.literal("unread"), value: z.boolean() }).strict(),
  z.object({ action: z.literal("archive"), value: z.boolean() }).strict(),
  z.object({ action: z.literal("section"), name: name.max(48).nullable() }).strict(),
  z.object({ action: z.literal("fork"), title: name }).strict(),
  z.object({ action: z.literal("move"), workspace: z.uuid(), confirm: z.literal(true) }).strict(),
]);

export function inheritedDialogue(store: StudioStore, id: string): DialogueTurn[] {
  const row = store.db
    .query<{ transcript: string }, [string]>("SELECT transcript FROM studio_inherited_dialogue WHERE session_id=?")
    .get(id);
  return row ? JSON.parse(row.transcript) : [];
}

// Export/fork only user-visible turns. No board traffic, private replies,
// tool output, prompts, file bytes, grants, native rooms or vendor threads.
export function publicDialogue(store: StudioStore, id: string): DialogueTurn[] {
  store.session(id);
  const result = inheritedDialogue(store, id);
  let size = JSON.stringify(result).length;
  const rows = store.db.query<{ body: string }, [string]>(
    "SELECT body FROM studio_tasks WHERE session_id=? ORDER BY rowid",
  );
  for (const row of rows.iterate(id)) {
    const task = JSON.parse(row.body) as StudioTask;
    const turn = {
      user: task.goal,
      assistant: task.review ?? "",
      context: task.base === null && task.status === "ready" && !!task.review && !task.toolSteps?.length,
    };
    size += JSON.stringify(turn).length + 1;
    if (size > 4 * 1024 * 1024 || result.length >= 1000) throw Error("studio_transcript_limit");
    result.push(turn);
  }
  return result;
}

function requireIdle(store: StudioStore, id: string) {
  for (const row of store.db
    .query<{ body: string }, [string]>("SELECT body FROM studio_tasks WHERE session_id=?")
    .iterate(id)) {
    if (isStudioTaskActive(JSON.parse(row.body) as StudioTask)) throw Error("studio_busy");
  }
}

export function organize(store: StudioStore, id: string, update: z.infer<typeof navigationSchema>) {
  const db = store.db;
  return db
    .transaction(() => {
      const s = store.session(id, update.action === "archive" && !update.value);
      db.query("INSERT OR IGNORE INTO studio_navigation(session_id) VALUES(?)").run(id);
      switch (update.action) {
        case "rename":
          db.query("UPDATE studio_sessions SET title=? WHERE id=?").run(update.title, id);
          break;
        case "pin":
          db.query("UPDATE studio_navigation SET pinned=? WHERE session_id=?").run(+update.value, id);
          break;
        case "unread":
          db.query("UPDATE studio_navigation SET unread=? WHERE session_id=?").run(+update.value, id);
          break;
        case "section":
          db.query("UPDATE studio_navigation SET section=? WHERE session_id=?").run(update.name, id);
          break;
        case "archive": {
          if (update.value) requireIdle(store, id);
          db.query("UPDATE studio_navigation SET archived=? WHERE session_id=?").run(+update.value, id);
          break;
        }
        case "move":
        case "fork": {
          // A project move is atomic, with the original project-bound execution
          // journal archived in place. Never rebind or replay approvals in a new root.
          const moving = update.action === "move";
          if (moving) {
            requireIdle(store, id);
            if (update.workspace === s.workspaceId || !isReusableProjectWorkspace(store.project(update.workspace).ws))
              throw Error("studio_project_unavailable");
          }
          const dialogue = publicDialogue(store, id);
          const next = store.create(moving ? update.workspace : s.workspaceId, moving ? s.title : update.title, null);
          db.query("INSERT INTO studio_inherited_dialogue VALUES(?,?)").run(next.id, JSON.stringify(dialogue));
          if (moving) {
            db.query(
              "INSERT INTO studio_navigation(session_id,pinned,unread) SELECT ?,pinned,unread FROM studio_navigation WHERE session_id=?",
            ).run(next.id, id);
            db.query("UPDATE studio_navigation SET archived=1 WHERE session_id=?").run(id);
          } else {
            db.query(
              "INSERT INTO studio_navigation(session_id,section) SELECT ?,section FROM studio_navigation WHERE session_id=?",
            ).run(next.id, id);
          }
          return { id: next.id, workspaceId: next.workspaceId };
        }
      }
      return { id, workspaceId: s.workspaceId };
    })
    .immediate();
}

export const convertSchema = z
  .object({
    source: z.enum(["room", "session"]),
    id: z.uuid(),
    title: name,
    action: z.enum(["move", "fork"]),
    workspace: z.uuid().optional(),
    confirm: z.literal(true),
  })
  .strict();

/** Keep Chat workspace-free. A move creates a new project conversation and
 * archives the source, never reassigning the workspace of a running room. */
export function convertRoom(store: StudioStore, request: z.infer<typeof convertSchema>) {
  const { source, id, title, action, workspace } = request;
  const db = store.db;
  return db
    .transaction(() => {
      const sessions = new SessionStore(db);
      const session = source === "session" ? sessions.get(id) : null;
      if (source === "session" && (!session || session.archived)) throw Error("studio_room_unavailable");
      if (
        source === "room" &&
        (!db.query("SELECT 1 FROM rooms WHERE id=? AND archived=0").get(id) ||
          db.query("SELECT 1 FROM sessions WHERE legacy_room_id=? OR id=?").get(id, id))
      )
        throw Error("studio_room_unavailable");
      if (action === "move") {
        if (
          !workspace ||
          workspace === session?.workspaceId ||
          !isReusableProjectWorkspace(store.project(workspace).ws)
        )
          throw Error("studio_project_unavailable");
        if (session) {
          if (db.query("SELECT 1 FROM studio_sessions WHERE room_id=?").get(id)) throw Error("studio_room_bound");
          sessions.archive(id, true);
        } else {
          if (
            db.query("SELECT 1 FROM tasks WHERE room_id=? AND status NOT IN ('completed','failed','cancelled')").get(id)
          )
            throw Error("studio_busy");
          db.query("UPDATE rooms SET archived=1 WHERE id=?").run(id);
        }
      } else if (!session?.workspaceId || workspace !== session.workspaceId) throw Error("studio_project_unavailable");

      const messages = session
        ? sessions.listMessages(id).filter((m) => m.kind === "text" && (m.role === "user" || m.role === "assistant"))
        : db
            .query<
              { role: string; content: string },
              [string]
            >("SELECT role,content FROM messages WHERE room_id=? AND role IN ('user','agent') ORDER BY created_at,rowid")
            .all(id);
      const turns: DialogueTurn[] = [];
      let length = 0;
      for (const m of messages) {
        length += m.content.length;
        if (length > 4 * 1024 * 1024 || turns.length >= 1000) throw Error("studio_transcript_limit");
        if (m.role === "user") turns.push({ user: m.content, assistant: "", context: false });
        else {
          const latest = turns.at(-1);
          if (latest && !latest.assistant) {
            latest.assistant = m.content;
            // Native tool output is never promoted to reusable chat context.
            latest.context = session?.kind === "chat" && !!m.content;
          } else turns.push({ user: "", assistant: m.content, context: false });
        }
      }
      const next = store.create(workspace, title, null);
      db.query("INSERT INTO studio_inherited_dialogue VALUES(?,?)").run(next.id, JSON.stringify(turns));
      return { id: next.id, workspaceId: workspace };
    })
    .immediate();
}
