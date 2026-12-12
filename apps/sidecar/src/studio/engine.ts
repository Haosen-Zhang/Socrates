import { join } from "node:path";
import { existsSync } from "node:fs";
import type { EngineCheck, EngineState, LanternAsset } from "@socrates/core";
import { Assets, assetFile } from "./assets";
import { now, type StudioStore } from "./store";
import {
  cleanup,
  stillRunning,
  editorRunner,
  execute,
  installed,
  prepare,
  reconcile,
  stageDir,
  type EditorRunner,
} from "./unreal";
import { assertCurrent } from "./candidate";
const running = (state: EngineState) => ["starting", "importing", "capturing"].includes(state);
const failure = (error: unknown) =>
  error instanceof Error && /^studio_[a-z_]+$/.test(error.message) ? error.message : "studio_engine_invalid_response";
export class EngineChecks {
  private root: string;
  private assets: Assets;
  private serial = Promise.resolve();
  constructor(
    readonly store: StudioStore,
    private runtime: EditorRunner = editorRunner,
    readonly availability: () => ReturnType<typeof installed> = installed,
  ) {
    this.root = join(store.root, "studio", "ue5");
    this.assets = new Assets(store);
    for (const row of store.db.query<{ body: string }, []>("SELECT body FROM studio_engine").all()) {
      const job: EngineCheck = JSON.parse(row.body);
      if (!running(job.state)) continue;
      job.state = "interrupted";
      job.issues = ["studio_engine_interrupted"];
      try {
        const dir = stageDir(this.root, job.id);
        const asset = this.asset(job.session, job.assetId);
        const result = reconcile(dir, asset);
        if (result.issues.length === 0) this.finish(job, result);
      } catch {
        /* Preserve the interruption. Never relaunch the editor on a read. */
      }
      this.persist(job);
    }
  }
  private asset(session: string, id: string) {
    const a = this.assets.get(session, id);
    const v = this.store.version(session, a.base);
    assertCurrent(this.store, session, a.base, v);
    assetFile(this.store, a, "lantern.fbx");
    return a;
  }
  list(session: string) {
    this.store.session(session);
    return this.store.db
      .query<{ body: string }, [string]>("SELECT body FROM studio_engine WHERE session_id=? ORDER BY rowid DESC")
      .all(session)
      .map((r) => JSON.parse(r.body) as EngineCheck);
  }
  private persist(job: EngineCheck) {
    this.store.db.query("UPDATE studio_engine SET body=? WHERE id=?").run(JSON.stringify(job), job.id);
  }
  private finish(job: EngineCheck, result: ReturnType<typeof reconcile>) {
    if (result.png)
      job.screenshot = this.store.attachments.importClipboardBytes(
        this.store.session(job.session).workspaceId,
        "player.png",
        result.png,
      ).id;
    job.report = result.report;
    job.log = result.log;
    job.issues = result.issues;
    job.state = result.issues.length ? "partial" : "complete";
  }
  start(session: string, id: string, request: string) {
    const a = this.asset(session, id);
    const hash = a.hashes["lantern.fbx"]!;
    const previous = this.list(session);
    const same = previous.find((j) => j.request === request);
    if (same) {
      if (same.assetId !== id || same.digest !== hash) throw Error("studio_request_conflict");
      return same;
    }
    const old = previous.find((j) => j.digest === hash && j.state !== "cleaned");
    if (old) return old;
    const job: EngineCheck = {
      session,
      assetId: id,
      id: crypto.randomUUID(),
      request,
      digest: hash,
      base: a.base,
      created: now(),
      state: "starting",
      issues: [],
      log: [],
      attempt: previous.filter((j) => j.digest === hash).length + 1,
    };
    this.store.db
      .query("INSERT INTO studio_engine VALUES(?,?,?,?,?)")
      .run(job.id, session, request, hash, JSON.stringify(job));
    this.serial = this.serial
      .then(() => this.run(job, a))
      .catch((e) => {
        job.issues = [failure(e)];
        job.state = "failed";
        this.persist(job);
      });
    return job;
  }
  private async run(job: EngineCheck, a: LanternAsset) {
    const available = this.availability();
    if (available !== "available") {
      job.state = available === "missing" ? "missing" : "failed";
      job.issues = ["studio_engine_" + available];
      this.persist(job);
      return;
    }
    const current = this.asset(job.session, job.assetId);
    const dir = prepare(this.root, job.id, current, assetFile(this.store, current, "lantern.fbx"));
    const result = await execute(dir, a, this.runtime, (p) => {
      job.state = p.phase === "capturing" ? "capturing" : "importing";
      job.log = p.log;
      this.persist(job);
    });
    this.asset(job.session, job.assetId);
    this.finish(job, result);
    this.persist(job);
  }
  manage(session: string, id: string, action: "clean" | "retry", request: string) {
    const jobs = this.list(session);
    const job = jobs.find((j) => j.id === id);
    if (!job || running(job.state)) throw Error("studio_engine_busy");
    if (action === "retry") {
      const previous = jobs.find((j) => j.request === request);
      if (previous && previous.assetId === job.assetId) return previous;
      if (previous || job.state === "complete" || job.state === "cleaned") throw Error("studio_request_conflict");
      this.asset(session, job.assetId);
    }
    const dir = stageDir(this.root, id);
    if (job.state === "interrupted" && existsSync(dir)) {
      // Only reconcile potentially live processes. Never delete a project still open in an editor.
      if (stillRunning(dir)) throw Error("studio_engine_busy");
      if (existsSync(join(dir, "progress.json"))) {
        try {
          this.finish(job, reconcile(dir, this.asset(session, job.assetId)));
          this.persist(job);
          if (action === "retry" && (job.state as EngineState) === "complete") return job;
        } catch {
          /* A dead process may leave incomplete output. Only the marked stage can be removed. */
        }
      }
    }
    if (job.state !== "cleaned") cleanup(this.root, id);
    job.state = "cleaned";
    this.persist(job);
    return action === "clean" ? job : this.start(session, job.assetId, request);
  }
}
