import type {
  SceneVersion,
  DialogueTurn,
  StudioConnection,
  StudioBindings,
  StudioSession,
  StudioMode,
  StudioTurnMode,
  StudioTask,
  StudioRole,
} from "@socrates/core";
import { sidecarFetch, requireOk, type Handshake } from "../transport";
import type { StudioToolPolicy } from "./toolPolicy";
export type Lang = (zh: string, en: string) => string;
export type Level = "global" | "project" | "session";
export interface View {
  session: StudioSession;
  inherited?: DialogueTurn[];
  settings: Record<Level, StudioBindings>;
  versions: SceneVersion[];
  native: StudioConnection;
  blender: boolean;
}
export type Request = <T>(endpoint: string, body?: unknown, method?: string) => Promise<T>;
export const api =
  (hs: Handshake): Request =>
  async <T>(path: string, body?: unknown, method = body ? "POST" : "GET") =>
    requireOk<T>(
      await sidecarFetch(hs, "/studio/" + path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
export interface Draft {
  workspaceTools?: boolean;
  toolPolicy?: StudioToolPolicy;
  text: string;
  mode: StudioMode;
  conversationMode?: StudioTurnMode;
  target?: "conversation" | "scene";
  documents?: { name: string; text: string }[];
  refs: { id: string; name: string }[];
  objects: string[];
  region?: { base: string; camera: string; box: number[] };
}
export function sameCamera(a: SceneVersion, b: SceneVersion) {
  const key = ({ report: r }: SceneVersion) => JSON.stringify([r.camera, r.matrix, r.lens, r.frame, r.resolution]);
  return key(a) === key(b);
}
export function box(x: number, y: number, u: number, v: number) {
  return [Math.min(x, u), Math.min(y, v), Math.abs(x - u), Math.abs(y - v)].map((n) => Math.max(0, Math.min(1, n)));
}
export function draftFor(id: string): Draft {
  return (
    JSON.parse(sessionStorage.getItem("studio." + id) ?? "null") ?? {
      text: "",
      mode: "orchestrator",
      refs: [],
      objects: [],
    }
  );
}

export function isConversation(draft: Draft, hasScene: boolean, active?: StudioTask) {
  if (active) return active.base === null;
  return !hasScene || draft.target === "conversation";
}
export function boundModels(data?: Pick<View, "settings">) {
  return { ...data?.settings.global, ...data?.settings.project, ...data?.settings.session };
}
export function messageBody(
  draft: Draft,
  expected: StudioBindings,
  options: { pool: string[]; concurrency: number; budget: number },
) {
  return {
    mode: draft.conversationMode ?? "direct",
    goal: draft.text,
    workspaceTools: draft.workspaceTools ? ("ask" as const) : undefined,
    refs: draft.refs.map((r) => r.id),
    documents: draft.documents ?? [],
    expected,
    ...options,
    confirm: true,
  };
}
export function modelName(role: StudioRole, t: Lang) {
  return {
    orchestrator: "Orchestrator",
    executor: "Executor",
    coordinator: "Coordinator",
    technical_artist: t("技术美术", "Technical artist"),
    lookdev: t("视觉设计", "Lookdev"),
    modeler: t("建模", "Modeler"),
    engine_integrator: t("引擎集成", "Engine integration"),
    verifier: t("验证", "Verifier"),
  }[role];
}
export function notice(reason: string, t: Lang) {
  const key = reason.replace(/^Error: /, "");
  const errors: Record<string, string> = {
    studio_tool_expired: t("请求已结束或已处理。", "This request has expired or was already handled."),
    studio_tool_invalid: t("工作区工具参数无效。", "Invalid workspace tool parameters."),
    studio_tool_denied: t("工作区策略不允许此操作。", "Workspace policy blocked this action."),
    studio_tool_declined: t("已拒绝请求，本轮结束。", "Request declined. This turn has ended."),
    studio_tool_platform: t(
      "此平台仅支持读取、列出和查找。写入与验证命令需要 macOS。",
      "Read, list and search are available. Writes and verification commands require macOS.",
    ),
    studio_tool_sensitive: t("检测到敏感材料，已阻止发送。", "Sensitive content was blocked."),
    studio_tool_too_large: t("文件或修改范围太大。", "File or change is too large."),
    studio_tool_unavailable: t("找不到文件或工具不可用。", "File or tool unavailable."),
    studio_tool_changed: t("文件版本已变化，请重新检查。", "The file changed. Review the current version."),
    studio_tool_timeout: t("工作区操作超时。", "Workspace operation timed out."),
    studio_tool_unresolved: t(
      "上次操作未确认结束，请停止任务并检查工作区。命令保护最长保留 30 分钟。",
      "An action may be incomplete. Stop and check your workspace. A command lock can last up to 30 minutes.",
    ),
    studio_tool_failed: t("工作区操作失败。", "Workspace operation failed."),
    studio_tool_cancelled: t("已停止工作区操作。", "Workspace operation stopped."),
    studio_runtime_missing: t(
      "未找到客户端，请检查安装路径并重新检测。",
      "Client not found. Check its path and reconnect.",
    ),
    studio_model_unavailable: t(
      "模型不可用，请重新检测并选择模型。",
      "Model unavailable. Check connections and choose a model.",
    ),
    studio_binding_changed: t(
      "模型设置已变更，请重新确认后发送。",
      "Model settings changed. Review them before sending.",
    ),
    studio_runtime_signed_out: t("请先在官方客户端登录。", "Sign in to the official client first."),
    studio_runtime_quota: t(
      "额度不足或请求受限。请检查账户，恢复前不会重试。",
      "Quota or rate limit reached. Check the account before resuming.",
    ),
    studio_vision_required: t(
      "当前模型不支持图片。请移除参考图或选择视觉模型。",
      "Remove images or choose a vision model.",
    ),
    studio_busy: t("本会话有未结束的任务。请先完成或取消任务。", "Finish or cancel the current task first."),
    studio_runtime_timeout: t("等待客户端超时。请检查连接。", "Client timed out. Check your connection."),
    studio_runtime_offline: t("客户端已断开，请检查连接。", "Client disconnected. Check your connection."),
    studio_operation_failed: t(
      "请求失败，请检查项目与模型连接。",
      "Request failed. Check the project and model connection.",
    ),
    studio_call_limit: t("已达到本轮调用上限。", "Call limit reached."),
    studio_verification_failed: t(
      "成员返工后仍未通过检查，详见消息板。",
      "Verification failed after revision. See Board.",
    ),
    studio_empty_reply: t("模型没有返回文本。", "The model did not return text."),
    studio_external_permission_denied: t(
      "本次对话未授予工具执行权限。",
      "Tool execution is not authorized in this conversation.",
    ),
    studio_invalid_proposal: t("模型回复格式不符合当前任务要求。", "Invalid model response for this task."),
    studio_subscription_unconfirmed: t("无法确认订阅，已停止调用。", "Subscription unconfirmed. Request stopped."),
    studio_no_contributions: t("没有可汇总的成员结果。", "No worker results to summarize."),
    studio_invalid_request: t("请检查输入长度和附件。", "Check message length and attachments."),
    studio_project_changed: t("项目已变更，请重新打开。", "Project changed. Reopen it."),
    studio_room_unavailable: t("关联房间不可用，请检查房间状态。", "Linked room unavailable. Check its status."),
  };
  return Object.prototype.hasOwnProperty.call(errors, key) ? errors[key]! : key;
}

// A lost response must not charge the same confirmed turn twice on retry.
export async function dispatchTurn(
  request: Request,
  id: string,
  endpoint: "messages" | "tasks",
  body: object,
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> = sessionStorage,
) {
  const key = "studio-send." + id;
  const last = JSON.parse(storage.getItem(key) ?? "null");
  const serialized = JSON.stringify(body);
  const requestId = last?.body === serialized && last.endpoint === endpoint ? last.request : crypto.randomUUID();
  storage.setItem(key, JSON.stringify({ request: requestId, body: serialized, endpoint }));
  const task = await request<StudioTask>(id + "/" + endpoint, { ...body, request: requestId });
  storage.removeItem(key);
  return task;
}
