import { migrationChecksum, type Migration } from "../migrations";

const sql = `
CREATE TABLE studio_navigation (
  session_id TEXT PRIMARY KEY REFERENCES studio_sessions(id) ON DELETE CASCADE,
  pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0,1)),
  unread INTEGER NOT NULL DEFAULT 0 CHECK(unread IN (0,1)),
  archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
  section TEXT
);
CREATE TABLE studio_inherited_dialogue (
  session_id TEXT PRIMARY KEY REFERENCES studio_sessions(id) ON DELETE CASCADE,
  transcript TEXT NOT NULL CHECK(json_valid(transcript))
);
`;
export const conversationNavigationMigration: Migration = {
  version: 45,
  name: "conversation_navigation",
  checksum: migrationChecksum(sql),
  up(db) {
    db.exec(sql);
  },
};
