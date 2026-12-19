import { ConversationMemoryStore } from "./conversation-memory-store";
import type { Database } from "bun:sqlite";
import type { HistoryStore } from "./history-store";
import { validateConversation, type ConversationMode, type ConversationSession, type MessagePart, type SessionAgentSnapshot, type SessionMessage,
  type ToolOutputRef,
  type ToolApprovalMode,
  normalizeToolApprovalMode,
  type ConversationTurnStatus,
  validateRoomShape,
  type RoomKind,
  normalizeCollaborationSettings,
  DEFAULT_COLLABORATION_SETTINGS,
  resolveCollaborationDefaults,
  validateCollaborationSettings,
  type RoomCollaborationSettings,
  type HistoryRecord,
} from "@socrates/core";

type SessionRow = {
  id: string;
  title: string;
  mode: ConversationMode;
  kind: RoomKind | null;
  collaboration_json: string | null;
  workspace_id: string | null;
  primary_agent_id: string | null;
  approval_policy: ToolApprovalMode;
  approval_policy_version: number;
  archived: number;
  status: string;
  legacy_room_id: string | null;
  created_at: string;
  updated_at: string;
};

type AgentRow = { agent_id: string; snapshot_json: string; position: number; execution_eligible: number };
type MessageRow = {
  id: string;
  session_id: string;
  role: SessionMessage["role"];
  author_id: string | null;
  kind: SessionMessage["kind"] | null;
  content: string;
  sequence: number | null;
  run_id: string | null;
  turn_id: string | null;
  turn_status: ConversationTurnStatus | null;
  status: string;
  created_at: string;
};
type PartRow = {
  type: string;
  text: string | null;
  attachment_id: string | null;
  tool_call_id: string | null;
  metadata_json: string | null;
};

type RewindProjectionIntent = {
  sessionId: string;
  threadId: string;
  messageIds: string[];
  runIds: string[];
  turnIds: string[];
  targetSequence: number;
  updatedAt: string;
  /** Version 2 revokes complete logical runs, including continuation/package attempts. */
  ownershipVersion?: 2;
  taskIds?: string[];
};

export class SessionStore {
  private squadApplication = false;
  applySquadBinding<T>(apply:()=>T):T {
    const prior=this.squadApplication;this.squadApplication=true;
    try{return apply();}finally{this.squadApplication=prior;}
  }
  private guardSquadBinding(sessionId:string) {
    if(!this.squadApplication && this.db.query('SELECT room_id FROM squad_room_bindings WHERE room_id=?').get(sessionId))throw new Error('squad_bound_room_detach_required');
  }

  constructor(private readonly db: Database, private readonly history?: HistoryStore) {
    history?.registerProjectionHandler("session.rewind", (record) => {
      const input = record.projectionIntent!.payload as unknown as RewindProjectionIntent;
      this.validateRewindProjection(record, input);
      this.applyRewindProjection(input);
    });
  }

  create(input: {
    id?: string;
    title: string;
    mode: ConversationMode;
    /** 新模型：chat | cowork。省略时由 legacy mode 推导，兼容旧调用方。 */
    kind?: RoomKind;
    workspaceId?: string | null;
    primaryAgentId: string;
    collaborationDefaults?: RoomCollaborationSettings;
    legacyRoomId?: string | null;
    agents: Array<{ agentId: string; snapshot: Record<string, unknown>; executionEligible: boolean }>;
  }, onCreated?: (id: string) => void): ConversationSession {
    const agentIds = input.agents.map((agent) => agent.agentId);
    const errors = validateConversation({ mode: input.mode, agentIds });
    if (errors.length) throw new Error(errors[0]);
    if (new Set(agentIds).size !== agentIds.length) throw new Error("duplicate_session_agent");
    const primaryAgentId = input.primaryAgentId;
    if (!primaryAgentId || !agentIds.includes(primaryAgentId)) throw new Error("primary_agent_must_be_room_member");
    // 房间形状由 core 统一裁决：chat 不得绑定 workspace，cowork 必须绑定
    const kind: RoomKind = input.kind ?? (input.mode === "chat" ? "chat" : "cowork");
    if (kind === "chat" && input.workspaceId) throw new Error("chat_room_must_not_bind_workspace");
    if ((kind === "chat") !== (input.mode === "chat")) throw new Error("room_mode_kind_mismatch");
    const workspaceId = kind === "chat" ? null : input.workspaceId ?? null;
    const shapeErrors = validateRoomShape({ kind, workspaceId, agentIds });
    if (shapeErrors.length) throw new Error(shapeErrors[0]);
    // 不得把房间绑到已归档的工作区——否则它在侧栏里无处安放（归档树里也不显示）
    if (workspaceId) {
      const workspace = this.db.query<{ archived: number }, [string]>("SELECT archived FROM workspaces WHERE id = ?").get(workspaceId);
      if (!workspace) throw new Error("workspace_not_found");
      if (workspace.archived === 1) throw new Error("workspace_archived");
    }
    const id = input.id ?? crypto.randomUUID();
    const now = new Date().toISOString();
    // Snapshot Work defaults once; adding members never implicitly enables teams.
    const defaults = resolveCollaborationDefaults(
      input.collaborationDefaults ?? DEFAULT_COLLABORATION_SETTINGS,
      { kind, workspaceId, agentIds, primaryAgentId }, primaryAgentId,
    );
    const eligible = input.agents.filter(agent => agent.executionEligible).map(agent => agent.agentId);
    if (kind === "cowork") {
      defaults.assignment.callableAgentIds = defaults.assignment.callableAgentIds.filter(id => eligible.includes(id));
      if (!defaults.assignment.callableAgentIds.length) defaults.assignment.callableAgentIds = [...eligible];
      if (!eligible.includes(defaults.assignment.coordinatorAgentId ?? "")) {
        defaults.assignment.coordinatorAgentId = eligible.includes(primaryAgentId) ? primaryAgentId : eligible[0] ?? primaryAgentId;
      }
      if (input.agents.length === 1 && eligible.length === 1 && input.collaborationDefaults?.strategy === "team") defaults.strategy = "team";
      if (eligible.length < 2 && (input.agents.length > 1 || input.collaborationDefaults?.strategy !== "team")) defaults.strategy = "single";
    }
    const collaborationJson = kind === "cowork" ? JSON.stringify(defaults) : null;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.query(`
        INSERT INTO sessions
          (id, title, mode, kind, workspace_id, primary_agent_id, collaboration_json,
           archived, status, legacy_room_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'idle', ?, ?, ?)
      `).run(
        id,
        input.title.trim() || "Untitled",
        input.mode,
        kind,
        workspaceId,
        primaryAgentId,
        collaborationJson,
        input.legacyRoomId ?? null,
        now,
        now,
      );
      const insertAgent = this.db.query(`
        INSERT INTO session_agents (session_id, agent_id, snapshot_json, position, execution_eligible)
        VALUES (?, ?, ?, ?, ?)
      `);
      input.agents.forEach((agent, position) => {
        insertAgent.run(id, agent.agentId, JSON.stringify(agent.snapshot), position, agent.executionEligible ? 1 : 0);
      });
      onCreated?.(id);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    const created = this.get(id);
    if (!created) throw new Error("session_create_failed");
    return created;
  }

  get(id: string): ConversationSession | null {
    const row = this.db.query<SessionRow, [string]>("SELECT * FROM sessions WHERE id = ?").get(id);
    if (!row) return null;
    const agents: SessionAgentSnapshot[] = this.db.query<AgentRow, [string]>(
      "SELECT agent_id, snapshot_json, position, execution_eligible FROM session_agents WHERE session_id = ? ORDER BY position",
    ).all(id).map((agent) => ({
      agentId: agent.agent_id,
      snapshot: JSON.parse(agent.snapshot_json),
      position: agent.position,
      executionEligible: agent.execution_eligible === 1,
    }));
    if (!row.primary_agent_id) throw new Error("session_primary_agent_missing");
    return {
      id: row.id,
      title: row.title,
      mode: row.mode,
      kind: row.kind ?? (row.mode === "chat" ? "chat" : "cowork"),
      collaboration: normalizeCollaborationSettings(row.collaboration_json ? JSON.parse(row.collaboration_json) : null),
      approvalPolicy: {
        mode: normalizeToolApprovalMode(row.approval_policy),
        version: row.approval_policy_version,
      },
      workspaceId: row.workspace_id,
      primaryAgentId: row.primary_agent_id,
      archived: row.archived === 1,
      status: row.status,
      legacyRoomId: row.legacy_room_id,
      agents,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  list(): ConversationSession[] {
    return this.db.query<{ id: string }, []>("SELECT id FROM sessions WHERE NOT EXISTS (SELECT 1 FROM work_item_previews p WHERE json_extract(p.preview_json, '$.executionRoomId')=sessions.id) OR EXISTS (SELECT 1 FROM work_item_runs r WHERE r.execution_room_id=sessions.id) ORDER BY archived, updated_at DESC").all()
      .map((row) => this.get(row.id)!)
      .filter(Boolean);
  }

  listMessages(sessionId: string): SessionMessage[] {
    return this.db.query<MessageRow, [string]>(`
      SELECT messages.*, turns.status AS turn_status
      FROM session_messages AS messages
      LEFT JOIN conversation_turns AS turns ON turns.id = messages.turn_id
      WHERE messages.session_id = ?
      ORDER BY COALESCE(messages.sequence, 2147483647), messages.created_at, messages.id
    `).all(sessionId).map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      role: row.role,
      authorId: row.author_id,
      authorSnapshot: this.authorSnapshot(row),
      kind: row.kind ?? (row.role === "tool" ? "tool_result" : "text"),
      content: row.content,
      sequence: row.sequence ?? Number.MAX_SAFE_INTEGER,
      runId: row.run_id,
      turnId: row.turn_id,
      turnStatus: row.turn_status,
      status: row.status,
      createdAt: row.created_at,
      parts: this.db.query<PartRow, [string]>("SELECT type, text, attachment_id, tool_call_id, metadata_json FROM message_parts WHERE message_id = ? ORDER BY ordinal").all(row.id).flatMap((part): MessagePart[] => {
        const metadata = part.metadata_json ? JSON.parse(part.metadata_json) as Record<string, unknown> : {};
        if (part.type === "text") return [{ type: "text", text: part.text ?? "" }];
        if (part.type === "reasoning_summary") return [{ type: "reasoning_summary", text: part.text ?? "" }];
        if (part.type === "image" && part.attachment_id) return [{ type: "image", attachmentId: part.attachment_id, mediaType: String(metadata.mediaType ?? "application/octet-stream"), alt: String(metadata.filename ?? "image") }];
        if (part.type === "file" && part.attachment_id) return [{ type: "file", attachmentId: part.attachment_id, mediaType: String(metadata.mediaType ?? "application/octet-stream"), filename: String(metadata.filename ?? "file") }];
        if (part.type === "workspace_ref") return [{ type: "workspace_ref", refId: String(metadata.refId ?? ""), relativePath: String(metadata.relativePath ?? ""), snapshotHash: typeof metadata.snapshotHash === "string" ? metadata.snapshotHash : undefined }];
        if (part.type === "tool_call" && part.tool_call_id) return [{
          type: "tool_call",
          callId: part.tool_call_id,
          ...(typeof metadata.providerCallId === "string" ? {providerCallId:metadata.providerCallId} : {}),
          name: String(metadata.name ?? ""),
          input: metadata.input,
        }];
        if (part.type === "tool_result" && part.tool_call_id) return [{
          type: "tool_result",
          callId: part.tool_call_id,
          ...(typeof metadata.providerCallId === "string" ? {providerCallId:metadata.providerCallId} : {}),
          output: metadata.output as ToolOutputRef,
          isError: metadata.isError === true,
        }];
        return [];
      }),
    }));
  }

  private authorSnapshot(message: MessageRow): Record<string, unknown> | undefined {
    if (!message.author_id) return undefined;
    // Legacy rows are immutable audit records after migration, including the
    // original display identity/model even if the Agent template later changes.
    const legacy = this.db.query<{ agent_name: string | null; agent_avatar: string | null; model: string | null }, [string, string]>(`
      SELECT messages.agent_name, messages.agent_avatar, messages.model FROM messages
      JOIN sessions ON sessions.legacy_room_id = messages.room_id
      WHERE messages.id = ? AND sessions.id = ?
    `).get(message.id, message.session_id);
    if (legacy) return { agentId: message.author_id, nickname: legacy.agent_name ?? message.author_id,
      avatar: legacy.agent_avatar ?? undefined, modelId: legacy.model ?? "" };
    if (message.turn_id) {
      const turn = this.db.query<{ context_json: string | null }, [string]>("SELECT context_json FROM conversation_turns WHERE id = ?").get(message.turn_id);
      const profile = turn?.context_json ? JSON.parse(turn.context_json).runProfile : undefined;
      if (profile?.agentId === message.author_id) return profile;
    }
    if (!message.run_id) return undefined;
    const member = this.db.query<{ definition_json: string }, [string]>(`SELECT work_packages.definition_json FROM work_packages
      JOIN work_package_attempts ON work_package_attempts.package_id = work_packages.id
      WHERE work_package_attempts.run_id = ?`).get(message.run_id);
    if (member) return JSON.parse(member.definition_json).executorProfile;
    const task = this.db.query<{ config_json: string }, [string]>("SELECT config_json FROM multi_tasks WHERE id = ?").get(message.run_id);
    if (task) return JSON.parse(task.config_json).memberProfiles?.[message.author_id];
    const command = this.db.query<{ payload_json: string }, [string]>("SELECT payload_json FROM room_command_events WHERE command_id = ? AND type = 'participants_resolved' LIMIT 1").get(message.run_id);
    return command ? (JSON.parse(command.payload_json).profiles as Array<Record<string, unknown>>).find((profile) => profile.agentId === message.author_id) : undefined;
  }

  private hasUnfinishedRouting(sessionId:string):boolean {
    return Boolean(this.db.query("SELECT root_task_id FROM adaptive_workflows WHERE room_id=? AND status NOT IN ('completed','failed','blocked','cancelled') LIMIT 1").get(sessionId));
  }

  bindWorkspace(sessionId: string, workspaceId: string | null): ConversationSession {
    this.guardSquadBinding(sessionId);
    const session = this.get(sessionId);
    if (!session) throw new Error("session_not_found");
    const shapeErrors = validateRoomShape({ kind: session.kind, workspaceId, agentIds: session.agents.map((a) => a.agentId) });
    if (shapeErrors.length) throw new Error(shapeErrors[0]);
    if (this.hasUnfinishedRouting(sessionId) || !["idle", "completed", "failed", "cancelled", "interrupted"].includes(session.status)) {
      throw new Error("active_session_workspace_locked");
    }
    if (workspaceId) {
      const workspace = this.db.query<{ archived: number }, [string]>("SELECT archived FROM workspaces WHERE id = ?").get(workspaceId);
      if (!workspace) throw new Error("workspace_not_found");
      if (workspace.archived === 1) throw new Error("workspace_archived");
    }
    this.db.query("UPDATE sessions SET workspace_id = ?, updated_at = ? WHERE id = ?")
      .run(workspaceId, new Date().toISOString(), sessionId);
    return this.get(sessionId)!;
  }

  /** 更新协作设置；跨字段合法性由 core 统一裁决，非法直接拒绝（不静默回退） */
  updateCollaboration(
    sessionId: string,
    settings: RoomCollaborationSettings,
    primaryAgentId?: string,
  ): ConversationSession {
    this.guardSquadBinding(sessionId);
    const session = this.get(sessionId);
    if (!session) throw new Error("session_not_found");
    if (!SessionStore.INACTIVE.includes(session.status)) {
      throw new Error("active_session_collaboration_locked");
    }
    const nextPrimaryAgentId = primaryAgentId ?? session.primaryAgentId;
    const primary = session.agents.find((agent) => agent.agentId === nextPrimaryAgentId);
    if (!primary) throw new Error("primary_agent_must_be_room_member");
    if (session.kind === "cowork" && !primary.executionEligible) throw new Error("primary_agent_must_be_execution_eligible");
    const normalized = normalizeCollaborationSettings(settings);
    const errors = validateCollaborationSettings(
      {
        kind: session.kind,
        workspaceId: session.workspaceId,
        agentIds: session.agents.map((agent) => agent.agentId),
        primaryAgentId: nextPrimaryAgentId,
      },
      normalized,
    );
    if (errors.length) throw new Error(errors[0]);
    this.db.query(`
      UPDATE sessions
      SET collaboration_json = ?, primary_agent_id = ?, updated_at = ?
      WHERE id = ?
    `).run(
      JSON.stringify(normalized),
      nextPrimaryAgentId,
      new Date().toISOString(),
      sessionId,
    );
    return this.get(sessionId)!;
  }

  updatePrimaryAgent(sessionId: string, primaryAgentId: string): ConversationSession {
    this.guardSquadBinding(sessionId);
    const session = this.get(sessionId);
    if (!session) throw new Error("session_not_found");
    if (!SessionStore.INACTIVE.includes(session.status)) {
      throw new Error("active_session_primary_agent_locked");
    }
    const member = session.agents.find((agent) => agent.agentId === primaryAgentId);
    if (!member) throw new Error("primary_agent_must_be_room_member");
    if (session.kind === "cowork" && !member.executionEligible) throw new Error("primary_agent_must_be_execution_eligible");
    this.db.query("UPDATE sessions SET primary_agent_id = ?, updated_at = ? WHERE id = ?")
      .run(primaryAgentId, new Date().toISOString(), sessionId);
    return this.get(sessionId)!;
  }

  restoreCollaborationDefaults(
    sessionId: string,
    defaults: RoomCollaborationSettings,
  ): ConversationSession {
    this.guardSquadBinding(sessionId);
    const session = this.get(sessionId);
    if (!session) throw new Error("session_not_found");
    return this.updateCollaboration(
      sessionId,
      resolveCollaborationDefaults(
        session.kind === "chat" ? { ...defaults, strategy: "single", planConfirmation: { mode: "user", reviewerAgentId: null } } : defaults,
        {
          kind: session.kind,
          workspaceId: session.workspaceId,
          agentIds: session.agents.map((agent) => agent.agentId),
          primaryAgentId: session.primaryAgentId,
        },
        session.primaryAgentId,
      ),
    );
  }

  updateApprovalPolicy(sessionId: string, mode: ToolApprovalMode): ConversationSession {
    const session = this.get(sessionId);
    if (!session) throw new Error("session_not_found");
    if (session.approvalPolicy.mode === mode) return session;
    this.db.query(`
      UPDATE sessions
      SET approval_policy = ?, approval_policy_version = approval_policy_version + 1, updated_at = ?
      WHERE id = ?
    `).run(mode, new Date().toISOString(), sessionId);
    return this.get(sessionId)!;
  }

  private static readonly INACTIVE = ["idle", "completed", "failed", "cancelled", "interrupted"];

  updateAgentSnapshot(sessionId: string, agentId: string, snapshot: Record<string, unknown>): ConversationSession {
    this.guardSquadBinding(sessionId);
    const session = this.get(sessionId);
    if (!session) throw new Error("session_not_found");
    if (!SessionStore.INACTIVE.includes(session.status)) throw new Error("active_session_members_locked");
    if (!session.agents.some((member) => member.agentId === agentId)) throw new Error("session_agent_not_member");
    this.db.query("UPDATE session_agents SET snapshot_json = ? WHERE session_id = ? AND agent_id = ?")
      .run(JSON.stringify(snapshot), sessionId, agentId);
    this.db.query("UPDATE sessions SET updated_at = ? WHERE id = ?").run(new Date().toISOString(), sessionId);
    return this.get(sessionId)!;
  }

  /** 会话人数变了，mode 随之重算：1 人 single_agent，≥2 人 multi_agent（chat 不变）。 */
  private syncMode(sessionId: string, kind: RoomKind, memberCount: number): void {
    if (kind === "chat") return;
    const mode = memberCount >= 2 ? "multi_agent" : "single_agent";
    this.db.query("UPDATE sessions SET mode = ? WHERE id = ?").run(mode, sessionId);
  }

  addAgent(sessionId: string, agentId: string, snapshot: Record<string, unknown>): ConversationSession {
    this.guardSquadBinding(sessionId);
    const session = this.get(sessionId);
    if (!session) throw new Error("session_not_found");
    if (!SessionStore.INACTIVE.includes(session.status)) throw new Error("active_session_members_locked");
    if (session.agents.some((agent) => agent.agentId === agentId)) throw new Error("session_agent_already_member");
    const position = session.agents.length;
    this.db.query("INSERT INTO session_agents (session_id, agent_id, snapshot_json, position, execution_eligible) VALUES (?, ?, ?, ?, 1)")
      .run(sessionId, agentId, JSON.stringify(snapshot), position);
    this.syncMode(sessionId, session.kind, session.agents.length + 1);
    this.db.query("UPDATE sessions SET updated_at = ? WHERE id = ?").run(new Date().toISOString(), sessionId);
    return this.get(sessionId)!;
  }

  removeAgent(sessionId: string, agentId: string): ConversationSession {
    this.guardSquadBinding(sessionId);
    const session = this.get(sessionId);
    if (!session) throw new Error("session_not_found");
    if (!SessionStore.INACTIVE.includes(session.status)) throw new Error("active_session_members_locked");
    if (!session.agents.some((agent) => agent.agentId === agentId)) throw new Error("session_agent_not_member");
    if (session.agents.length <= 1) throw new Error("session_requires_at_least_one_member");
    let nextPrimaryAgentId = session.primaryAgentId;
    if (session.primaryAgentId === agentId) {
      const replacement = session.agents.find((agent) => agent.agentId !== agentId && agent.executionEligible)
        ?? session.agents.find((agent) => agent.agentId !== agentId);
      if (!replacement) throw new Error("primary_agent_replacement_required");
      nextPrimaryAgentId = replacement.agentId;
      this.db.query("UPDATE sessions SET primary_agent_id = ? WHERE id = ?").run(replacement.agentId, sessionId);
    }
    this.db.query("DELETE FROM session_agents WHERE session_id = ? AND agent_id = ?").run(sessionId, agentId);
    // 重排 position，保持连续（发言顺序等依赖它）
    this.get(sessionId)!.agents.forEach((agent, index) => {
      this.db.query("UPDATE session_agents SET position = ? WHERE session_id = ? AND agent_id = ?").run(index, sessionId, agent.agentId);
    });
    this.syncMode(sessionId, session.kind, session.agents.length - 1);
    const remainingAgentIds = session.agents
      .map((agent) => agent.agentId)
      .filter((id) => id !== agentId);
    const safeSettings = normalizeCollaborationSettings({
      ...session.collaboration,
      strategy: remainingAgentIds.length < 2 ? "single" : session.collaboration.strategy,
      discussion: {
        ...session.collaboration.discussion,
        enabled: remainingAgentIds.length >= 2 && session.collaboration.discussion.enabled,
      },
    });
    const reconciled = resolveCollaborationDefaults(
      safeSettings,
      {
        kind: session.kind,
        workspaceId: session.workspaceId,
        agentIds: remainingAgentIds,
        primaryAgentId: nextPrimaryAgentId,
      },
      nextPrimaryAgentId,
    );
    this.db.query("UPDATE sessions SET collaboration_json = ? WHERE id = ?")
      .run(JSON.stringify(reconciled), sessionId);
    this.db.query("UPDATE sessions SET updated_at = ? WHERE id = ?").run(new Date().toISOString(), sessionId);
    return this.get(sessionId)!;
  }

  /** Fork a discussion without replaying turns, attachments, approvals or model calls. */
  async forkChat(sessionId: string, title: string): Promise<ConversationSession> {
    const source = this.get(sessionId);
    if (!source || source.kind !== "chat" || source.archived) throw Error("session_not_found");
    const messages = this.listMessages(sessionId).filter(m =>
      m.kind === "text" && (m.role === "user" || m.role === "assistant") && m.content.trim()
    );
    if (messages.length > 1000 || messages.reduce((n,m)=>n+m.content.length,0)>4*1024*1024)
      throw Error("studio_transcript_limit");
    const next = this.create({
      title, kind:"chat", mode:"chat", primaryAgentId:source.primaryAgentId, agents:source.agents,
    }, id=>{ this.db.query("UPDATE sessions SET archived=1 WHERE id=?").run(id); });
    try {
      const memory = new ConversationMemoryStore(this.db);
      const {id:threadId} = memory.ensureDefaultThread(next.id);
      for (const m of messages) {
        const input = {
          roomId:next.id, threadId, agentId:m.role==="assistant" ? m.authorId : null, runId:null, turnId:null,
          role:m.role, kind:"text" as const, content:m.content, parts:[{type:"text" as const,text:m.content}],
          status:"completed",idempotencyKey:"fork:"+crypto.randomUUID(),
        };
        if (this.history) await this.history.appendMessage(input);
        else await memory.appendMessage(input);
      }
      return this.archive(next.id,false);
    } catch (cause) {
      await this.remove(next.id);
      throw cause;
    }
  }

  rename(sessionId: string, title: string): ConversationSession {
    const value = title.trim();
    if (!value) throw new Error("session_title_required");
    if (!this.get(sessionId)) throw new Error("session_not_found");
    this.db.query("UPDATE sessions SET title = ?, updated_at = ? WHERE id = ?").run(value.slice(0, 120), new Date().toISOString(), sessionId);
    return this.get(sessionId)!;
  }

  archive(sessionId: string, archived: boolean): ConversationSession {
    const session = this.get(sessionId);
    if (!session) throw new Error("session_not_found");
    if (archived && (this.hasUnfinishedRouting(sessionId) || !["idle", "completed", "failed", "cancelled", "interrupted"].includes(session.status))) {
      throw new Error("active_session_archive_locked");
    }
    this.db.query("UPDATE sessions SET archived = ?, updated_at = ? WHERE id = ?").run(archived ? 1 : 0, new Date().toISOString(), sessionId);
    return this.get(sessionId)!;
  }

  async remove(sessionId: string, withinTransaction?: () => void): Promise<void> {
    if (this.db.query("SELECT id FROM work_item_runs WHERE execution_room_id=? LIMIT 1").get(sessionId)) throw new Error("work_item_execution_history_retained");
    const session = this.get(sessionId);
    if (!session) throw new Error("session_not_found");
    if (this.hasUnfinishedRouting(sessionId) || !["idle", "completed", "failed", "cancelled", "interrupted"].includes(session.status)) throw new Error("active_session_delete_locked");
    const stagedHistory = this.history ? await this.history.stageSessionDeletion(sessionId) : null;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      // History staging awaits IO; a queued instruction may have started in the meantime.
      if (this.db.query("SELECT id FROM work_item_runs WHERE execution_room_id=? LIMIT 1").get(sessionId)) throw new Error("work_item_execution_history_retained");
      const current = this.get(sessionId);
      if (!current) throw new Error("session_not_found");
      if (this.hasUnfinishedRouting(sessionId) || !["idle", "completed", "failed", "cancelled", "interrupted"].includes(current.status)) throw new Error("active_session_delete_locked");
      // Remove room-owned routing references before their command/task parents; billing stays retained.
      this.db.query("DELETE FROM inbox_notifications WHERE item_id IN (SELECT id FROM inbox_delivery WHERE json_extract(fingerprint,'$.link.roomId')=?)").run(sessionId);
      this.db.query("DELETE FROM inbox_delivery WHERE json_extract(fingerprint,'$.link.roomId')=?").run(sessionId);
      this.db.query("DELETE FROM leader_report_receipts WHERE event_id IN (SELECT 'user:'||id FROM work_interactions WHERE room_id=?) OR evaluation_id IN (SELECT e.id FROM leader_evaluations e JOIN multi_tasks t ON t.id=e.task_id WHERE t.session_id=?)").run(sessionId,sessionId);
      this.db.query("DELETE FROM work_interactions WHERE room_id=?").run(sessionId);
      this.db.query("DELETE FROM leader_evaluations WHERE task_id IN (SELECT id FROM multi_tasks WHERE session_id=?)").run(sessionId);
      this.db.query("DELETE FROM usage_records WHERE session_id = ?").run(sessionId);
      this.db.query("DELETE FROM multi_tasks WHERE session_id = ?").run(sessionId);
      this.db.query("DELETE FROM agent_runs WHERE session_id = ?").run(sessionId);
      this.db.query("DELETE FROM agent_sessions WHERE session_id = ?").run(sessionId);
      this.db.query("DELETE FROM task_events WHERE session_id = ?").run(sessionId);
      this.db.query("DELETE FROM message_attachments WHERE message_id IN (SELECT id FROM session_messages WHERE session_id = ?)").run(sessionId);
      this.db.query("DELETE FROM message_parts WHERE message_id IN (SELECT id FROM session_messages WHERE session_id = ?)").run(sessionId);
      this.db.query("DELETE FROM session_messages WHERE session_id = ?").run(sessionId);
      this.db.query("DELETE FROM session_agents WHERE session_id = ?").run(sessionId);
      this.db.query("DELETE FROM sessions WHERE id = ?").run(sessionId);
      if (session.legacyRoomId) {
        // Explicit room deletion includes its retained legacy audit source, so
        // the old sidebar/API cannot resurrect a room the user just deleted.
        const legacyId = session.legacyRoomId;
        this.db.query("DELETE FROM turns WHERE task_id IN (SELECT id FROM tasks WHERE room_id = ?)").run(legacyId);
        this.db.query("DELETE FROM tasks WHERE room_id = ?").run(legacyId);
        this.db.query("DELETE FROM messages WHERE room_id = ?").run(legacyId);
        this.db.query("DELETE FROM room_agents WHERE room_id = ?").run(legacyId);
        this.db.query("DELETE FROM rooms WHERE id = ?").run(legacyId);
      }
      withinTransaction?.();
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      stagedHistory?.rollback();
      throw error;
    }
    stagedHistory?.commit();
  }

  /** Context-only rewind: it never attempts to reverse workspace files or shell side effects. */
  async rewind(sessionId: string, messageId: string): Promise<void> {
    if (this.db.query("SELECT id FROM work_item_runs WHERE execution_room_id=? LIMIT 1").get(sessionId)) throw new Error("work_item_execution_history_retained");
    const session = this.get(sessionId);
    if (!session) throw new Error("session_not_found");
    if (this.hasUnfinishedRouting(sessionId) || !["idle", "completed", "failed", "cancelled", "interrupted"].includes(session.status)) throw new Error("active_session_rewind_locked");
    const target = this.db.query<{
      rid: number;
      created_at: string;
      thread_id: string | null;
      sequence: number | null;
    }, [string, string]>(
      "SELECT rowid AS rid, created_at, thread_id, sequence FROM session_messages WHERE id = ? AND session_id = ?",
    ).get(messageId, sessionId);
    if (!target) throw new Error("session_message_not_found");
    const sequenced = target.thread_id !== null && target.sequence !== null;
    const affected = sequenced
      ? this.db.query<{ id: string; run_id: string | null; turn_id: string | null }, [string, number]>(`
          SELECT id, run_id, turn_id
          FROM session_messages
          WHERE thread_id = ? AND sequence >= ?
          ORDER BY sequence
        `).all(target.thread_id!, target.sequence!)
      : [];
    const messageIds = affected.map((message) => message.id);
    const { runIds, turnIds, taskIds } = this.rewindOwnership(sessionId, affected);
    const updatedAt = new Date().toISOString();
    const rewindProjection: RewindProjectionIntent | null = sequenced ? {
      sessionId, threadId: target.thread_id!, messageIds, runIds, turnIds,
      targetSequence: target.sequence!, updatedAt, ownershipVersion: 2, taskIds,
    } : null;
    const projectRewind = () => {
      if (sequenced) {
        this.applyRewindProjection(rewindProjection!);
      } else {
        // Compatibility for pre-migration/unsequenced records.
        this.db.query("DELETE FROM usage_records WHERE session_id = ? AND created_at >= ?").run(sessionId, target.created_at);
        this.db.query("DELETE FROM multi_tasks WHERE session_id = ? AND created_at >= ?").run(sessionId, target.created_at);
        this.db.query("DELETE FROM agent_runs WHERE session_id = ? AND created_at >= ?").run(sessionId, target.created_at);
        this.db.query("DELETE FROM task_events WHERE session_id = ? AND occurred_at >= ?").run(sessionId, target.created_at);
        this.db.query("DELETE FROM message_attachments WHERE message_id IN (SELECT id FROM session_messages WHERE session_id = ? AND rowid >= ?)").run(sessionId, target.rid);
        this.db.query("DELETE FROM message_parts WHERE message_id IN (SELECT id FROM session_messages WHERE session_id = ? AND rowid >= ?)").run(sessionId, target.rid);
        this.db.query("DELETE FROM session_messages WHERE session_id = ? AND rowid >= ?").run(sessionId, target.rid);
      }
      if (!sequenced) {
        this.db.query("UPDATE sessions SET status = 'idle', updated_at = ? WHERE id = ?").run(updatedAt, sessionId);
      }
    };
    if (sequenced && this.history) await this.history.rewind(
      sessionId,
      target.thread_id!,
      target.sequence!,
      projectRewind,
      { type: "session.rewind", payload: rewindProjection! as unknown as Record<string, unknown> },
    );
    else if (!sequenced && this.history) throw new Error("history_legacy_rewind_unsupported");
    else this.db.transaction(projectRewind)();
  }

  private rewindOwnership(sessionId: string, affected: Array<{ run_id: string | null; turn_id: string | null }>): { runIds: string[]; turnIds: string[]; taskIds: string[] } {
    const marks = (values: string[]) => values.map(() => "?").join(",");
    const runIds = new Set(affected.flatMap((message) => message.run_id ? [message.run_id] : []));
    const turnIds = [...new Set(affected.flatMap((message) => message.turn_id ? [message.turn_id] : []))];
    // The command keeps its first run ID while a continuation changes the turn's
    // current run. Rewind revokes the whole turn's recovery eligibility.
    if (turnIds.length) for (const run of this.db.query<{ id: string }, string[]>(`
      SELECT id FROM agent_runs WHERE session_id = ? AND turn_id IN (${marks(turnIds)})
    `).all(sessionId, ...turnIds)) runIds.add(run.id);
    const selected = [...runIds];
    const taskIds = selected.length ? this.db.query<{ id: string }, string[]>(`
      SELECT task.id FROM multi_tasks task WHERE task.session_id = ? AND (
        task.id IN (${marks(selected)}) OR EXISTS (
          SELECT 1 FROM work_packages package JOIN work_package_attempts attempt ON attempt.package_id = package.id
          WHERE package.task_id = task.id AND attempt.run_id IN (${marks(selected)})
        )
      )
    `).all(sessionId, ...selected, ...selected).map((task) => task.id) : [];
    if (taskIds.length) {
      for (const id of taskIds) runIds.add(id);
      for (const attempt of this.db.query<{ run_id: string }, string[]>(`
        SELECT attempt.run_id FROM work_package_attempts attempt
        JOIN work_packages package ON package.id = attempt.package_id
        WHERE package.task_id IN (${marks(taskIds)})
      `).all(...taskIds)) runIds.add(attempt.run_id);
    }
    return { runIds: [...runIds], turnIds, taskIds };
  }

  private validateRewindProjection(record: HistoryRecord, input: RewindProjectionIntent): void {
    if (record.sessionId !== input.sessionId || record.threadId !== input.threadId
      || record.rewind?.targetSequence !== input.targetSequence) {
      throw new Error("history_rewind_projection_conflict");
    }
    const affected = this.db.query<{ id: string; run_id: string | null; turn_id: string | null }, [string, string, number]>(`
      SELECT id, run_id, turn_id FROM session_messages
      WHERE session_id = ? AND thread_id = ? AND sequence >= ? ORDER BY sequence
    `).all(input.sessionId, input.threadId, input.targetSequence);
    const expectedMessages = affected.map((item) => item.id).sort();
    const ownership = input.ownershipVersion === 2 ? this.rewindOwnership(input.sessionId, affected) : null;
    const expectedRuns = ownership?.runIds ?? [...new Set(affected.flatMap((item) => item.run_id ? [item.run_id] : []))];
    const expectedTurns = ownership?.turnIds ?? [...new Set(affected.flatMap((item) => item.turn_id ? [item.turn_id] : []))];
    const exact = (left: string[], right: string[]) => JSON.stringify([...left].sort()) === JSON.stringify([...right].sort());
    if (affected.length > 0) {
      if (!exact(expectedMessages, input.messageIds) || !exact(expectedRuns, input.runIds)
        || !exact(expectedTurns, input.turnIds)
        || (ownership && !exact(ownership.taskIds, input.taskIds ?? []))) throw new Error("history_rewind_projection_conflict");
      return;
    }
    const remainingMessage = input.messageIds.length
      ? this.db.query(`SELECT id FROM session_messages WHERE session_id = ? AND id IN (${input.messageIds.map(() => "?").join(",")}) LIMIT 1`)
        .get(input.sessionId, ...input.messageIds) as { id: string } | null
      : null;
    if (remainingMessage) throw new Error("history_rewind_projection_conflict");
  }

  private applyRewindProjection(input: RewindProjectionIntent): void {
    const marks = (values: string[]) => values.map(() => "?").join(",");
    if (input.runIds.length) {
      // Rewind invalidates request identity as well as messages. Retain the
      // command tombstone so an old client retry cannot execute it again.
      const commandMatch = `room_id = ? AND (id IN (${marks(input.runIds)}) OR run_id IN (${marks(input.runIds)}) OR task_id IN (${marks(input.runIds)}))`;
      const args = [input.sessionId, ...input.runIds, ...input.runIds, ...input.runIds];
      this.db.query(`UPDATE room_commands SET status = 'revoked', error = 'room_command_revoked', updated_at = ? WHERE ${commandMatch}`)
        .run(input.updatedAt, ...args);
      // Keep event audit/profile snapshots for surviving historical messages;
      // RoomCommandService gates every replay/list/submit on the tombstone.
      this.db.query(`DELETE FROM usage_records WHERE session_id = ? AND task_id IN (${marks(input.runIds)})`).run(input.sessionId, ...input.runIds);
      this.db.query(`DELETE FROM task_events WHERE session_id = ? AND task_id IN (${marks(input.runIds)})`).run(input.sessionId, ...input.runIds);
      this.db.query(`DELETE FROM tool_outputs WHERE tool_call_id IN (
        SELECT id FROM tool_calls WHERE session_id = ? AND task_id IN (${marks(input.runIds)})
      )`).run(input.sessionId, ...input.runIds);
      this.db.query(`DELETE FROM tool_calls WHERE session_id = ? AND task_id IN (${marks(input.runIds)})`).run(input.sessionId, ...input.runIds);
      this.db.query(`DELETE FROM agent_runs WHERE session_id = ? AND id IN (${marks(input.runIds)})`).run(input.sessionId, ...input.runIds);
      this.db.query(`UPDATE approval_requests SET status = 'expired' WHERE task_id IN (${marks(input.runIds)}) AND status = 'pending'`).run(...input.runIds);
    }
    if (input.taskIds?.length) {
      // A completed package's result is no longer an authoritative recovery
      // projection after its public result has been rewound. Cascades remove
      // plans, turns, packages and attempts while the journal remains audit.
      this.db.query(`DELETE FROM multi_tasks WHERE session_id = ? AND id IN (${marks(input.taskIds)})`).run(input.sessionId, ...input.taskIds);
    }
    if (input.messageIds.length) {
      this.db.query(`DELETE FROM message_attachments WHERE message_id IN (
        SELECT id FROM session_messages WHERE session_id = ? AND id IN (${marks(input.messageIds)})
      )`).run(input.sessionId, ...input.messageIds);
      this.db.query(`DELETE FROM message_parts WHERE message_id IN (
        SELECT id FROM session_messages WHERE session_id = ? AND id IN (${marks(input.messageIds)})
      )`).run(input.sessionId, ...input.messageIds);
      this.db.query(`DELETE FROM session_messages WHERE session_id = ? AND id IN (${marks(input.messageIds)})`)
        .run(input.sessionId, ...input.messageIds);
    }
    if (input.turnIds.length) {
      this.db.query(`
        UPDATE conversation_turns
        SET status = 'interrupted', updated_at = ?, completed_at = ?
        WHERE room_id = ? AND id IN (${marks(input.turnIds)})
          AND EXISTS (SELECT 1 FROM session_messages WHERE session_messages.turn_id = conversation_turns.id)
      `).run(input.updatedAt, input.updatedAt, input.sessionId, ...input.turnIds);
      this.db.query(`
        DELETE FROM conversation_turns
        WHERE room_id = ? AND id IN (${marks(input.turnIds)})
          AND NOT EXISTS (SELECT 1 FROM session_messages WHERE session_messages.turn_id = conversation_turns.id)
      `).run(input.sessionId, ...input.turnIds);
    }
    this.db.query(`
      UPDATE conversation_threads
      SET latest_sequence = COALESCE((SELECT MAX(sequence) FROM session_messages
            WHERE thread_id = conversation_threads.id), 0), updated_at = ?
      WHERE id = ?
    `).run(input.updatedAt, input.threadId);
    this.db.query("UPDATE sessions SET status = 'idle', updated_at = ? WHERE id = ?")
      .run(input.updatedAt, input.sessionId);
  }
}
