import { spawn } from "node:child_process";
import { basename, dirname, join, resolve } from "node:path";
import { mkdirSync, existsSync, lstatSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { z } from "zod";
import type { EngineReport, LanternAsset } from "@socrates/core";
import { digest, stableRead } from "./blender";
import { validateAsset } from "./assets";
import { program, subprocessEnv } from "./programs";

const text = z.string().min(1).max(300),
  vector = z.tuple([z.number(), z.number(), z.number()]);
const report = z
  .object({
    engine: text,
    asset: z.string().regex(/^\/Game\/SocratesValidation\/[\w.]+$/),
    actor: text,
    dimensions: vector,
    center: vector,
    upVector: vector,
    origin: vector,
    camera: vector,
    materials: z.array(text).max(32),
    textures: z.array(text).max(32),
    collision: z.int(),
    visible: z.boolean(),
    up: text,
    meshCount: z.int(),
    screenshot: z.boolean(),
    digest: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export const packet = z
  .object({
    key: z.uuid(),
    phase: z.enum(["checking", "importing", "capturing", "done", "failed", "partial"]),
    error: z.string().regex(/^[a-z_]{0,70}$/),
    log: z.array(text).max(40),
    report: report.nullable(),
  })
  .strict();
export type Packet = z.infer<typeof packet>;
export type EditorRunner = (stage: string, signal: AbortSignal, update: (phase: Packet) => void) => Promise<void>;

export function installed(file = program("UnrealEditor")) {
  if (!file) return "missing" as const;
  let dir = dirname(file);
  for (let i = 0; i < 7 && dir !== dirname(dir); i++, dir = dirname(dir)) {
    const version = join(dir, "Build", "Build.version");
    if (!existsSync(version)) continue;
    try {
      const val = JSON.parse(
        stableRead(version, 50000)
          .toString()
          .replace(/^\uFEFF/, ""),
      );
      if (val.MajorVersion !== 5 || val.MinorVersion !== 5) return "unsupported" as const;
      if (
        !["Experimental", "Editor", "Runtime"].some((category) =>
          existsSync(join(dir, "Plugins", category, "PythonScriptPlugin", "PythonScriptPlugin.uplugin")),
        )
      )
        return "plugin_missing" as const;
      return "available" as const;
    } catch {
      return "unsupported" as const;
    }
  }
  return "unsupported" as const;
}
export function stageDir(root: string, key: string) {
  z.uuid().parse(key);
  const target = join(root, key);
  if (existsSync(root) && lstatSync(root).isSymbolicLink()) throw Error("studio_stage_unsafe");
  if (existsSync(target) && lstatSync(target).isSymbolicLink()) throw Error("studio_stage_unsafe");
  return target;
}
export function prepare(root: string, key: string, asset: LanternAsset, bytes: Buffer) {
  validateAsset(asset.report);
  const hash = digest(bytes);
  if (hash !== asset.hashes["lantern.fbx"] || !bytes.subarray(0, 18).toString().startsWith("Kaydara FBX Binary"))
    throw Error("studio_asset_changed");
  const dir = stageDir(root, key);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  mkdirSync(dir, { mode: 0o700 });
  const write = (name: string, data: string | Buffer) =>
    writeFileSync(join(dir, name), data, { flag: "wx", mode: 0o600 });
  write(".socrates-stage", key);
  mkdirSync(join(dir, "Content"));
  write(
    "SocratesCheck.uproject",
    JSON.stringify({
      FileVersion: 3,
      EngineAssociation: "5.5",
      Category: "Tests",
      Plugins: [{ Name: "PythonScriptPlugin", Enabled: true }],
    }),
  );
  write(
    "request.json",
    JSON.stringify({ key, assetId: asset.id, base: asset.base, digest: hash, source: asset.report }),
  );
  write("lantern.fbx", bytes);
  write("validate.py", stableRead(join(import.meta.dir, "unreal_editor.py"), 100000));
  return dir;
}
export function stillRunning(dir: string) {
  const file = join(dir, "editor.pid");
  if (!existsSync(file)) return false;
  const pid = Number(stableRead(file, 32).toString());
  if (!Number.isSafeInteger(pid) || pid <= 0) throw Error("studio_stage_unsafe");
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code !== "ESRCH";
  }
}
export function cleanup(root: string, key: string) {
  const dir = stageDir(root, key);
  if (!existsSync(dir)) return;
  if (
    dirname(realpathSync(dir)) !== realpathSync(root) ||
    stableRead(join(dir, ".socrates-stage"), 128).toString() !== key
  )
    throw Error("studio_stage_unsafe");
  if (stillRunning(dir)) throw Error("studio_engine_busy");
  rmSync(dir, { recursive: true, force: false });
}
export function readPacket(dir: string) {
  const data = packet.parse(JSON.parse(stableRead(join(dir, "progress.json"), 32000).toString()));
  if (data.key !== basename(dir)) throw Error("studio_stage_mismatch");
  return data;
}
export function issues(asset: LanternAsset, r: EngineReport) {
  const problems: string[] = [];
  if (r.digest !== asset.hashes["lantern.fbx"]) throw Error("studio_asset_changed");
  if (!r.engine.startsWith("5.5.")) problems.push("version_mismatch");
  if (r.meshCount !== 1 || r.actor !== "SocratesValidation") problems.push("placement");
  const source = asset.report.exchange;
  if (
    r.upVector.some((n, i) => Math.abs(n - (i === 2 ? 1 : 0)) > 0.001) ||
    r.up !== source.up ||
    r.dimensions.some((d, i) => Math.abs(d - source.dimensions[i]! * 100) > 1)
  )
    problems.push("bounds_or_axis");
  if (r.center.some((n, i) => Math.abs(n - 50 * (source.bounds[0]![i]! + source.bounds[1]![i]!)) > 1))
    problems.push("pivot");
  if (r.origin.some((n, i) => Math.abs(n - source.origin[i]! * 100) > 0.01)) problems.push("origin");
  if (
    r.materials.length !== source.materials.length ||
    !source.materials.every((m) => r.materials.some((s) => s.includes(m)))
  )
    problems.push("material_slots");
  if (r.textures.length || source.missingTextures.length) problems.push("unexpected_textures");
  if (r.collision < 1) problems.push("collision");
  if (!r.visible || r.camera.length !== 3) problems.push("visibility");
  if (!r.screenshot) problems.push("screenshot_missing");
  return problems;
}
export const editorRunner: EditorRunner = async (dir, signal, update) => {
  const file = program("UnrealEditor");
  if (!file || installed(file) !== "available") throw Error("studio_engine_missing");
  signal.throwIfAborted();
  const project = resolve(dir, "SocratesCheck.uproject");
  const args = [
    project,
    "-ExecutePythonScript=" + resolve(dir, "validate.py"),
    "-UserDir=" + resolve(dir, "User"),
    "-NoP4",
    "-NoSplash",
    "-NoSound",
    "-Unattended",
    "-Windowed",
    "-ResX=1280",
    "-ResY=720",
    "-NoAutoSave",
    "-abslog=" + resolve(dir, "Editor.log"),
  ];
  await new Promise<void>((ok, fail) => {
    const child = spawn(file, args, {
      cwd: dir,
      env: subprocessEnv(),
      stdio: "ignore",
      shell: false,
      windowsHide: false,
    });
    if (child.pid) writeFileSync(join(dir, "editor.pid"), String(child.pid), { flag: "wx" });
    let last = "";
    const watch = setInterval(() => {
      try {
        const state = readPacket(dir);
        if (state.phase !== last) {
          update(state);
          last = state.phase;
        }
      } catch {
        /* Initial project launch or incomplete output. Validate again after process exit. */
      }
    }, 550);
    const stop = () => child.kill("SIGKILL");
    signal.addEventListener("abort", stop, { once: true });
    child.once("error", () => fail(Error("studio_engine_not_connected")));
    child.once("close", (code) => {
      clearInterval(watch);
      signal.removeEventListener("abort", stop);
      if (signal.aborted) return fail(Error("studio_engine_timeout"));
      if (code !== 0 && !existsSync(join(dir, "progress.json"))) return fail(Error("studio_engine_not_connected"));
      ok();
    });
  });
};
export async function execute(
  dir: string,
  asset: LanternAsset,
  run: EditorRunner = editorRunner,
  onProgress: (p: Packet) => void = () => {},
  timeout = 12 * 60 * 1000,
) {
  const controller = new AbortController();
  const limit = setTimeout(() => controller.abort(), timeout);
  try {
    await run(dir, controller.signal, (p) => {
      const update = packet.parse(p);
      if (update.key !== basename(dir)) throw Error("studio_stage_mismatch");
      onProgress(update);
    });
    if (controller.signal.aborted) throw Error("studio_engine_timeout");
    if (!existsSync(join(dir, "progress.json"))) throw Error("studio_engine_not_connected");
    return reconcile(dir, asset);
  } finally {
    clearTimeout(limit);
  }
}
export function reconcile(dir: string, asset: LanternAsset) {
  const data = readPacket(dir);
  if (!data.report || data.phase === "failed") throw Error("studio_engine_" + (data.error || "not_connected"));
  const problems = issues(asset, data.report);
  if (data.phase !== "done") problems.push(data.error || "incomplete");
  let png: Buffer | undefined;
  if (data.report.screenshot) {
    const path = join(dir, "view.png");
    const bytes = existsSync(path) ? stableRead(path, 10000000) : null;
    if (
      bytes &&
      bytes.length > 32 &&
      bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" &&
      bytes.subarray(-8).toString("hex") === "49454e44ae426082"
    )
      png = bytes;
    else problems.push("screenshot_missing");
  }
  return { report: data.report, log: data.log, issues: problems, png };
}
