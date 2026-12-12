// Re-render arbitrary trusted files in independent directories and check the nearest pair.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { background, stableRead, digest } from "../../apps/sidecar/src/studio/blender";
import { targets, verifyScene } from "../../apps/sidecar/src/studio/candidate";

const [, , before, after, direction = "up"] = process.argv;
if (!before || !after || !["up", "down"].includes(direction))
  throw Error("Usage: bun scripts/studio/verify.ts before.blend after.blend [up|down]");
const out = mkdtempSync(join(tmpdir(), "socrates-check-"));
async function render(file: string, name: string) {
  const bytes = stableRead(resolve(file), 512 * 1024 * 1024);
  console.log(name, digest(bytes));
  return background(join(out, name), bytes, {});
}
const a = await render(before, "baseline"),
  b = await render(after, "candidate");
const edits = targets(a.report)
  .slice(0, 2)
  .map((p) => {
    const energy = b.report.objects.find((o) => o.name === p.light)?.energy;
    if (!energy || !p.energy) throw Error("missing_light");
    const factor = energy / p.energy;
    if (direction === "up" ? factor <= 1 : factor >= 1) throw Error("wrong_direction");
    return { light: p.light, factor };
  });
if (edits.length !== 2) throw Error("missing_pair");
console.log({ out, edits, checks: verifyScene(a.report, b.report, edits, digest(a.png), digest(b.png)) });
