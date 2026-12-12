import type { BoardEvent, StudioTask, Speaker } from "@socrates/core";
import { now, type StudioStore } from "./store";
export type Note = Pick<BoardEvent, "author" | "recipients" | "kind" | "text"> &
  Partial<Pick<BoardEvent, "workId" | "eventKey" | "replyTo" | "usage" | "artifactRefs" | "private">>;
export class Journal {
  constructor(readonly store: StudioStore) {}
  history(session: string) {
    this.store.session(session);
    return this.store.db
      .query<{ body: string }, [string]>(
        "SELECT body FROM studio_tasks WHERE session_id=? ORDER BY rowid DESC LIMIT 100",
      )
      .all(session)
      .map((row) => JSON.parse(row.body) as StudioTask);
  }
  get<T extends StudioTask>(session: string, id: string): T {
    this.store.session(session);
    const row = this.store.db
      .query<{ body: string }, [string, string]>("SELECT body FROM studio_tasks WHERE session_id=? AND id=?")
      .get(session, id);
    if (!row) throw Error("studio_task_missing");
    return JSON.parse(row.body);
  }
  events(task: StudioTask, after = 0) {
    this.store.session(task.session);
    return this.store.db
      .query<{ body: string }, [string, number]>("SELECT body FROM studio_events WHERE run_id=? AND seq>? ORDER BY seq")
      .all(task.id, after)
      .map((r) => JSON.parse(r.body) as BoardEvent);
  }
  save(task: StudioTask, note?: Note) {
    const db = this.store.db;
    return db
      .transaction(() => {
        const current = this.get(task.session, task.id);
        if (current.epoch !== task.epoch) throw Error("studio_task_changed");
        db.query("UPDATE studio_tasks SET body=? WHERE id=?").run(JSON.stringify(task), task.id);
        if (!note) return;
        const inScope = (r: Speaker) => r === "host" || r === "user" || !!task.roles[r];
        if (!inScope(note.author) || !note.recipients.length || !note.recipients.every(inScope))
          throw Error("studio_delivery_scope");
        const key = note.eventKey ?? crypto.randomUUID();
        const seen = db
          .query<{ body: string }, [string, string]>("SELECT body FROM studio_events WHERE run_id=? AND event_key=?")
          .get(task.id, key);
        if (seen) {
          const old: BoardEvent = JSON.parse(seen.body);
          if (
            Object.keys(note).some(
              (k) => JSON.stringify(old[k as keyof Note]) !== JSON.stringify(note[k as keyof Note]),
            )
          )
            throw Error("studio_event_conflict");
          return old;
        }
        if (
          note.replyTo &&
          !db.query("SELECT 1 FROM studio_events WHERE run_id=? AND event_key=?").get(task.id, note.replyTo)
        )
          throw Error("studio_missing_parent");
        const seq = db
          .query<{ n: number }, [string]>("SELECT COALESCE(MAX(seq),0)+1 n FROM studio_events WHERE run_id=?")
          .get(task.id)!.n;
        const event: BoardEvent = {
          runId: task.id,
          seq,
          workId: task.id,
          baseRevision: task.base,
          artifactRefs: [],
          ...note,
          eventKey: key,
          at: now(),
        };
        db.query("INSERT INTO studio_events VALUES(?,?,?,?)").run(task.id, seq, key, JSON.stringify(event));
        for (const to of new Set(note.recipients))
          db.query("INSERT INTO studio_delivery VALUES(?,?,?,NULL)").run(task.id, key, to);
        return event;
      })
      .immediate();
  }
  receive(task: StudioTask, role: Speaker, key: string) {
    return (
      this.store.db
        .query("UPDATE studio_delivery SET received=? WHERE run_id=? AND event_key=? AND member=? AND received IS NULL")
        .run(now(), task.id, key, role).changes === 1
    );
  }
}
