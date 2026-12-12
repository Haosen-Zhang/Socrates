import { z } from "zod";
import { join } from "node:path";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import type { LanternAsset, StudioTask } from "@socrates/core";
import type { StudioDriver } from "./driver";
import { now, type StudioStore } from "./store";
import { digest, runBlender, stableRead } from "./blender";
import { assertCurrent } from "./candidate";

const color = z.number().min(0).max(1);
export const recipe = z
  .object({
    height: z.number().min(0.6).max(4),
    width: z.number().min(0.18).max(1.4),
    emission: z.number().min(0).max(30),
    stone: z.tuple([color, color, color]),
  })
  .strict()
  .refine((r) => r.width / r.height >= 0.14 && r.width / r.height <= 0.65);
export const buildSchema = z
  .object({ request: z.uuid(), base: z.uuid(), confirm: z.literal(true), parent: z.uuid().optional(), recipe })
  .strict();
export const suggestSchema = z
  .object({
    request: z.uuid(),
    base: z.uuid(),
    confirm: z.literal(true),
    goal: z.string().trim().min(1).max(2000),
    role: z.enum(["modeler", "executor"]),
    recipe,
  })
  .strict();
export type Build = z.infer<typeof buildSchema>;
const files = [
  "recipe.json",
  "lantern.blend",
  "lantern.fbx",
  "report.json",
  "roundtrip.blend",
  "blockout.blend",
  "preview.png",
  "front.png",
  "side.png",
];
export const folder = (store: StudioStore, id: string) => join(store.root, "studio", "assets", id);

export function validateAsset(r: LanternAsset["report"]) {
  if (!r.linked || !r.collision || r.forward !== "-Y") throw Error("studio_asset_incomplete");
  for (const m of [r.original, r.reopened, r.exchange]) {
    const expected = [r.recipe.width * 1.72, r.recipe.width * 1.72, r.recipe.height];
    if (
      m.name !== "SocratesLantern" ||
      m.units !== "metres" ||
      m.up !== "+Z" ||
      m.dimensions.length !== 3 ||
      m.origin.length !== 3 ||
      m.dimensions.some((d, i) => !Number.isFinite(d) || Math.abs(d - expected[i]!) > 0.001) ||
      m.origin.some((n) => Math.abs(n) > 0.0001) ||
      Math.abs(m.bounds[0]![2]!) > 0.0001
    )
      throw Error("studio_wrong_scale");
    if (
      !m.manifold ||
      !m.normals ||
      !m.uv ||
      m.vertices < 4 ||
      m.vertices !== r.original.vertices ||
      m.faces !== r.original.faces ||
      m.missingTextures.length ||
      m.materials.join("/") !== "Basalt/Bronze/Amber"
    )
      throw Error("studio_mesh_invalid");
  }
}
export function assetFile(store: StudioStore, asset: LanternAsset, name: string) {
  if (!files.includes(name)) throw Error("studio_file_denied");
  const data = stableRead(join(folder(store, asset.id), name), 128 * 1024 * 1024);
  if (digest(data) !== asset.hashes[name]) throw Error("studio_asset_changed");
  return data;
}

export class Assets {
  constructor(readonly store: StudioStore) {}
  list(session: string) {
    this.store.session(session);
    return this.store.db
      .query<{ body: string }, [string]>(
        "SELECT body FROM studio_assets WHERE session_id=? AND body IS NOT NULL ORDER BY rowid DESC",
      )
      .all(session)
      .map((r) => JSON.parse(r.body) as LanternAsset);
  }
  get(session: string, id: string) {
    const a = this.list(session).find((item) => item.id === id);
    if (!a) throw Error("studio_asset_missing");
    return a;
  }
  async suggest(driver: StudioDriver, session: string, input: z.infer<typeof suggestSchema>) {
    const { goal, base, role, request } = input;
    const s = this.store.session(session),
      db = this.store.db;
    const v = this.store.version(session, base);
    assertCurrent(this.store, session, base, v);
    const fingerprint = digest(JSON.stringify(input));
    const old = db
      .query<
        { body: string | null; fingerprint: string },
        [string, string]
      >("SELECT body,fingerprint FROM studio_suggestions WHERE session_id=? AND request_id=?")
      .get(session, request);
    if (old) {
      if (old.fingerprint !== fingerprint) throw Error("studio_request_conflict");
      if (!old.body) throw Error("studio_previous_call_unknown");
      return JSON.parse(old.body);
    }
    const roles = await driver.freeze(s, [role]);
    const task: StudioTask = {
      id: crypto.randomUUID(),
      roles,
      goal,
      session,
      base,
      mode: role === "executor" ? "orchestrator" : "swarm",
      phase: "model",
      status: "running",
      epoch: 1,
      revisions: 0,
      limit: 0,
    };
    db.query("INSERT INTO studio_suggestions VALUES(?,?,?,NULL)").run(session, request, fingerprint);
    const response = await driver.call({
      role,
      task,
      assignment: {
        stage: "lantern",
        goal,
        tool: "propose_lantern",
        camera: v.report.camera,
        current: input.recipe,
        schema: {
          height: "0.6–4 m",
          width: "0.18–1.4 m; width/height between 0.14 and 0.65",
          emission: "0–30",
          stone: "[r,g,b] linear 0–1",
        },
      },
      images: roles[role]!.vision ? [v.image] : [],
      signal: AbortSignal.timeout(200000),
    });
    const result = { recipe: recipe.parse(response.output), usage: response.usage, binding: roles[role] };
    db.query("UPDATE studio_suggestions SET body=? WHERE session_id=? AND request_id=?").run(
      JSON.stringify(result),
      session,
      request,
    );
    return result;
  }
  async build(session: string, body: Build) {
    const { request, base, parent, recipe: params } = buildSchema.parse(body);
    const { store } = this,
      s = store.session(session),
      db = store.db;
    const lease = await store.leases.acquireQueued(s.workspaceId, "asset:" + request);
    try {
      const v = store.version(session, base);
      assertCurrent(store, session, base, v);
      if (parent) assetFile(store, this.get(session, parent), "lantern.blend");
      const fingerprint = digest(JSON.stringify([base, parent, params]));
      const old = db
        .query<
          { id: string; body: string | null; fingerprint: string },
          [string, string]
        >("SELECT * FROM studio_assets WHERE session_id=? AND request_id=?")
        .get(session, request);
      if (old && old.fingerprint !== fingerprint) throw Error("studio_request_conflict");
      if (old?.body) {
        const saved: LanternAsset = JSON.parse(old.body);
        for (const f of files) assetFile(store, saved, f);
        return saved;
      }
      const id = old?.id ?? crypto.randomUUID(),
        dir = folder(store, id);
      if (!old) {
        db.query("INSERT INTO studio_assets VALUES(?,?,?,?,NULL)").run(id, session, request, fingerprint);
        mkdirSync(dir, { recursive: true, mode: 0o700 });
        writeFileSync(join(dir, "recipe.json"), JSON.stringify(params), { flag: "wx" });
        await runBlender(dir, "lantern.py");
      }
      if (!existsSync(join(dir, "receipt.json"))) throw Error("studio_write_unknown");
      const hashes = JSON.parse(stableRead(join(dir, "receipt.json"), 8192).toString());
      const report: LanternAsset["report"] = JSON.parse(stableRead(join(dir, "report.json"), 2_000_000).toString());
      const asset: LanternAsset = {
        id,
        session,
        parent,
        base,
        recipe: params,
        hashes,
        created: now(),
        report,
        views: {},
      };
      for (const f of files) assetFile(store, asset, f);
      if (
        hashes["recipe.json"] !== digest(JSON.stringify(params)) ||
        JSON.stringify(params) !== JSON.stringify(report.recipe)
      )
        throw Error("studio_receipt_invalid");
      validateAsset(report);
      assertCurrent(store, session, base, v);
      for (const view of ["preview", "front", "side"]) {
        const name = view + ".png";
        asset.views[view] = store.attachments.importClipboardBytes(
          s.workspaceId,
          name,
          assetFile(store, asset, name),
        ).id;
      }
      db.query("UPDATE studio_assets SET body=? WHERE id=?").run(JSON.stringify(asset), id);
      return asset;
    } finally {
      store.leases.release(lease.id);
    }
  }
}
