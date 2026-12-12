import { migrationChecksum, type Migration } from "../migrations";
const sql = `
CREATE TABLE studio_assets(
 id TEXT PRIMARY KEY,session_id TEXT NOT NULL REFERENCES studio_sessions(id),
 request_id TEXT NOT NULL, fingerprint TEXT NOT NULL, body TEXT, UNIQUE(session_id,request_id)
);
CREATE TABLE studio_suggestions(
 session_id TEXT NOT NULL REFERENCES studio_sessions(id),request_id TEXT NOT NULL,
 fingerprint TEXT NOT NULL, body TEXT, PRIMARY KEY(session_id,request_id)
);
`;
export const studioAssetMigration: Migration = {
  version: 43,
  name: "studio_assets",
  checksum: migrationChecksum(sql),
  up(db) {
    db.exec(sql);
  },
};
