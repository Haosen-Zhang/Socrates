import { Hono } from "hono";
import {
  COLLABORATION_RUNTIME_CAPABILITIES,
  DEFAULT_COLLABORATION_SETTINGS,
  isReusableProjectWorkspace,
  isToolApprovalMode,
  normalizeCollaborationSettings,
  validateCollaborationCapabilities,
  type ConversationMode,
  type RoomCollaborationSettings,
} from "@socrates/core";
import type { SessionStore } from "../store/session-store";
import type { EventStore } from "../store/event-store";
import type { UsageCollector } from "../services/usage-collector";
import type { WorkspaceManager } from "../workspace/manager";

const MODES = new Set<ConversationMode>(["chat", "single_agent", "multi_agent"]);

export function sessionRoutes(
  sessions: SessionStore,
  events: EventStore,
  usage?: UsageCollector,
  workspaces?: WorkspaceManager,
  collaborationDefaults: () => RoomCollaborationSettings =
    () => DEFAULT_COLLABORATION_SETTINGS,
  resolveTemplate?: (agentId: string) => Record<string, unknown>,
  memberAvailability?: (snapshot: Record<string, unknown>) => string | null,
): Hono {
  const app = new Hono();
  const view = (session: NonNullable<ReturnType<SessionStore["get"]>>) => memberAvailability
    ? { ...session, agents: session.agents.map((member) => ({ ...member, unavailableReason: memberAvailability(member.snapshot) })) } : session;
  app.get("/", (c) => c.json(sessions.list().map(view)));
  app.post("/", async (c) => {
    const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
    if (!body || typeof body.title !== "string" || typeof body.mode !== "string" || !MODES.has(body.mode as ConversationMode) || !Array.isArray(body.agents) || typeof body.primaryAgentId !== "string") {
      return c.json({ error: "invalid_session_input" }, 400);
    }
    const workspaceSelection = body.workspaceSelection && typeof body.workspaceSelection === "object"
      ? body.workspaceSelection as Record<string, unknown>
      : null;
    const kind = body.kind ?? (body.mode === "chat" ? "chat" : "cowork");
    if (kind !== "chat" && kind !== "cowork") return c.json({ error: "invalid_room_kind" }, 400);
    if (body.nativeDirect !== undefined && (kind !== "cowork" || body.nativeDirect !== true)) {
      return c.json({ error: "invalid_session_input" }, 400);
    }
    if (kind === "chat" && (body.mode !== "chat" || workspaceSelection || body.workspaceId)) {
      return c.json({ error: "chat_room_must_not_bind_workspace" }, 400);
    }
    if (kind === "cowork" && body.mode === "chat") return c.json({ error: "room_mode_kind_mismatch" }, 400);
    if (kind === "cowork" && !workspaceSelection) {
      return c.json({ error: "workspace_selection_required" }, 400);
    }
    const sessionId = crypto.randomUUID();
    let managedWorkspaceCreated = false;
    try {
      const members = (body.agents as unknown[]).map((raw) => {
        if (!raw || typeof raw !== "object" || typeof (raw as Record<string, unknown>).agentId !== "string") throw new Error("invalid_member_input");
        const member = raw as { agentId: string; snapshot?: Record<string, unknown>; executionEligible?: boolean };
        return { agentId: member.agentId, snapshot: resolveTemplate ? resolveTemplate(member.agentId) : member.snapshot ?? {}, executionEligible: member.executionEligible !== false };
      });
      let workspaceId: string | null = null;
      if (kind === "chat") {
        workspaceId = null;
      } else if (workspaceSelection?.kind === "managed") {
        if (!workspaces) throw new Error("managed_workspace_unavailable");
        workspaceId = workspaces.createManaged(sessionId, body.title).id;
        managedWorkspaceCreated = true;
      } else if (workspaceSelection?.kind === "existing") {
        if (typeof workspaceSelection.workspaceId !== "string") throw new Error("workspace_required");
        const workspace = workspaces?.get(workspaceSelection.workspaceId);
        if (!workspace) throw new Error("workspace_not_found");
        if (!isReusableProjectWorkspace(workspace)) {
          throw new Error(workspace.archived ? "workspace_not_found" : "existing_workspace_required");
        }
        workspaceId = workspace.id;
      } else {
        throw new Error("invalid_workspace_selection");
      }
      const defaults = normalizeCollaborationSettings(kind === "chat" ? DEFAULT_COLLABORATION_SETTINGS : collaborationDefaults());
      // A Native room supplies members to the workbench. A saved team default
      // must not opt the new room into the old planner or discussion loop.
      if (body.nativeDirect === true) {
        defaults.strategy = "single";
        defaults.discussion.enabled = false;
      }
      const capabilityErrors = validateCollaborationCapabilities(defaults);
      if (capabilityErrors.length) throw new Error(capabilityErrors[0]);
      return c.json(sessions.create({
        id: sessionId,
        title: body.title,
        mode: body.mode as ConversationMode,
        kind,
        workspaceId,
        primaryAgentId: body.primaryAgentId,
        collaborationDefaults: defaults,
        agents: members,
      }), 201);
    } catch (error) {
      if (managedWorkspaceCreated) workspaces?.discardManaged(sessionId);
      return c.json({ error: error instanceof Error ? error.message : "session_create_failed" }, 400);
    }
  });
  app.get("/:id", (c) => {
    const session = sessions.get(c.req.param("id"));
    return session ? c.json(view(session)) : c.json({ error: "session_not_found" }, 404);
  });
  app.post("/:id/fork", async (c) => {
    const body = await c.req.json().catch(()=>null);
    if (!body || typeof body.title!=="string" || !body.title.trim() || body.title.length>250)
      return c.json({ error:"invalid_session_input" },400);
    try { return c.json(view(await sessions.forkChat(c.req.param("id"),body.title.trim())),201); }
    catch(error) {return c.json({error:error instanceof Error && error.message==="studio_transcript_limit" ? error.message:"session_fork_failed"},409);}
  });
  app.get("/:id/messages", (c) => {
    const session = sessions.get(c.req.param("id"));
    if (!session) return c.json({ error: "session_not_found" }, 404);
    return c.json(sessions.listMessages(session.id));
  });
  app.get("/:id/usage", (c) => {
    const session = sessions.get(c.req.param("id"));
    if (!session) return c.json({ error: "session_not_found" }, 404);
    return c.json(usage?.sessionSummaries(session.id) ?? []);
  });
  app.put("/:id/workspace", async (c) => {
    const body = await c.req.json().catch(() => null) as { workspaceId?: unknown } | null;
    if (body?.workspaceId !== null && typeof body?.workspaceId !== "string") return c.json({ error: "invalid_workspace_binding" }, 400);
    try {
      return c.json(sessions.bindWorkspace(c.req.param("id"), body.workspaceId));
    } catch (error) {
      const message = error instanceof Error ? error.message : "workspace_bind_failed";
      return c.json({ error: message }, message === "session_not_found" ? 404 : 409);
    }
  });
  app.post("/:id/agents", async (c) => {
    const body = await c.req.json().catch(() => null) as { agentId?: unknown; snapshot?: unknown } | null;
    if (!body || typeof body.agentId !== "string" || (!resolveTemplate && (typeof body.snapshot !== "object" || body.snapshot === null))) return c.json({ error: "invalid_member_input" }, 400);
    try {
      return c.json(sessions.addAgent(c.req.param("id"), body.agentId, resolveTemplate ? resolveTemplate(body.agentId) : body.snapshot as Record<string, unknown>));
    } catch (error) {
      const message = error instanceof Error ? error.message : "session_add_member_failed";
      return c.json({ error: message }, message === "session_not_found" ? 404 : 409);
    }
  });
  app.put("/:id/agents/:agentId/template", (c) => {
    try {
      if (!resolveTemplate) throw new Error("template_resolver_unavailable");
      return c.json(sessions.updateAgentSnapshot(c.req.param("id"), c.req.param("agentId"), resolveTemplate(c.req.param("agentId"))));
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : "template_update_failed" }, 409);
    }
  });
  app.delete("/:id/agents/:agentId", (c) => {
    try {
      return c.json(sessions.removeAgent(c.req.param("id"), c.req.param("agentId")));
    } catch (error) {
      const message = error instanceof Error ? error.message : "session_remove_member_failed";
      return c.json({ error: message }, message === "session_not_found" ? 404 : 409);
    }
  });
  app.put("/:id/collaboration", async (c) => {
    const body = await c.req.json().catch(() => null) as {
      collaboration?: unknown;
      primaryAgentId?: unknown;
    } | null;
    if (!body || typeof body.collaboration !== "object" || body.collaboration === null) return c.json({ error: "invalid_collaboration_input" }, 400);
    try {
      const normalized = normalizeCollaborationSettings(body.collaboration);
      const capabilityErrors = validateCollaborationCapabilities(
        normalized,
        COLLABORATION_RUNTIME_CAPABILITIES,
      );
      if (capabilityErrors.length) throw new Error(capabilityErrors[0]);
      if (body.primaryAgentId !== undefined && typeof body.primaryAgentId !== "string") {
        throw new Error("invalid_primary_agent_input");
      }
      return c.json(sessions.updateCollaboration(
        c.req.param("id"),
        normalized,
        body.primaryAgentId as string | undefined,
      ));
    } catch (error) {
      const message = error instanceof Error ? error.message : "collaboration_update_failed";
      return c.json(
        { error: message },
        message === "session_not_found"
          ? 404
          : message === "collaboration_strategy_unavailable"
              || message === "discussion_runtime_unavailable"
              || message === "routing_runtime_unavailable"
              || message === "plan_confirmation_unavailable"
              || message === "active_session_collaboration_locked"
            ? 409
            : 400,
      );
    }
  });
  app.put("/:id/primary-agent", async (c) => {
    const body = await c.req.json().catch(() => null) as { primaryAgentId?: unknown } | null;
    if (typeof body?.primaryAgentId !== "string") {
      return c.json({ error: "invalid_primary_agent_input" }, 400);
    }
    try {
      return c.json(sessions.updatePrimaryAgent(c.req.param("id"), body.primaryAgentId));
    } catch (error) {
      const message = error instanceof Error ? error.message : "primary_agent_update_failed";
      return c.json({ error: message }, message === "session_not_found" ? 404 : 409);
    }
  });
  app.post("/:id/collaboration/restore-defaults", (c) => {
    try {
      const defaults = normalizeCollaborationSettings(collaborationDefaults());
      const capabilityErrors = validateCollaborationCapabilities(defaults);
      if (capabilityErrors.length) throw new Error(capabilityErrors[0]);
      return c.json(sessions.restoreCollaborationDefaults(c.req.param("id"), defaults));
    } catch (error) {
      const message = error instanceof Error ? error.message : "collaboration_restore_failed";
      return c.json({ error: message }, message === "session_not_found" ? 404 : 409);
    }
  });
  app.put("/:id/approval-policy", async (c) => {
    const body = await c.req.json().catch(() => null) as { mode?: unknown } | null;
    if (!isToolApprovalMode(body?.mode)) {
      return c.json({ error: "invalid_approval_policy" }, 400);
    }
    try {
      return c.json(sessions.updateApprovalPolicy(c.req.param("id"), body.mode));
    } catch (error) {
      const message = error instanceof Error ? error.message : "approval_policy_update_failed";
      return c.json({ error: message }, message === "session_not_found" ? 404 : 409);
    }
  });
  app.put("/:id", async (c) => {
    const body = await c.req.json().catch(() => null) as { title?: unknown } | null;
    if (typeof body?.title !== "string") return c.json({ error: "session_title_required" }, 400);
    try {
      return c.json(sessions.rename(c.req.param("id"), body.title));
    } catch (error) {
      const message = error instanceof Error ? error.message : "session_rename_failed";
      return c.json({ error: message }, message === "session_not_found" ? 404 : 400);
    }
  });
  app.put("/:id/archive", async (c) => {
    const body = await c.req.json().catch(() => null) as { archived?: unknown } | null;
    if (typeof body?.archived !== "boolean") return c.json({ error: "invalid_session_archive" }, 400);
    try {
      return c.json(sessions.archive(c.req.param("id"), body.archived));
    } catch (error) {
      const message = error instanceof Error ? error.message : "session_archive_failed";
      return c.json({ error: message }, message === "session_not_found" ? 404 : 409);
    }
  });
  app.delete("/:id", async (c) => {
    try {
      const sessionId = c.req.param("id");
      const session = sessions.get(sessionId);
      if (!session) throw new Error("session_not_found");
      const workspace = session.workspaceId ? workspaces?.get(session.workspaceId) : null;
      const owned = workspace?.ownership === "managed" && workspace.ownerSessionId === sessionId;
      const workspaceFiles = c.req.query("workspaceFiles");
      if (owned && workspaceFiles !== "keep" && workspaceFiles !== "delete") {
        throw new Error("managed_workspace_retention_required");
      }
      if (owned && workspaceFiles === "delete") {
        const staged = workspaces!.stageManagedDeletion(workspace.id, sessionId);
        try {
          await sessions.remove(sessionId, staged.forgetRecord);
        } catch (error) {
          staged.rollback();
          throw error;
        }
        staged.finalize();
      } else {
        await sessions.remove(
          sessionId,
          owned ? () => { workspaces!.releaseManaged(workspace.id, sessionId); } : undefined,
        );
      }
      return c.json({ ok: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : "session_delete_failed";
      return c.json({ error: message }, message === "session_not_found" ? 404 : 409);
    }
  });
  app.post("/:id/rewind", async (c) => {
    const body = await c.req.json().catch(() => null) as { messageId?: unknown } | null;
    if (typeof body?.messageId !== "string") return c.json({ error: "session_message_not_found" }, 400);
    try {
      await sessions.rewind(c.req.param("id"), body.messageId);
      return c.json({ ok: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : "session_rewind_failed";
      return c.json({ error: message }, message === "session_not_found" || message === "session_message_not_found" ? 404 : 409);
    }
  });
  app.get("/:id/events", (c) => {
    const after = Number.parseInt(c.req.query("after") ?? "0", 10);
    if (!Number.isSafeInteger(after) || after < 0) return c.json({ error: "invalid_event_cursor" }, 400);
    return c.json(events.listAfter(c.req.param("id"), after));
  });
  return app;
}
