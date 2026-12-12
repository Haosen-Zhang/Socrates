import { migrationChecksum, type Migration } from "../migrations";

const sql = `
CREATE TABLE studio_sessions (
 id TEXT PRIMARY KEY,workspace_id TEXT NOT NULL,root_identity TEXT NOT NULL,room_id TEXT,
 title TEXT NOT NULL, baseline TEXT, created TEXT NOT NULL
);
CREATE INDEX studio_scope ON studio_sessions(workspace_id,created);
CREATE TABLE studio_settings(scope TEXT PRIMARY KEY,bindings TEXT NOT NULL);
CREATE TABLE studio_threads(scope TEXT PRIMARY KEY,thread TEXT NOT NULL);
CREATE TABLE studio_versions (
 id TEXT PRIMARY KEY,session_id TEXT NOT NULL REFERENCES studio_sessions(id),
 request_id TEXT NOT NULL,body TEXT NOT NULL,UNIQUE(session_id,request_id)
);
CREATE TABLE studio_promotions (
 session_id TEXT NOT NULL,previous TEXT,chosen TEXT NOT NULL,created TEXT NOT NULL
);
`;
export const studioMigration: Migration = {
  version: 41,
  name: "game_studio",
  checksum: migrationChecksum(sql),
  up(db) {
    db.exec(sql);
  },
};
