import { editor } from "./editor";
import { join } from "node:path";
import { existsSync } from "node:fs";
import type { LightingEdit, SceneReport, SceneVersion } from "@socrates/core";
import { z } from "zod";
import { digest, stableRead, trustedBlend, background } from "./blender";
import { now, type StudioStore } from "./store";

export const patch = z
  .array(
    z
      .object({
        light: z.string().min(1).max(250),
        factor: z
          .number()
          .min(0.1)
          .max(4)
          .refine((n) => Math.abs(n - 1) > 0.001),
      })
      .strict(),
  )
  .min(1)
  .max(32)
  .refine((a) => new Set(a.map((e) => e.light)).size === a.length);

export function targets(r: SceneReport) {
  const origin = r.matrix.map((row) => row[3] ?? 0);
  return r.objects
    .filter((o) => o.energy && o.writable)
    .flatMap((o) => {
      const shades = r.objects.filter((b) => b.pairedLight === o.name);
      if (shades.length !== 1 || !shades[0]!.writable || !shades[0]!.emission) return [];
      const shade = shades[0]!;
      return [
        {
          light: o.name,
          shade: shade.name,
          energy: o.energy,
          emission: shade.emission,
          location: o.location,
          distance: Math.hypot(...o.location.map((n, i) => n - origin[i]!)),
        },
      ];
    })
    .sort((a, b) => a.distance - b.distance);
}
export function verifyScene(
  before: SceneReport,
  after: SceneReport,
  edits: LightingEdit[],
  oldPixels: string,
  pixels: string,
) {
  if (oldPixels === pixels) throw Error("studio_unchanged_render");
  const expected = structuredClone(before);
  const allowed = targets(before);
  for (const { light, factor } of patch.parse(edits)) {
    const t = allowed.find((o) => o.light === light);
    if (!t) throw Error("studio_unsafe_target");
    for (const [name, key] of [
      [t.light, "energy"],
      [t.shade, "emission"],
    ] as const) {
      const o = expected.objects.find((o) => o.name === name)!;
      const actual = after.objects.find((o) => o.name === name)?.[key];
      const goal = o[key]! * factor;
      if (!actual || Math.abs(actual - goal) > Math.max(0.000001, goal * 0.000005))
        throw Error("studio_lighting_mismatch");
      o[key] = actual;
    }
  }
  if (JSON.stringify(expected) !== JSON.stringify(after)) throw Error("studio_locks_changed");
  return ["reopened", "light_and_emission", "geometry", "other_objects", "camera", "new_render"];
}
export function assertCurrent(store: StudioStore, session: string, base: string, v: SceneVersion) {
  const s = store.session(session);
  if (s.baseline !== base) throw Error("studio_stale_baseline");
  const root = store.project(s.workspaceId).ws.canonicalPath;
  if (digest(trustedBlend(root, v.source)) !== v.sourceHash) throw Error("studio_source_changed");
  if (editor(join(root, v.source)).dirty) throw Error("studio_unsaved_changes");
  return store.read(v);
}

export async function candidate(
  store: StudioStore,
  session: string,
  base: string,
  parent: string,
  request: string,
  edits: LightingEdit[],
  signal?: AbortSignal,
) {
  const s = store.session(session);
  const lease = await store.leases.acquireQueued(s.workspaceId, request, { signal });
  try {
    const v = store.version(session, parent);
    const bytes = assertCurrent(store, session, base, v);
    const job = { camera: v.report.camera, edits: patch.parse(edits) };
    const fingerprint = digest(JSON.stringify([base, parent, job]));
    const old = store.db
      .query<
        { copy_id: string; fingerprint: string },
        [string, string]
      >("SELECT * FROM studio_operations WHERE session_id=? AND request_id=?")
      .get(session, request);
    if (old && old.fingerprint !== fingerprint) throw Error("studio_request_conflict");
    const id = old?.copy_id ?? crypto.randomUUID(),
      folder = store.folder(id);
    if (!old) {
      store.db.query("INSERT INTO studio_operations VALUES(?,?,?,?)").run(session, request, id, fingerprint);
      await background(folder, bytes, job, signal);
    } else if (!existsSync(join(folder, "receipt.json"))) throw Error("studio_write_unknown");
    signal?.throwIfAborted();
    const receipt = JSON.parse(stableRead(join(folder, "receipt.json"), 8192).toString());
    function file(name: string, max = 16_000_000) {
      const data = stableRead(join(folder, name), max);
      if (digest(data) !== receipt[name]) throw Error("studio_receipt_invalid");
      return data;
    }
    if (
      receipt["source.blend"] !== v.hash ||
      file("job.json").toString() !== JSON.stringify({ width: 960, samples: 12, ...job })
    )
      throw Error("studio_receipt_invalid");
    const hash = digest(file("candidate.blend", 512 * 1024 * 1024));
    if (hash === v.hash) throw Error("studio_unchanged_copy");
    const report: SceneReport = JSON.parse(file("report.json").toString());
    const png = file("preview.png", 10_000_000);
    const checks = verifyScene(v.report, report, edits, v.pixelHash, digest(png));
    assertCurrent(store, session, base, v);
    if (store.db.query("SELECT 1 FROM studio_versions WHERE id=?").get(id)) return store.version(session, id);
    const image = store.attachments.importClipboardBytes(s.workspaceId, "preview.png", png);
    const result: SceneVersion = {
      id,
      parent,
      source: v.source,
      sourceHash: v.sourceHash,
      hash,
      image: image.id,
      pixelHash: image.sha256,
      report,
      created: now(),
      changes: edits,
      checks,
      recovery: parent,
    };
    store.db.query("INSERT INTO studio_versions VALUES(?,?,?,?)").run(id, session, request, JSON.stringify(result));
    return result;
  } finally {
    store.leases.release(lease.id);
  }
}
