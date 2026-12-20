import { constants, copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { dialogs, files } from "./examples/atelier.json";
import type { StudioStore } from "./store";

/** Install only for a new profile. Never import a database, account, grant or runtime thread. */
export function installAtelier(store: StudioStore) {
  const project = join(store.root, "Atelier");
  return store.db.transaction(() => {
    if (store.db.query("SELECT 1 FROM workspaces LIMIT 1").get()) return;
    // An existing folder (including a symlink) belongs to the user. Do not merge into it.
    mkdirSync(project, { mode: 0o700 });
    for (const folder of ["design", "scripts", "models"]) mkdirSync(join(project, folder), { mode: 0o700 });
    for (const file of files) {
      copyFileSync(join(import.meta.dir, "examples", "Atelier", file), join(project, file), constants.COPYFILE_EXCL);
    }
    const workspace = store.workspaces.select(project);
    const insert = store.db.query("INSERT INTO studio_inherited_dialogue(session_id,transcript) VALUES(?,?)");
    for (const { title, user, assistant } of dialogs.toReversed()) {
      const session = store.create(workspace.id, title, null);
      insert.run(session.id, JSON.stringify([{ user, assistant, context: false }]));
    }
    return workspace;
  }).immediate();
}
