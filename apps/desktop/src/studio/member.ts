import type { BoardEvent, StudioRole, StudioTask } from "@socrates/core";
import type { Lang } from "./model";

export function memberEvents(task: StudioTask, events: BoardEvent[], role: StudioRole) {
  if (task.mode !== "swarm" || !task.roles[role]) return [];
  const relevant = new Set<string>();
  return events.filter((e) => {
    if (e.runId !== task.id) return false;
    if (e.private)
      return (
        e.recipients.length === 1 &&
        ((e.author === "user" && e.recipients[0] === role) || (e.author === role && e.recipients[0] === "user"))
      );
    if (e.author === role || e.recipients.includes(role)) {
      if (e.kind === "handoff" && e.author === role) relevant.add(e.eventKey);
      return true;
    }
    return e.kind === "pass" && e.replyTo && relevant.has(e.replyTo);
  });
}

export function memberAccess(task: StudioTask, role: StudioRole) {
  if (task.mode !== "swarm" || !task.roles[role]) return "ended";
  const line = task.lines?.find((l) => l.role === role);
  if (
    task.retired?.includes(role) ||
    line?.state === "retired" ||
    ["ready", "cancelled", "failed", "needs_review"].includes(task.status)
  )
    return "ended";
  if (role === "coordinator") return "main";
  if (task.status !== "running" && task.status !== "approval") return "paused";
  if (!line && role !== "verifier") return "unassigned";
  if ((task.calls ?? 0) >= (task.budget ?? 32)) return "limit";
  if (task.status === "approval") return "open";
  if (task.phase !== "workers" || line?.state === "assigned") return "waiting";
  const reserved = Math.max(1, task.lines?.filter((l) => l.state !== "retired" && l.state !== "verified").length ?? 0);
  return reserved >= (task.concurrency ?? 3) ? "busy" : "open";
}

export function memberStatus(task: StudioTask, role: StudioRole, t: Lang) {
  if (memberAccess(task, role) === "ended") return t("已结束", "Ended");
  if (task.status === "approval") return t("等待审批", "Awaiting approval");
  if (task.status !== "running") return t("已暂停", "Paused");
  const state = task.lines?.find((l) => l.role === role)?.state;
  if (!state)
    return role === "coordinator"
      ? t("协调中", "Coordinating")
      : role === "verifier"
        ? t("验收中", "Reviewing")
        : t("待分配", "Standby");
  return {
    assigned: t("已分配", "Assigned"),
    running: t("进行中", "Working"),
    handoff: t("等待验收", "In review"),
    verified: t("已通过", "Verified"),
    returned: t("返工中", "Revising"),
    retired: t("已结束", "Ended"),
  }[state];
}

export function activityLabel(kind: string, t: Lang) {
  const names: Record<string, string> = {
    goal: t("目标", "Goal"),
    plan: t("计划", "Plan"),
    assignment: t("任务分配", "Assignment"),
    call: t("开始调用", "Model call"),
    returned: t("调用完成", "Model returned"),
    handoff: t("移交验收", "Handoff"),
    pass: t("验收通过", "Verified"),
    return: t("退回", "Returned"),
    rework: t("返工", "Revision"),
    tool_request: t("工具调用", "Tool request"),
    tool_result: t("工具结果", "Tool result"),
    tool_error: t("工具错误", "Tool error"),
    tool_approved: t("已批准工具", "Tool approved"),
    tool_denied: t("已拒绝工具", "Tool denied"),
    retired: t("已结束", "Ended"),
    accept: t("接受", "Accepted"),
    answer: t("汇总", "Summary"),
    reply: t("私聊回复", "Private reply"),
    direct: t("私聊", "Private message"),
  };
  return names[kind] ?? kind;
}
