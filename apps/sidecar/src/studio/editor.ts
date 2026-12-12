import { join } from "node:path";
import { tmpdir } from "node:os";
import { lstatSync, readdirSync, existsSync } from "node:fs";
import { z } from "zod";
import type { EditorStatus } from "@socrates/core";
import { digest, stableRead } from "./blender";

const meta = z
  .object({
    version: z.string().max(100),
    scene: z.string().max(250),
    dirty: z.boolean(),
    selected: z.array(z.string().max(250)).max(500),
    instance: z.int().positive(),
    updated: z.number(),
  })
  .strict();
// Informational only. Heartbeats can veto a write but can never authorize one.
export function editor(file: string): EditorStatus {
  const folder = join(tmpdir(), "socrates-status-" + digest(file.replaceAll("\\", "/")));
  if (!existsSync(folder)) return { mode: "background" };
  try {
    if (lstatSync(folder).isSymbolicLink()) throw Error();
    let stale = false;
    const active = readdirSync(folder)
      .filter((f) => /^\d+\.json$/.test(f))
      .map((f) => meta.parse(JSON.parse(stableRead(join(folder, f), 512000).toString())))
      .filter((row) => {
        if (Math.abs(Date.now() / 1000 - row.updated) < 8) return true;
        stale = true;
        return false;
      });
    const head = active.find((e) => e.dirty) ?? active[0];
    return head
      ? { ...head, mode: "editor", dirty: head.dirty || active.length > 1 }
      : { mode: stale ? "stale" : "background" };
  } catch {
    return { mode: "stale" };
  }
}
