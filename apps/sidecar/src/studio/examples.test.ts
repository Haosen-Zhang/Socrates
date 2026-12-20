import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AttachmentResolver } from "../attachments/resolver";
import { openDb } from "../db";
import { WorkspaceLeaseManager } from "../workspace/leases";
import { WorkspaceManager } from "../workspace/manager";
import { recentDialogue } from "./conversation";
import { installAtelier } from "./examples";
import { inheritedDialogue } from "./library";
import { StudioStore } from "./store";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const clear of cleanups.splice(0)) clear();
});

function profile() {
  const root = mkdtempSync(join(tmpdir(), "socrates-example-"));
  const db = openDb(":memory:");
  cleanups.push(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  return new StudioStore(db, root, new WorkspaceManager(db), new WorkspaceLeaseManager(db, "test"), new AttachmentResolver(db, root));
}

test("a new Atelier contains real assets and editable conversations without execution state", () => {
  const store = profile();
  const project = installAtelier(store)!;
  expect(project.label).toBe("Atelier");
  const sessions = store.list(project.id);
  expect(sessions.map(s => s.title)).toEqual(["示例 · 角色模型检查", "示例 · 灯光设计", "示例 · 导出笔记"]);
  for (const s of sessions) {
    expect(store.session(s.id).roomId).toBeNull();
    const transcript = inheritedDialogue(store, s.id);
    expect(transcript[0]?.assistant.length).toBeGreaterThan(80);
    expect(recentDialogue([], transcript)).toEqual([]);
  }
  for (const table of ["providers", "studio_tasks", "sessions"]) {
    expect(store.db.query(`SELECT 1 FROM ${table}`).get()).toBeNull();
  }
  const model = (ext: string) => readFileSync(join(project.canonicalPath, "models", "Suzanne." + ext));
  expect(model("glb").subarray(0, 4).toString()).toBe("glTF");
  expect(model("fbx").subarray(0, 18).toString()).toBe("Kaydara FBX Binary");
  expect(model("blend").subarray(0, 7).toString()).toBe("BLENDER");
  const readme = join(project.canonicalPath, "README.md");
  writeFileSync(readme, "personal notes");
  expect(installAtelier(store)).toBeUndefined();
  expect(readFileSync(readme, "utf8")).toBe("personal notes");
  expect(store.list(project.id)).toHaveLength(3);
});

test("an existing folder cannot be enrolled as a sample project", () => {
  const store = profile();
  mkdirSync(join(store.root, "Atelier"));
  expect(() => installAtelier(store)).toThrow(/EEXIST/);
  expect(store.workspaces.listRecent()).toEqual([]);
});
