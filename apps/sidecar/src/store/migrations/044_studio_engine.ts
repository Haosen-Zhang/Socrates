import { migrationChecksum, type Migration } from "../migrations";
const sql = `
CREATE TABLE studio_engine (
 id TEXT PRIMARY KEY,session_id TEXT NOT NULL REFERENCES studio_sessions(id),request_id TEXT NOT NULL,
 digest TEXT NOT NULL, body TEXT NOT NULL, UNIQUE(session_id,request_id)
);
CREATE INDEX studio_engine_asset ON studio_engine(session_id,digest);
`;
export const studioEngineMigration: Migration = {
  version: 44,
  name: "studio_engine",
  checksum: migrationChecksum(sql),
  up(db) {
    db.exec(sql);
  },
};
