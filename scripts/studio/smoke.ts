// Uses an empty data directory. Does not start a turn or query a logged-in account.
import { mkdtempSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { program, subprocessEnv } from "../../apps/sidecar/src/studio/programs";
import { digest } from "../../apps/sidecar/src/studio/blender";
export const home = mkdtempSync(join(tmpdir(), "socrates-smoke-"));
const path = join(home, "project");
mkdirSync(path);
const source = join(path, "Courtyard.blend");
const env = {
  ...subprocessEnv(),
  HOME: home,
  USERPROFILE: home,
  SOCRATES_DATA_DIR: join(home, "data"),
  CODEX_HOME: home,
};
const blender = program("blender");
if (!blender) throw Error("studio_blender_missing");
const create = Bun.spawn(
  [
    blender,
    "-b",
    "--factory-startup",
    "--python-exit-code",
    "1",
    "--python",
    join(import.meta.dir, "fixture.py"),
    "--",
    source,
  ],
  { env },
);
assert.equal(await create.exited, 0);
const hash = digest(readFileSync(source));
const p = Bun.spawn([process.execPath, "run", "apps/sidecar/src/index.ts"], { env, stdout: "pipe" });
try {
  const { port, token } = JSON.parse(
    new TextDecoder().decode((await p.stdout.getReader().read()).value).split("\n")[0]!,
  );
  async function call(url: string, body?: object) {
    const r = await fetch("http://127.0.0.1:" + port + url, {
      method: body ? "POST" : "GET",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw Error(await r.text());
    return r.json() as Promise<any>;
  }
  const w = await call("/workspaces", { path });
  const s = await call("/studio/sessions", { workspace: w.id, room: null, title: "Offline" });
  const endpoint = "/studio/" + s.id;
  const body = { path: "Courtyard.blend", request: crypto.randomUUID(), confirm: true };
  const a = await call(endpoint + "/import", body);
  assert.equal((await call(endpoint + "/import", body)).id, a.id);
  assert.equal(hash, digest(readFileSync(source)));
  assert.equal(a.hash, hash);
  assert.ok(a.report.objects.length && a.report.camera);
  console.log({ directory: home, session: s.id, workspace: w.id, version: a.id, hash, png: a.pixelHash });
} finally {
  p.kill();
  await p.exited;
}
