import { afterEach, expect, test } from "bun:test";
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../db";
import { AttachmentResolver } from "../attachments/resolver";
import { WorkspaceLeaseManager } from "../workspace/leases";
import { WorkspaceManager } from "../workspace/manager";
import { digest } from "./blender";
import { StudioStore } from "./store";
import { describeTool, previewStudioTool, runStudioTool, studioToolSchema, type StudioTool } from "./workspace-tools";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const finish of cleanup.splice(0).reverse()) finish();
});
function project() {
  const root = mkdtempSync(join(tmpdir(), "studio-tools-"));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const db = openDb(join(root, "socrates.db"));
  cleanup.push(() => db.close());
  const workspaces = new WorkspaceManager(db, join(root, "managed"));
  const store = new StudioStore(
    db,
    root,
    workspaces,
    new WorkspaceLeaseManager(db, "test"),
    new AttachmentResolver(db, root),
  );
  const session = store.createLocal("Work");
  const dir = store.project(session.workspaceId).ws.canonicalPath;
  const run = async (input: StudioTool, signal = new AbortController().signal) =>
    JSON.parse(await runStudioTool(store, session.id, input, signal));
  const preview = (input: StudioTool) => previewStudioTool(store, session.id, input);
  return { store, session, root, dir, preview, run };
}

test("project browsing returns relative paths, filtered search results and versioned UTF-8 content", async () => {
  const { dir, run, preview } = project();
  mkdirSync(join(dir, "notes"));
  const path = "notes/design.md";
  const value = "Three levels.\n中文\n";
  writeFileSync(join(dir, path), value);
  writeFileSync(join(dir, "notes/.env"), "ignored");
  writeFileSync(join(dir, "notes/.env.local"), "ignored");
  writeFileSync(join(dir, "notes/private.pem"), "ignored");
  const first = await run({ tool: "list", path: "." });
  expect(first.entries.sort()).toEqual(["notes", path]);
  expect((await run({ tool: "search", query: "DESIGN" })).matches).toEqual([path]);
  expect((await run({ tool: "search", query: "env" })).matches).toEqual([]);
  expect(preview({ tool: "read", path })).toBe("read · notes/design.md");
  expect(await run({ tool: "read", path })).toMatchObject({
    path,
    text: value,
    sha256: digest(value),
    byteSize: Buffer.byteLength(value),
    truncated: false,
  });
  const large = "中文".repeat(7000);
  writeFileSync(join(dir, path), large);
  const limited = await run({ tool: "read", path });
  expect(limited.truncated).toBe(true);
  expect(limited.text).not.toContain("\ufffd");
  expect(Buffer.byteLength(limited.text)).toBeLessThanOrEqual(16384);
  expect(limited.sha256).toBe(digest(large));
});

test("tools reject traversal, aliases, device names, linked files, binary data and credentials", async () => {
  const { dir, root, run, preview } = project();
  const source = join(root, "sibling");
  writeFileSync(source, "private");
  linkSync(source, join(dir, "hard.txt"));
  symlinkSync(source, join(dir, "linked.txt"), "file");
  writeFileSync(join(dir, "binary"), Buffer.from([1, 0, 15]));
  writeFileSync(join(dir, "settings.json"), JSON.stringify({ password: "example" }));
  writeFileSync(join(dir, "note"), "token=example-secret");
  for (const path of [
    "/usr",
    "../sibling",
    "..\\sibling",
    "C:/private",
    "C:private",
    "/etc/passwd",
    "credentials.json",
    "notes:file",
    "NUL.txt",
    "aux",
    ".git/config",
    ".env.",
    ".env.local",
    ".env",
    ".socrates-data",
    ".codex/auth.json",
    "notes/.aws/config",
  ]) {
    expect(() => preview({ tool: "read", path })).toThrow("studio_tool_");
    await expect(run({ tool: "read", path })).rejects.toThrow("studio_tool_");
  }
  for (const path of ["binary", "hard.txt", "linked.txt", "settings.json", "note"])
    await expect(run({ tool: "read", path })).rejects.toThrow("studio_tool_");
  expect((await run({ tool: "search", query: ".txt" })).matches).toEqual([]);
  writeFileSync(join(dir, "log"), "Project " + dir + "\nC:\\Users\\guest\\source\n/Users/guest/source");
  const code = "/* comment */\nconst button = <Button />;";
  writeFileSync(join(dir, "button.tsx"), code);
  expect((await run({ tool: "read", path: "button.tsx" })).text).toBe(code);
  const log = await run({ tool: "read", path: "log" });
  expect(log.redacted).toBe(true);
  expect(log.text).not.toContain(dir);
  expect(log.text).not.toContain("guest");
});

test("strict requests cannot add privileges, bypass command policy or overwrite without a basis", async () => {
  const { run, preview, session, store } = project();
  for (const invalid of [
    { tool: "write", path: "notes", content: "unsafe" },
    { tool: "write", path: "notes", content: "unsafe", expectedSha256: "" },
    { tool: "run", executable: "bun", argv: ["test"], shell: true },
    { tool: "run", executable: "git", argv: ["status"], env: {} },
    { tool: "read", path: "test", workspaceId: "other" },
    { tool: "delete", path: "file" },
  ])
    expect(studioToolSchema.safeParse(invalid).success).toBe(false);
  for (const [executable, ...argv] of [
    ["sh", "-c", "ls"],
    ["node", "-e", "true"],
    ["git", "commit"],
    ["git", "status", "--ignored=matching"],
    ["npm", "run", "deploy"],
    ["bun", "test", "../outside"],
    ["bun", "test", ".env"],
  ]) {
    const request = { tool: "run", executable, argv } as const;
    expect(() => preview(request)).toThrow("studio_tool_denied");
    await expect(run(request)).rejects.toThrow("studio_tool_denied");
  }
  const read = { tool: "list", path: "." } as const;
  const aborted = new AbortController();
  aborted.abort();
  await expect(run(read, aborted.signal)).rejects.toThrow("studio_tool_cancelled");
  store.db.query("UPDATE workspaces SET archived=1 WHERE id=?").run(session.workspaceId);
  await expect(run(read)).rejects.toThrow("studio_project_unavailable");
});

test("queued writes cancel cleanly, previews cannot write and only macOS can publish a verified change", async () => {
  const { dir, run, preview, store, session } = project();
  const path = "scratch.txt";
  const target = join(dir, path);
  const create = { tool: "write", path, content: "first", expectedSha256: null } as const;
  const controller = new AbortController();
  const lock = await store.leases.acquireQueued(session.workspaceId, "held");
  const pending = run(create, controller.signal);
  controller.abort();
  await expect(pending).rejects.toThrow("studio_tool_cancelled");
  expect(store.leases.release(lock.id)).toBe(true);
  expect(existsSync(target)).toBe(false);
  if (process.platform !== "darwin") {
    expect(() => preview(create)).toThrow("studio_tool_platform");
    await expect(run(create)).rejects.toThrow("studio_tool_platform");
    expect(existsSync(target)).toBe(false);
  } else {
    expect(preview(create)).toContain("+first");
    expect(existsSync(target)).toBe(false);
    expect(await run(create)).toMatchObject({ action: "created", newSha256: digest("first") });
    await expect(run(create)).rejects.toThrow("studio_tool_changed");
    const replace = { ...create, expectedSha256: digest("first"), content: "second" };
    expect(preview(replace)).toContain("-first");
    writeFileSync(target, "local edits");
    await expect(run(replace)).rejects.toThrow("studio_tool_changed");
    expect(readFileSync(target, "utf8")).toBe("local edits");
    expect(await run({ ...replace, expectedSha256: digest("local edits") })).toMatchObject({
      action: "overwritten",
      newSha256: digest("second"),
    });
    expect(readFileSync(target, "utf8")).toBe("second");
    const local = "/Users/me/private";
    writeFileSync(target, local);
    expect((await run({ tool: "read", path })).redacted).toBe(true);
    expect(() => preview({ ...replace, expectedSha256: digest(local) })).toThrow("studio_tool_denied");
    expect(readFileSync(target, "utf8")).toBe(local);
  }
  expect(store.db.query("SELECT 1 FROM workspace_leases").get()).toBeNull();
});

test("a structured validation command must run inside the native sandbox or decline", async () => {
  const { run, dir } = project();
  const tool = { tool: "run", executable: "pwd", argv: [], timeoutMs: 15000 } as const satisfies StudioTool;
  expect(describeTool(tool)).toContain("pwd");
  if (process.platform !== "darwin") {
    await expect(run(tool)).rejects.toThrow("studio_tool_platform");
    return;
  }
  const result = await run(tool);
  expect(result.exitCode).toBe(0);
  expect(result.stdout).not.toContain(dir);
  expect(result.stdout.trim()).toBe(".");
}, 20000);

test("do not release or silently wait on an unverified command from a previous host", async () => {
  const { session, store, run } = project();
  const prior = new WorkspaceLeaseManager(store.db, "prior-instance");
  const lock = await prior.acquireQueued(session.workspaceId, "studio:run:" + crypto.randomUUID());
  await expect(run({ tool: "write", path: "new", content: "hi", expectedSha256: null })).rejects.toThrow(
    "studio_tool_unresolved",
  );
  expect(prior.release(lock.id)).toBe(true);
});
