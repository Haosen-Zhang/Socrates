import type { Database } from "bun:sqlite";

export const maxTranscriptBytes = 4 * 1024 * 1024;
export const maxTranscriptMessages = 1000;

type TextMessage = { role: "user" | "assistant"; content: string; authorId: string | null };
type LegacyText = {
  role: "user" | "agent";
  content: string;
  agentId: string | null;
  agentName: string | null;
  agentAvatar: string | null;
  model: string | null;
};

// Preflight even one huge message and long histories before materializing text.
// The read transaction pins the same snapshot for both queries, including when
// nested in the write transaction that moves a conversation.
function bounded<T>(db: Database, id: string, from: string, projection: string, order: string) {
  return db.transaction(() => {
    const totals = db
      .query<{ n: number; bytes: number }, [string]>(
        `SELECT count(*) AS n, coalesce(sum(size), 0) AS bytes FROM
         (SELECT length(CAST(m.content AS BLOB)) AS size ${from} LIMIT ${maxTranscriptMessages + 1})`,
      )
      .get(id)!;
    if (totals.n > maxTranscriptMessages || totals.bytes > maxTranscriptBytes) throw Error("studio_transcript_limit");
    return db.query<T, [string]>(`SELECT ${projection} ${from} ORDER BY ${order}`).all(id);
  })();
}

// Never load message_parts, tool events, failed model output, or agent configuration.
export function sessionText(db: Database, id: string) {
  return bounded<TextMessage>(
    db,
    id,
    `FROM session_messages m
      WHERE m.session_id=? AND m.status='completed' AND coalesce(m.kind, 'text')='text'
        AND (m.role='user' OR (m.role='assistant' AND (m.turn_id IS NULL OR EXISTS (
          SELECT 1 FROM conversation_turns t WHERE t.id=m.turn_id AND t.status='completed'
        ))))`,
    "m.role, m.content, m.author_id AS authorId",
    "coalesce(m.sequence, 2147483647), m.created_at, m.id",
  ).filter((m) => m.content.trim());
}

export function legacyText(db: Database, id: string) {
  return bounded<LegacyText>(
    db,
    id,
    "FROM messages m WHERE m.room_id=? AND m.role IN ('user','agent')",
    "m.role, m.content, m.agent_id AS agentId, m.agent_name AS agentName, m.agent_avatar AS agentAvatar, m.model",
    "m.created_at, m.rowid",
  );
}
