import { migrationChecksum, type Migration } from "../migrations";
const sql = `
CREATE TABLE studio_tasks (
 id TEXT PRIMARY KEY,session_id TEXT NOT NULL REFERENCES studio_sessions(id), request_id TEXT NOT NULL,
 fingerprint TEXT NOT NULL, body TEXT NOT NULL, UNIQUE(session_id,request_id)
);
CREATE TABLE studio_events (
 run_id TEXT NOT NULL REFERENCES studio_tasks(id),seq INTEGER NOT NULL,event_key TEXT NOT NULL,body TEXT NOT NULL,
 PRIMARY KEY(run_id,seq), UNIQUE(run_id,event_key)
);
CREATE TABLE studio_delivery (
 run_id TEXT NOT NULL,event_key TEXT NOT NULL,member TEXT NOT NULL,received TEXT,
 PRIMARY KEY(run_id,event_key,member), FOREIGN KEY(run_id,event_key) REFERENCES studio_events(run_id,event_key)
);
CREATE TABLE studio_operations (
 session_id TEXT NOT NULL REFERENCES studio_sessions(id),request_id TEXT NOT NULL,copy_id TEXT NOT NULL UNIQUE,
 fingerprint TEXT NOT NULL, PRIMARY KEY(session_id,request_id)
);
`;
export const studioTaskMigration: Migration = {
  version: 42,
  name: "studio_tasks",
  checksum: migrationChecksum(sql),
  up(db) {
    db.exec(sql);
  },
};
