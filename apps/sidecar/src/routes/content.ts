import type { Database } from "bun:sqlite";
import { Hono } from "hono";
import type { AttachmentResolver } from "../attachments/resolver";
import type { WorkspaceManager } from "../workspace/manager";
import { WorkspacePathPolicy } from "../workspace/path-policy";
import { searchWorkspacePaths } from "../workspace/search";
import { browserPolicy, listWorkspaceDirectory, readWorkspacePreview, resolveBrowserPath } from "../workspace/browser";
import { inspectWorkspaceGitDiff, inspectWorkspaceGitStatus } from "../workspace/git-inspection";

export function contentRoutes(db: Database, workspaces: WorkspaceManager, attachments: AttachmentResolver): Hono {
  const app = new Hono();
  app.get("/workspaces/:id/files", (c) => {
    const workspace = workspaces.get(c.req.param("id"));
    if (!workspace) return c.json({ error: "workspace_not_found" }, 404);
    return c.json(searchWorkspacePaths(workspace.canonicalPath, c.req.query("q") ?? ""));
  });
  for (const operation of ["tree", "file", "location"] as const) {
    app.get(`/workspaces/:id/${operation}`, (c) => {
      c.header("Cache-Control", "no-store");
      c.header("X-Content-Type-Options", "nosniff");
      const workspace = workspaces.get(c.req.param("id"));
      if (!workspace || workspace.archived) return c.json({ error: "workspace_not_found" }, 404);
      const path = c.req.query("path") ?? "";
      if (!path && operation !== "tree") return c.json({ error: "relative_path_required" }, 400);
      try {
        const policy = browserPolicy(workspace.canonicalPath);
        if (operation === "tree") return c.json(listWorkspaceDirectory(policy, path));
        if (operation === "location") return c.json({ path: resolveBrowserPath(policy, path) });
        const file = readWorkspacePreview(policy, path);
        if (!Buffer.isBuffer(file)) return c.json(file);
        c.header("Content-Type", "application/octet-stream");
        c.header("Content-Disposition", "attachment");
        return c.body(file);
      } catch (error) {
        const reason = error instanceof Error && /^workspace_\w+$/.test(error.message) ? error.message : "workspace_path_changed";
        return c.json({ error: reason }, reason === "workspace_preview_too_large" ? 413 : 400);
      }
    });
  }
  app.get("/workspaces/:id/git/status", async (c) => {
    const workspace = workspaces.get(c.req.param("id"));
    if (!workspace) return c.json({ error: "workspace_not_found" }, 404);
    try {
      return c.json(await inspectWorkspaceGitStatus(new WorkspacePathPolicy(workspace.canonicalPath)));
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "workspace_git_status_failed" }, 400);
    }
  });
  app.get("/workspaces/:id/git/diff", async (c) => {
    const workspace = workspaces.get(c.req.param("id"));
    if (!workspace) return c.json({ error: "workspace_not_found" }, 404);
    const relativePath = c.req.query("path");
    if (!relativePath) return c.json({ error: "relative_path_required" }, 400);
    try {
      return c.json(await inspectWorkspaceGitDiff(
        new WorkspacePathPolicy(workspace.canonicalPath),
        relativePath,
      ));
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "workspace_git_diff_failed" }, 400);
    }
  });
  app.post("/workspaces/:id/refs", async (c) => {
    const workspace = workspaces.get(c.req.param("id"));
    if (!workspace) return c.json({ error: "workspace_not_found" }, 404);
    const body = await c.req.json().catch(() => null) as { relativePath?: unknown } | null;
    if (typeof body?.relativePath !== "string") return c.json({ error: "relative_path_required" }, 400);
    try {
      const policy = new WorkspacePathPolicy(workspace.canonicalPath);
      const resolved = policy.resolveExisting(body.relativePath);
      const { record, kind } = attachments.importWorkspaceReference(workspace, resolved.relativePath);
      const snapshotHash = record.sha256;
      const existing = db.query<{ id: string }, [string, string]>("SELECT id FROM workspace_refs WHERE workspace_id = ? AND relative_path = ?").get(workspace.id, resolved.relativePath);
      const id = existing?.id ?? crypto.randomUUID();
      if (existing) {
        db.query("UPDATE workspace_refs SET kind = ?, snapshot_hash = ?, snapshot_size = ?, created_at = ? WHERE id = ?")
          .run(kind, snapshotHash, record.byteSize, new Date().toISOString(), id);
      } else {
        db.query(`
          INSERT INTO workspace_refs (id, workspace_id, relative_path, kind, snapshot_hash, snapshot_size, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(id, workspace.id, resolved.relativePath, kind, snapshotHash, record.byteSize, new Date().toISOString());
      }
      return c.json({ id, workspaceId: workspace.id, relativePath: resolved.relativePath, kind, snapshotHash, snapshotSize: record.byteSize }, existing ? 200 : 201);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "workspace_ref_failed" }, 400);
    }
  });
  app.post("/attachments/import", async (c) => {
    const body = await c.req.json().catch(() => null) as { workspaceId?: unknown; relativePath?: unknown } | null;
    if (typeof body?.workspaceId !== "string" || typeof body.relativePath !== "string") return c.json({ error: "invalid_attachment_import" }, 400);
    const workspace = workspaces.get(body.workspaceId);
    if (!workspace) return c.json({ error: "workspace_not_found" }, 404);
    try {
      return c.json(attachments.importWorkspaceFile(workspace, body.relativePath), 201);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "attachment_import_failed" }, 400);
    }
  });
  app.post("/attachments/upload", async (c) => {
    const workspaceId = c.req.query("workspaceId");
    const filename = c.req.query("filename");
    if (!workspaceId || !filename) return c.json({ error: "invalid_attachment_upload" }, 400);
    if (!workspaces.get(workspaceId)) return c.json({ error: "workspace_not_found" }, 404);
    const reader = c.req.raw.body?.getReader();
    if (!reader) return c.json({ error: "attachment_body_required" }, 400);
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > 25 * 1024 * 1024) {
          await reader.cancel();
          return c.json({ error: "attachment_too_large" }, 413);
        }
        chunks.push(value);
      }
      return c.json(attachments.importClipboardBytes(workspaceId, filename, Buffer.concat(chunks)), 201);
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "attachment_upload_failed" }, 400);
    }
  });
  app.get("/attachments/:id", (c) => {
    try {
      const attachment = attachments.read(c.req.param("id"));
      const inline = attachment.record.mediaType.startsWith("image/");
      return new Response(attachment.bytes, { headers: {
        "Content-Type": attachment.record.mediaType,
        "Content-Length": String(attachment.record.byteSize),
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(attachment.record.filename)}`,
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox; default-src 'none'",
      } });
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "attachment_not_found" }, 404);
    }
  });
  return app;
}
