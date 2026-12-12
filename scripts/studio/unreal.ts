// bun scripts/studio/unreal.ts <asset folder printed by scripts/studio/model.ts>
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { LanternAsset } from "@socrates/core";
import { stableRead, digest } from "../../apps/sidecar/src/studio/blender";
import { installed, prepare, execute } from "../../apps/sidecar/src/studio/unreal";
const dir = process.argv[2];
if (!dir) throw Error("Pass a trusted asset folder containing the FBX, report and receipt");
const input = resolve(dir);
const hashes = JSON.parse(stableRead(join(input, "receipt.json"), 8192).toString());
const read = (file: string) => {
  const data = stableRead(join(input, file), 128 * 1024 * 1024);
  if (digest(data) !== hashes[file]) throw Error("studio_asset_changed");
  return data;
};
const report = JSON.parse(read("report.json").toString());
const asset: LanternAsset = {
  report,
  hashes,
  views: {},
  id: hashes["lantern.fbx"],
  recipe: report.recipe,
  created: new Date().toISOString(),
  session: "local",
  base: hashes["lantern.blend"],
};
const source = read("lantern.fbx");
const status = installed();
if (status !== "available") throw Error("studio_engine_" + status);
const parent = mkdtempSync(join(tmpdir(), "socrates-ue-"));
const project = prepare(parent, crypto.randomUUID(), asset, source);
console.log("Temporary project", project);
const { issues, log, report: result } = await execute(project, asset, undefined, (p) => console.log(p.phase));
console.log({ issues, log, result });
if (issues.length) process.exitCode = 1;
