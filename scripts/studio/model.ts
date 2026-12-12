import { home } from "./smoke";
import assert from "node:assert/strict";
import { join } from "node:path";
import { writeFileSync, appendFileSync, readFileSync } from "node:fs";
import { openDb } from "../../apps/sidecar/src/db";
import { WorkspaceManager } from "../../apps/sidecar/src/workspace/manager";
import { WorkspaceLeaseManager } from "../../apps/sidecar/src/workspace/leases";
import { AttachmentResolver } from "../../apps/sidecar/src/attachments/resolver";
import { StudioStore } from "../../apps/sidecar/src/studio/store";
import { Assets, folder, buildSchema, assetFile } from "../../apps/sidecar/src/studio/assets";
const data = join(home, "data"),
  db = openDb(join(data, "socrates.db")),
  manager = new WorkspaceManager(db);
const store = new StudioStore(
  db,
  data,
  manager,
  new WorkspaceLeaseManager(db, "asset-test"),
  new AttachmentResolver(db, data),
);
const session = store.list(manager.select(join(home, "project")).id)[0]!.id;
const api = new Assets(store);
const base = store.session(session).baseline!;
const first = buildSchema.parse({
  request: crypto.randomUUID(),
  confirm: true,
  base,
  recipe: { height: 1.45, width: 0.47, emission: 3, stone: [0.12, 0.15, 0.2] },
});
const [a, retry] = await Promise.all([api.build(session, first), api.build(session, first)]);
assert.equal(a.id, retry.id);
const adjusted = {
  ...first,
  request: crypto.randomUUID(),
  parent: a.id,
  recipe: { ...first.recipe, height: 1.92, width: 0.62, emission: 5.3 },
};
const b = await api.build(session, adjusted);
assert.equal(api.list(session).length, 2);
assert.deepEqual(a.report.exchange.origin, b.report.exchange.origin);
assert.notEqual(a.hashes["lantern.fbx"], b.hashes["lantern.fbx"]);
assert.notEqual(a.hashes["preview.png"], b.hashes["preview.png"]);
assert.ok(b.report.exchange.dimensions[2]! > a.report.exchange.dimensions[2]!);
assert.ok(assetFile(store, b, "lantern.fbx").toString("ascii", 0, 18).startsWith("Kaydara FBX Binary"));
db.query("UPDATE studio_assets SET body=NULL WHERE id=?").run(b.id);
assert.equal((await api.build(session, adjusted)).id, b.id);
const path = join(home, "project", "Courtyard.blend"),
  bytes = readFileSync(path);
try {
  appendFileSync(path, "user change");
  await assert.rejects(() => api.build(session, { ...first, request: crypto.randomUUID() }), /source_changed/);
} finally {
  writeFileSync(path, bytes);
}
console.log({
  session,
  base,
  first: folder(store, a.id),
  changed: folder(store, b.id),
  fbx: b.hashes["lantern.fbx"],
  audit: b.report.exchange,
  collision: b.report.collision,
});
db.close();
