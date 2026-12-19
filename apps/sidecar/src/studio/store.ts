import type { Database } from "bun:sqlite";
import { join } from "node:path";
import { realpathSync, statSync } from "node:fs";
import type { StudioConversation, SceneVersion, StudioBindings, StudioSession, StudioConnection } from "@socrates/core";
import type { WorkspaceManager } from "../workspace/manager";
import type { WorkspaceLeaseManager } from "../workspace/leases";
import type { AttachmentResolver } from "../attachments/resolver";
import { resolveSessionRunProfile } from "../services/run-profile";
import { nativeQuota } from "./quota";
import { digest, trustedBlend, background, stableRead } from "./blender";

export const now = () => new Date().toISOString();
export class StudioStore {
  constructor(
    readonly db: Database,
    readonly root: string,
    readonly workspaces: WorkspaceManager,
    readonly leases: WorkspaceLeaseManager,
    readonly attachments: AttachmentResolver,
  ) {}

  project(id: string) {
    const ws = this.workspaces.get(id);
    if (!ws || ws.archived || realpathSync(ws.canonicalPath) !== ws.canonicalPath)
      throw Error("studio_project_unavailable");
    const info = statSync(ws.canonicalPath, { bigint: true });
    return { ws, identity: digest([ws.identityHash, info.dev, info.ino].join(":")) };
  }
  list(workspace: string): StudioConversation[] {
    this.project(workspace);
    return this.db
      .query<StudioConversation, [string]>(`
        SELECT s.id,s.title,s.room_id roomId,n.section,n.pinned,n.archived,n.unread
        FROM studio_sessions s LEFT JOIN studio_navigation n ON n.session_id=s.id
        WHERE s.workspace_id=? ORDER BY coalesce(n.pinned,0) DESC,s.rowid DESC`)
      .all(workspace)
      .map(row => ({...row, pinned: !!row.pinned, archived: !!row.archived, unread: !!row.unread}));
  }
  create(workspace: string, title: string, room: string | null) {
    return this.createSession(workspace, title, room, crypto.randomUUID());
  }
  private createSession(workspace: string, title: string, room: string | null, id: string) {
    const { identity } = this.project(workspace);
    return this.db.transaction(() => {
      this.db
        .query("INSERT INTO studio_sessions VALUES(?,?,?,?,?,NULL,?)")
        .run(id, workspace, identity, room, title, now());
      return this.session(id);
    })();
  }
  createLocal(title: string) {
    const id = crypto.randomUUID();
    const workspace = this.workspaces.createManaged(id, "Socrates");
    try {
      return this.createSession(workspace.id, title, null, id);
    } catch (error) {
      this.workspaces.discardManaged(id);
      throw error;
    }
  }
  session(id: string, includeArchived = false) {
    const s = this.db
      .query<
        StudioSession,
        [string]
      >("SELECT id,workspace_id workspaceId,root_identity identity,room_id roomId,baseline,title FROM studio_sessions WHERE id=?")
      .get(id);
    if (!includeArchived && this.db.query("SELECT 1 FROM studio_navigation WHERE session_id=? AND archived=1").get(id))
      throw Error("studio_session_archived");
    if (!s || s.identity !== this.project(s.workspaceId).identity) throw Error("studio_project_changed");
    if (
      s.roomId &&
      !this.db
        .query("SELECT 1 FROM sessions WHERE id=? AND kind='cowork' AND workspace_id=? AND archived=0")
        .get(s.roomId, s.workspaceId)
    )
      throw Error("studio_room_unavailable");
    return s;
  }
  native(s: StudioSession): StudioConnection {
    const rows = this.db
      .query<
        { agent_id: string },
        [string]
      >("SELECT agent_id FROM session_agents WHERE session_id=? AND execution_eligible=1")
      .all(s.roomId ?? "");
    return {
      runtime: "native_ai_sdk",
      status: "ready",
      funding: "api",
      resume: true,
      models: rows.flatMap(({ agent_id }) => {
        const p = resolveSessionRunProfile(this.db, s.roomId!, agent_id);
        if (!this.db.query("SELECT id FROM providers WHERE id=? AND enabled=1").get(p.providerId)) return [];
        return [
          {
            agentId: agent_id,
            id: p.modelId,
            quota: nativeQuota(
              {
                roomId: s.roomId!,
                agentId: agent_id,
                providerConnectionId: p.providerId,
                runProfileVersion: p.configurationVersion,
              },
              p.modelId,
            ),
            label: p.nickname + " · " + p.modelId,
            vision: p.modelCapabilities.imageInput === true,
            efforts: Array.isArray(p.modelCapabilities.reasoningEfforts) ? p.modelCapabilities.reasoningEfforts : [],
          },
        ];
      }),
    };
  }
  private bindings(scope: string): StudioBindings {
    return JSON.parse(
      this.db.query<{ bindings: string }, [string]>("SELECT bindings FROM studio_settings WHERE scope=?").get(scope)
        ?.bindings ?? "{}",
    );
  }
  defaults(workspace?: string) {
    if (workspace) this.project(workspace);
    return { global: this.bindings("global"), project: workspace ? this.bindings("project:" + workspace) : {} };
  }
  settings(s: StudioSession) {
    return { ...this.defaults(s.workspaceId), session: this.bindings("session:" + s.id) };
  }
  bind(s: StudioSession, level: "global" | "project" | "session", bindings: StudioBindings) {
    const key = level === "global" ? level : level + ":" + (level === "session" ? s.id : s.workspaceId);
    this.db.query("INSERT OR REPLACE INTO studio_settings VALUES(?,?)").run(key, JSON.stringify(bindings));
  }
  versions(session: string) {
    return this.db
      .query<{ body: string }, [string]>("SELECT body FROM studio_versions WHERE session_id=? ORDER BY rowid")
      .all(session)
      .map((r) => JSON.parse(r.body) as SceneVersion);
  }
  version(session: string, id: string) {
    this.session(session);
    const row = this.db
      .query<{ body: string }, [string, string]>("SELECT body FROM studio_versions WHERE session_id=? AND id=?")
      .get(session, id);
    if (!row) throw Error("studio_revision_unknown");
    return JSON.parse(row.body) as SceneVersion;
  }
  folder(id: string) {
    return join(this.root, "studio", "versions", id);
  }
  read(v: SceneVersion) {
    const bytes = stableRead(join(this.folder(v.id), v.parent ? "candidate.blend" : "source.blend"), 512 * 1024 * 1024);
    if (digest(bytes) !== v.hash) throw Error("studio_candidate_changed");
    return bytes;
  }
  image(s: StudioSession, id: string) {
    if (!this.attachments.belongsToWorkspace(id, s.workspaceId)) throw Error("studio_foreign_image");
    const { bytes, record } = this.attachments.read(id);
    if (
      record.status !== "ready" ||
      !/^image\/(png|jpeg|webp)$/.test(record.mediaType) ||
      bytes.length > 10 * 1024 * 1024
    )
      throw Error("studio_invalid_image");
    return { bytes, mediaType: record.mediaType };
  }
  promote(session: string, base: string | null, id: string) {
    return this.db
      .transaction(() => {
        const s = this.session(session);
        if (s.baseline !== base) throw Error("studio_stale_baseline");
        const v = this.version(session, id);
        if (
          this.db
            .query(
              "SELECT 1 FROM studio_tasks WHERE session_id=? AND json_extract(body,'$.status') IN ('running','paused','approval','quota','interrupted')",
            )
            .get(session)
        )
          throw Error("studio_busy");
        if (v.parent && !v.checks?.length) throw Error("studio_unverified_candidate");
        if (digest(trustedBlend(this.project(s.workspaceId).ws.canonicalPath, v.source)) !== v.sourceHash)
          throw Error("studio_source_changed");
        this.read(v);
        this.image(s, v.image);
        this.db.query("UPDATE studio_sessions SET baseline=? WHERE id=?").run(id, session);
        this.db.query("INSERT INTO studio_promotions VALUES(?,?,?,?)").run(session, base, id, now());
      })
      .immediate();
  }
  async importScene(session: string, path: string, request: string, camera?: string) {
    const s = this.session(session);
    const lock = await this.leases.acquireQueued(s.workspaceId, request, {});
    try {
      const prior = this.db
        .query<
          { body: string },
          [string, string]
        >("SELECT body FROM studio_versions WHERE session_id=? AND request_id=?")
        .get(session, request);
      if (prior) {
        const saved: SceneVersion = JSON.parse(prior.body);
        if (saved.source !== path || saved.parent || saved.requestCamera !== camera)
          throw Error("studio_request_conflict");
        return saved;
      }
      const root = this.project(s.workspaceId).ws.canonicalPath;
      const bytes = trustedBlend(root, path),
        hash = digest(bytes);
      const id = crypto.randomUUID();
      const { report, png } = await background(this.folder(id), bytes, { camera });
      if (digest(trustedBlend(root, path)) !== hash) throw Error("studio_source_changed");
      const image = this.attachments.importClipboardBytes(s.workspaceId, "camera.png", png);
      const version: SceneVersion = {
        id,
        parent: null,
        source: path,
        sourceHash: hash,
        hash,
        image: image.id,
        pixelHash: image.sha256,
        report,
        created: now(),
        requestCamera: camera,
      };
      this.db
        .transaction(() => {
          this.session(session);
          this.db
            .query("INSERT INTO studio_versions VALUES(?,?,?,?)")
            .run(id, session, request, JSON.stringify(version));
          if (!s.baseline) this.promote(session, null, id);
        })
        .immediate();
      return version;
    } finally {
      this.leases.release(lock.id);
    }
  }
}
