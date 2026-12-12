import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join, basename } from "node:path";
import type { EngineReport, LanternAsset, MeshAudit } from "@socrates/core";
import { controlled } from "./fixtures/work";
import { folder } from "./assets";
import { EngineChecks } from "./engine";
import { digest } from "./blender";
import { installed, prepare, execute, cleanup, type EditorRunner } from "./unreal";

// Contract-only data. No editor, model or stored image is used in these tests.
function transportBytes() {
  const int = (n: number) => {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(n);
    return b;
  };
  const chunk = (type: string, body: Buffer) => {
    const data = Buffer.concat([Buffer.from(type), body]);
    return Buffer.concat([int(body.length), data, int(crc32(data))]);
  };
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", Buffer.concat([int(1), int(1), Buffer.from([8, 2, 0, 0, 0])])),
    chunk("IDAT", deflateSync(Buffer.from([0, 1, 2, 3]))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
async function fixture() {
  const f = await controlled(),
    session = f.s.id;
  const bytes = Buffer.from("Kaydara FBX Binary  test transport only");
  const hash = digest(bytes),
    id = crypto.randomUUID();
  const mesh: MeshAudit = {
    name: "SocratesLantern",
    vertices: 12,
    faces: 10,
    dimensions: [0.86, 0.86, 1.5],
    origin: [0, 0, 0],
    bounds: [
      [-0.43, -0.43, 0],
      [0.43, 0.43, 1.5],
    ],
    units: "metres",
    up: "+Z",
    manifold: true,
    normals: true,
    uv: true,
    materials: ["Basalt", "Bronze", "Amber"],
    missingTextures: [],
  };
  const recipe = { height: 1.5, width: 0.5, stone: [0.1, 0.2, 0.3] as [number, number, number], emission: 4 };
  const a: LanternAsset = {
    session,
    id,
    base: f.s.baseline!,
    hashes: { "lantern.fbx": hash },
    views: {},
    created: "test",
    recipe,
    report: {
      recipe,
      blender: "fixture",
      original: mesh,
      reopened: mesh,
      exchange: mesh,
      collision: true,
      linked: true,
      forward: "-Y",
      rebuild: [],
    },
  };
  const dir = folder(f.store, id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "lantern.fbx"), bytes);
  f.store.db
    .query("INSERT INTO studio_assets VALUES(?,?,?,?,?)")
    .run(id, session, "test", "fixture", JSON.stringify(a));
  const result: EngineReport = {
    digest: hash,
    actor: "SocratesValidation",
    asset: "/Game/SocratesValidation/Fixture.Fixture",
    meshCount: 1,
    engine: "5.5.0-test",
    materials: mesh.materials,
    textures: [],
    dimensions: [86, 86, 150],
    origin: [0, 0, 0],
    collision: 1,
    visible: true,
    camera: [1, 2, 3],
    center: [0, 0, 75],
    upVector: [0, 0, 1],
    up: "+Z",
    screenshot: true,
  };
  return { ...f, a, bytes, result, session };
}
test("test project import deduplicates the actor, handles a partial result, checks transport and confines cleanup", async () => {
  const { store, session, a, close, result } = await fixture();
  try {
    let calls = 0,
      dir = "";
    const runner: EditorRunner = async (path, _, update) => {
      calls++;
      dir = path;
      expect(JSON.parse(readFileSync(join(path, "SocratesCheck.uproject"), "utf8")).EngineAssociation).toBe("5.5");
      expect(digest(readFileSync(join(path, "lantern.fbx")))).toBe(result.digest);
      const message = { key: basename(path), error: "", log: ["importing"], phase: "importing" as const, report: null };
      update(message);
      await Bun.sleep(5);
      const report = calls === 1 ? { ...result, screenshot: false, collision: 0 } : result;
      if (report.screenshot) writeFileSync(join(path, "view.png"), transportBytes());
      writeFileSync(join(path, "progress.json"), JSON.stringify({ ...message, phase: "done", report }));
    };
    const checks = new EngineChecks(store, runner, () => "available");
    const start = () => checks.start(session, a.id, crypto.randomUUID());
    const one = start();
    expect(start().id).toBe(one.id);
    const settle = async () => {
      for (let n = 0; n < 100; n++) {
        const job = checks.list(session)[0]!;
        if (!["starting", "importing"].includes(job.state)) return job;
        await Bun.sleep(10);
      }
      throw Error("timeout");
    };
    expect((await settle()).issues).toEqual(["collision", "screenshot_missing"]);
    expect(calls).toBe(1);
    const key = crypto.randomUUID();
    const retry = checks.manage(session, one.id, "retry", key);
    expect(checks.manage(session, one.id, "retry", key).id).toBe(retry.id);
    expect((await settle()).state).toBe("complete");
    expect(start().id).toBe(retry.id);
    expect(calls).toBe(2);
    expect(new EngineChecks(store, runner, () => "available").list(session)[0]!.screenshot).toBeTruthy();
    const outside = join(store.root, "outside.txt");
    writeFileSync(outside, "preserved");
    const marker = join(dir, ".socrates-stage");
    writeFileSync(marker, "wrong");
    expect(() => checks.manage(session, retry.id, "clean", crypto.randomUUID())).toThrow("unsafe");
    writeFileSync(marker, retry.id);
    checks.manage(session, retry.id, "clean", crypto.randomUUID());
    expect(existsSync(dir)).toBe(false);
    expect(readFileSync(outside, "utf8")).toBe("preserved");
    expect(existsSync(join(folder(store, a.id), "lantern.fbx"))).toBe(true);
  } finally {
    await close();
  }
});
test("editor availability, wrong version, missing plugin, offline, timeout and foreign receipts fail closed", async () => {
  const { store, session, a, bytes, close } = await fixture();
  try {
    const root = mkdtempSync(join(store.root, "engine-"));
    expect(installed(null)).toBe("missing");
    const exe = join(root, "Engine", "Binaries", "Win64", "UnrealEditor.exe");
    const build = join(root, "Engine", "Build");
    mkdirSync(build, { recursive: true });
    const version = join(build, "Build.version");
    writeFileSync(version, JSON.stringify({ MajorVersion: 5, MinorVersion: 6 }));
    expect(installed(exe)).toBe("unsupported");
    writeFileSync(version, JSON.stringify({ MajorVersion: 5, MinorVersion: 5 }));
    expect(installed(exe)).toBe("plugin_missing");
    const checks = new EngineChecks(
      store,
      async () => {
        throw Error("unexpected");
      },
      () => "missing",
    );
    checks.start(session, a.id, crypto.randomUUID());
    await Bun.sleep(1);
    expect(checks.list(session)[0]!.state).toBe("missing");
    const key = crypto.randomUUID(),
      path = prepare(root, key, a, bytes);
    await expect(execute(path, a, async () => {})).rejects.toThrow("not_connected");
    await expect(
      execute(
        path,
        a,
        async (_, signal) => new Promise((ok) => signal.addEventListener("abort", () => ok())),
        undefined,
        15,
      ),
    ).rejects.toThrow("timeout");
    await expect(
      execute(path, a, async () => {
        writeFileSync(
          join(path, "progress.json"),
          JSON.stringify({ key: crypto.randomUUID(), phase: "partial", error: "", log: [], report: null }),
        );
      }),
    ).rejects.toThrow("stage_mismatch");
    expect(() => cleanup(root, "../")).toThrow();
    cleanup(root, key);
  } finally {
    await close();
  }
});
test("Windows tool overrides accept explicit .exe paths including spaces and reject shell wrappers", async () => {
  const { program } = await import("./programs");
  const root = mkdtempSync(join(tmpdir(), "studio tools "));
  try {
    for (const name of ["UnrealEditor", "blender", "codex", "agy"] as const) {
      const key = "SOCRATES_" + name.toUpperCase() + "_BIN";
      const path = join(root, name + ".exe");
      writeFileSync(path, "test");
      expect(program(name, "win32", { [key]: path, PATH: "", ProgramFiles: root })).toBe(path);
      writeFileSync(path + ".cmd", "test");
      expect(program(name, "win32", { [key]: path + ".cmd", PATH: "", ProgramFiles: root })).not.toBe(path + ".cmd");
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
