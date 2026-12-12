import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  constants,
  closeSync,
  readFileSync,
  openSync,
  fstatSync,
  lstatSync,
  realpathSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { join, resolve, dirname } from "node:path";
import { program, subprocessEnv } from "./programs";
import type { SceneReport } from "@socrates/core";

export const digest = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");

export function trustedBlend(root: string, relative: string) {
  const parts = relative.split("/");
  if (
    !relative.toLowerCase().endsWith(".blend") ||
    parts.some((s) => !s || s.startsWith(".") || /[\\:\x00-\x1f]/.test(s))
  )
    throw Error("studio_invalid_source");
  let file = root;
  for (const part of parts) {
    file = join(file, part);
    if (lstatSync(file).isSymbolicLink()) throw Error("studio_symlink");
  }
  if (realpathSync(file) !== resolve(file)) throw Error("studio_path_changed");
  return stableRead(file, 512 * 1024 * 1024);
}
export function stableRead(file: string, max: number) {
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const before = fstatSync(fd);
    if (!before.isFile() || before.nlink !== 1 || before.size > max) throw Error("studio_invalid_file");
    const data = readFileSync(fd);
    const after = fstatSync(fd),
      actual = lstatSync(file);
    if (
      before.size !== data.length ||
      before.ctimeMs !== after.ctimeMs ||
      actual.isSymbolicLink() ||
      after.dev !== actual.dev ||
      after.ino !== actual.ino
    )
      throw Error("studio_file_changed");
    return data;
  } finally {
    closeSync(fd);
  }
}
export async function background(dir: string, source: Buffer, job: Record<string, unknown>, signal?: AbortSignal) {
  const blender = program("blender");
  if (!blender) throw Error("studio_blender_missing");
  signal?.throwIfAborted();
  mkdirSync(dirname(dir), { recursive: true, mode: 0o700 });
  mkdirSync(dir, { mode: 0o700 });
  writeFileSync(join(dir, "source.blend"), source, { flag: "wx" });
  writeFileSync(join(dir, "job.json"), JSON.stringify({ width: 960, samples: 12, ...job }), { flag: "wx" });
  await runBlender(dir, "scene.py", signal);
  const report: SceneReport = JSON.parse(stableRead(join(dir, "report.json"), 16_000_000).toString());
  const png = stableRead(join(dir, "preview.png"), 10_000_000);
  if (!png.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) throw Error("studio_render_invalid");
  return { report, png };
}

export async function runBlender(dir: string, script: "scene.py" | "lantern.py", signal?: AbortSignal) {
  const blender = program("blender");
  if (!blender) throw Error("studio_blender_missing");
  signal?.throwIfAborted();
  await new Promise<void>((ok, fail) => {
    const child = spawn(
      blender,
      [
        "-b",
        "--factory-startup",
        "--disable-autoexec",
        "-t",
        "4",
        "--python-exit-code",
        "17",
        "--python",
        join(import.meta.dir, script),
      ],
      {
        cwd: dir,
        env: { ...subprocessEnv(), BLENDER_USER_CONFIG: dir, BLENDER_USER_SCRIPTS: dir },
        windowsHide: true,
        stdio: ["ignore", "ignore", "pipe"],
      },
    );
    let log = "",
      timeout = false;
    child.stderr.on("data", (b) => {
      log = (log + String(b)).slice(-4096);
    });
    const cancel = () => child.kill("SIGKILL");
    signal?.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(() => {
      timeout = true;
      cancel();
    }, 240000);
    child.on("error", () => fail(Error("studio_blender_missing")));
    child.on("close", (code) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      if (code === 0) return ok();
      fail(
        Error(
          signal?.aborted
            ? "studio_cancelled"
            : timeout
              ? "studio_render_timeout"
              : "studio_" +
                (log.match(
                  /pack_external_dependencies_first|camera_missing|unsafe_target|invalid_patch|invalid_proportions/,
                )?.[0] ?? "render_failed"),
        ),
      );
    });
  });
}
