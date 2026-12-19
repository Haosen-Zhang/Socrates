import { afterEach, describe, expect, it } from "bun:test";
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { Hono } from "hono";
import { previewByteLimits } from "@socrates/core";
import { AttachmentResolver } from "../attachments/resolver";
import { openDb } from "../db";
import { WorkspaceManager } from "../workspace/manager";
import { contentRoutes } from "../routes/content";

const cleanup: Array<() => void> = [];
afterEach(() => cleanup.splice(0).forEach((f) => f()));

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "socrates-browser-"));
  const root = join(dir, "Project 例");
  mkdirSync(root);
  const db = openDb(":memory:");
  cleanup.push(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const manager = new WorkspaceManager(db);
  const ws = manager.select(root);
  const app = new Hono().route("/content", contentRoutes(db, manager, new AttachmentResolver(db, dir)));
  const request = (path: string, op = "file") =>
    app.request("/content/workspaces/" + ws.id + "/" + op + "?path=" + encodeURIComponent(path));
  return { dir, root, db, ws, request };
}

describe("Work file browser", () => {
  it("refuses oversized assets before reading or hashing the payload, and bounds split UTF-8 previews", async () => {
    const { root, request } = fixture();
    const name = "world.GLB";
    writeFileSync(join(root, name), "");
    // NTFS need not create a sparse file when extending a handle.
    truncateSync(join(root, name), process.platform === "win32" ? previewByteLimits.model + 1 : 100 * 1024 ** 3);
    const res = await request(name);
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "workspace_preview_too_large" });
    renameSync(join(root, name), join(root, "large.usdz"));
    expect((await request("large.usdz")).status).toBe(413);
    writeFileSync(join(root, "scene.uasset"), "not text");
    expect(await (await request("scene.uasset")).json()).toEqual({ error: "workspace_model_invalid" });
    const prefix = "a".repeat(previewByteLimits.text - 1);
    writeFileSync(join(root, "大.txt"), prefix + "好");
    const text = await (await request("大.txt")).json();
    expect(text.truncated).toBe(true);
    expect(text.text).toEqual(prefix);
  });

  it("refreshes bytes without caching or serving executable content and rejects bogus image headers", async () => {
    const { root, request, ws } = fixture();
    const name = "a #.obj";
    writeFileSync(join(root, name), "v 0 0 0");
    const res = await request(name);
    expect(res.headers.get("Content-Type")).toBe("application/octet-stream");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(await res.text()).toBe("v 0 0 0");
    writeFileSync(join(root, name), "v 1 0 0");
    expect(await (await request(name)).text()).toBe("v 1 0 0");
    expect(await (await request(name, "location")).json()).toEqual({ path: resolve(ws.canonicalPath, name) });
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    );
    writeFileSync(join(root, "a.png"), png);
    expect((await request("a.png")).status).toBe(200);
    png.writeUInt32BE(90000, 16);
    writeFileSync(join(root, "a.png"), png);
    expect((await request("a.png")).status).toBe(400);
    writeFileSync(join(root, "a.png"), "<svg onload='alert(1)'/>");
    expect((await request("a.png")).status).toBe(400);
  });

  it("never exposes secret names, links, alternate streams, invalid roots or escaped files through tree, preview or reveal", async () => {
    const { root, request, dir, db } = fixture();
    writeFileSync(join(root, ".env.local"), "hidden");
    writeFileSync(join(dir, "outside"), "hidden");
    linkSync(join(dir, "outside"), join(root, "hard.obj"));
    mkdirSync(join(root, "src"));
    symlinkSync(dir, join(root, "alias"), process.platform === "win32" ? "junction" : "dir");
    const tree = await (await request("", "tree")).json();
    expect(tree.entries.map((e: { name: string }) => e.name)).toEqual(["src"]);
    for (const path of [
      "../outside",
      ".env.local",
      ".git",
      "alias/outside",
      "hard.obj",
      "src/../../outside",
      "src/a:b",
      "CON.txt",
      "FILE~1",
      "a\\b",
      "./src",
    ]) {
      for (const op of ["location", "file", "tree"]) expect((await request(path, op)).status).toBe(400);
    }
    renameSync(root, join(dir, "renamed"));
    symlinkSync(join(dir, "renamed"), root, process.platform === "win32" ? "junction" : "dir");
    expect((await request("", "tree")).status).toBe(400);
    db.run("UPDATE workspaces SET archived=1");
    expect((await request("", "tree")).status).toBe(404);
  });
});
