import { Popover } from "@base-ui/react/popover";
import {
  ArrowUp,
  Check,
  ChevronDown,
  Cpu,
  GitBranch,
  MessageSquare,
  Paperclip,
  RefreshCw,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Upload,
  Users,
  Wrench,
  Zap,
} from "lucide-react";
import { useState } from "react";
import type { StudioBinding, StudioConnection, StudioRole, StudioTurnMode } from "@socrates/core";
import type { Handshake } from "../transport";
import { Picture } from "./Art";
import { useStudioConnections } from "./connectionsStore";
import { notice, type Draft, type Lang, type Request } from "./model";
import { Quota } from "./Quota";
import { useStudioPreferences, type StudioToolPolicy } from "./toolPolicy";

interface Props {
  hs: Handshake;
  id: string;
  probeSessionId?: string;
  request: Request;
  nativeConnection?: StudioConnection;
  t: Lang;
  mode: StudioTurnMode;
  leadRole: StudioRole;
  lead?: StudioBinding;
  conversation: boolean;
  busy: boolean;
  running: boolean;
  canSend: boolean;
  limit: number;
  cap: (n: number) => void;
  draft: Draft;
  toolPolicy: StudioToolPolicy;
  onChangeToolPolicy: (policy: StudioToolPolicy) => void;
  onSelectLeadModel: (binding: StudioBinding) => Promise<void>;
  onEnsureProbeSession: () => Promise<string | undefined>;
  update: (patch: Partial<Draft>) => void;
  error: string;
  fail: (message: string) => void;
  submit: () => void;
  showSettings: () => void;
  attach: (file: File) => void;
  stop: () => void;
}

export function StudioComposer({
  hs,
  id,
  probeSessionId,
  request,
  nativeConnection,
  t,
  mode,
  leadRole,
  lead,
  conversation,
  busy,
  running,
  canSend,
  limit,
  cap,
  draft,
  toolPolicy,
  onChangeToolPolicy,
  onSelectLeadModel,
  onEnsureProbeSession,
  update,
  error,
  fail,
  submit,
  showSettings,
  attach,
  stop,
}: Props) {
  const { connections, probed, probing, error: probeError, probeAll } = useStudioConnections();
  const { confirmBeforeSend, setConfirmBeforeSend } = useStudioPreferences();
  const [modeOpen, setModeOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [toolOpen, setToolOpen] = useState(false);
  const [savingModel, setSavingModel] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const catalog = nativeConnection ? [nativeConnection, ...connections] : connections;

  const triggerProbe = async (force: boolean) => {
    const targetId = id || probeSessionId || (await onEnsureProbeSession());
    if (!targetId) return;
    try {
      await probeAll(targetId, request, force);
    } catch {
      // Error is stored on useStudioConnections and displayed inside the popover.
    }
  };

  const handleModelPopoverOpen = (next: boolean) => {
    setModelOpen(next);
    if (next && !probed && !probing) {
      const targetId = id || probeSessionId;
      if (targetId) void probeAll(targetId, request, false).catch(() => {});
    }
  };

  const pickModel = async (binding: StudioBinding) => {
    setSavingModel(true);
    try {
      await onSelectLeadModel(binding);
      setModelOpen(false);
    } catch (e) {
      fail(String(e));
    } finally {
      setSavingModel(false);
    }
  };

  const modeMeta: Record<StudioTurnMode, { label: string; desc: string; icon: typeof MessageSquare }> = {
    direct: {
      label: t("对话", "Direct"),
      desc: t("单主模型直接回复，最快最轻量", "Single model reply, fast and direct"),
      icon: MessageSquare,
    },
    orchestrator: {
      label: "Orchestrator",
      desc: t("主导规划 → 执行者处理 → 主导复核", "Lead plans, executor builds, lead reviews"),
      icon: GitBranch,
    },
    swarm: {
      label: "Swarm",
      desc: t("多成员并行协作，独立验收后汇总", "Parallel workers, verifier check and summary"),
      icon: Users,
    },
  };
  const ActiveModeIcon = modeMeta[mode].icon;

  const toolPolicyMeta: Record<
    StudioToolPolicy,
    { short: string; label: string; desc: string; pillClass: string; icon: typeof Wrench }
  > = {
    off: {
      short: t("工具：关", "Tools: Off"),
      label: t("关闭工作区工具", "Tools off"),
      desc: t("纯对话，不读取或修改项目文件", "Conversation only, no project access"),
      pillClass: "",
      icon: Wrench,
    },
    ask: {
      short: t("逐项确认", "Ask"),
      label: t("逐项确认（最安全）", "Ask every time"),
      desc: t("每次读取、写入或运行验证命令前都等待批准", "Confirm before every read, write or command"),
      pillClass: "st-pill--active",
      icon: ShieldCheck,
    },
    auto_read: {
      short: t("自动只读", "Auto Read"),
      label: t("自动只读 · 写入确认", "Auto-approve reads"),
      desc: t("自动批准读取/搜索/列目录，写入和命令仍需确认", "Auto-run read/search/list; confirm writes & checks"),
      pillClass: "st-pill--ok",
      icon: Sparkles,
    },
    auto: {
      short: t("自动执行", "Auto"),
      label: t("全自动执行（信任项目）", "Auto-approve all"),
      desc: t("自动批准本轮全部受控工作区工具，随时可点停止", "Auto-approve all scoped tools; stop anytime"),
      pillClass: "st-pill--warn",
      icon: Zap,
    },
  };
  const activeToolMeta = toolPolicyMeta[toolPolicy];
  const ActiveToolIcon = activeToolMeta.icon;

  const activeConnection = lead ? catalog.find((c) => c.runtime === lead.runtime) : undefined;
  const activeModelInfo = activeConnection?.models.find(
    (m) => lead && m.id === lead.model && m.agentId === lead.agentId,
  );

  const canAttach = conversation || !!id;

  return (
    <footer>
      {error && (
        <div className="st-banner-error" role="alert">
          <span>{notice(error, t)}</span>
          <button type="button" onClick={() => fail("")} aria-label={t("关闭", "Dismiss")}>
            ×
          </button>
        </div>
      )}
      <div
        className={`st-compose ${dragActive ? "is-drag-over" : ""}`}
        onDragOver={(e) => {
          if (busy || running || !canAttach) return;
          if (Array.from(e.dataTransfer.types).includes("Files")) {
            e.preventDefault();
            setDragActive(true);
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragActive(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          if (busy || running || !canAttach) return;
          const files = Array.from(e.dataTransfer.files);
          for (const file of files) attach(file);
        }}
      >
        {dragActive && (
          <div className="st-drop-hint">
            <Upload size={17} />
            <span>{t("松开以添加图片或文本文件", "Drop images or text files to attach")}</span>
          </div>
        )}
        <div className="st-chips">
          {draft.refs.map((r) => (
            <button
              type="button"
              key={r.id}
              title={r.name}
              onClick={() => update({ refs: draft.refs.filter((i) => i.id !== r.id) })}
            >
              <Picture hs={hs} path={id + "/images/" + r.id} alt={r.name} /> ×
            </button>
          ))}
          {conversation &&
            draft.documents?.map((doc, i) => (
              <button
                type="button"
                key={doc.name + i}
                onClick={() => update({ documents: draft.documents?.filter((_, n) => n !== i) })}
              >
                {doc.name} ×
              </button>
            ))}
          {!conversation &&
            draft.objects.map((o) => (
              <button
                type="button"
                key={o}
                onClick={() => update({ objects: draft.objects.filter((n) => n !== o) })}
              >
                {o} ×
              </button>
            ))}
        </div>
        <textarea data-conversation-draft
          aria-label={t("主对话", "Main conversation")}
          rows={2}
          readOnly={busy}
          onPaste={(e) => {
            const file = e.clipboardData.files[0];
            if (canAttach && file && !busy && !running) {
              e.preventDefault();
              attach(file);
            }
          }}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.nativeEvent.isComposing &&
              e.nativeEvent.keyCode !== 229 &&
              !e.shiftKey &&
              !e.altKey &&
              (conversation || e.metaKey || e.ctrlKey)
            ) {
              e.preventDefault();
              if (!e.repeat) submit();
            }
          }}
          value={draft.text}
          onChange={(e) => update({ text: e.target.value })}
          placeholder={
            conversation
              ? t("输入消息，Enter 发送 · Shift + Enter 换行", "Ask anything — Enter to send, Shift + Enter for newline")
              : t("描述要改动的画面与保持项（⌘/Ctrl + Enter 发送）…", "Describe scene edits & constraints (⌘/Ctrl + Enter)…")
          }
        />
        <div className="st-row st-tools">
          {canAttach && (
            <label
              className="st-add"
              title={
                conversation
                  ? id
                    ? t("添加图片或文本文件（支持拖放）", "Attach image or text file (or drop here)")
                    : t("添加文本文件（图片可在首轮后添加）", "Attach text files")
                  : t("添加参考图", "Add reference image")
              }
            >
              <Paperclip size={16} />
              <input
                type="file"
                aria-label={t("添加附件", "Attach file")}
                accept={
                  (id ? "image/png,image/jpeg,image/webp," : "") +
                  (conversation
                    ? ".md,.txt,.csv,.json,.ts,.tsx,.js,.jsx,.py,.rs,.cpp,.h,.cs,.css,.html,.yaml,.yml"
                    : "")
                }
                disabled={busy || running}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) attach(file);
                }}
              />
            </label>
          )}

          {/* Mode Picker Popover */}
          <Popover.Root open={modeOpen} onOpenChange={setModeOpen}>
            <Popover.Trigger
              type="button"
              className={`st-pill ${mode !== "direct" ? "st-pill--active" : ""}`}
              disabled={running || busy}
              aria-label={t("协作模式", "Mode")}
            >
              <ActiveModeIcon size={14} />
              <span>{modeMeta[mode].label}</span>
              <ChevronDown size={13} className="st-pill__chevron" />
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Positioner side="top" align="start" sideOffset={8} className="wb-popover-pos">
                <Popover.Popup className="wb-popover">
                  <div className="wb-popover__head">
                    <span className="wb-popover__title">{t("协作方式", "Collaboration mode")}</span>
                  </div>
                  {(conversation ? (["direct", "orchestrator", "swarm"] as const) : (["orchestrator", "swarm"] as const)).map(
                    (item) => {
                      const meta = modeMeta[item];
                      const Icon = meta.icon;
                      const selected = mode === item;
                      return (
                        <button
                          key={item}
                          type="button"
                          className="wb-popover__item"
                          role="menuitemradio"
                          aria-checked={selected}
                          onClick={() => {
                            if (conversation) update({ conversationMode: item });
                            else if (item !== "direct") update({ mode: item });
                            fail("");
                            setModeOpen(false);
                          }}
                        >
                          <span className="wb-popover__item-icon">
                            <Icon size={15} />
                          </span>
                          <span className="wb-popover__item-body">
                            <span className="wb-popover__item-label">{meta.label}</span>
                            <span className="wb-popover__item-desc">{meta.desc}</span>
                          </span>
                          {selected && <Check size={15} className="wb-popover__check" />}
                        </button>
                      );
                    },
                  )}
                  <div className="wb-popover__sep" />
                  <button
                    type="button"
                    className="wb-popover__item"
                    role="menuitemcheckbox"
                    aria-checked={confirmBeforeSend}
                    onClick={() => setConfirmBeforeSend(!confirmBeforeSend)}
                  >
                    <span className="wb-popover__item-icon">
                      <ShieldAlert size={14} />
                    </span>
                    <span className="wb-popover__item-body">
                      <span className="wb-popover__item-label">{t("发送前二次确认", "Confirm before sending")}</span>
                      <span className="wb-popover__item-desc">
                        {confirmBeforeSend
                          ? t("开启：每次发送前展示角色与费用提示", "On: review recipients before every turn")
                          : t("关闭：按 Enter 直接发送（推荐）", "Off: Enter sends immediately")}
                      </span>
                    </span>
                    {confirmBeforeSend && <Check size={15} className="wb-popover__check" />}
                  </button>
                </Popover.Popup>
              </Popover.Positioner>
            </Popover.Portal>
          </Popover.Root>

          {/* Inline Model Picker Popover */}
          <Popover.Root open={modelOpen} onOpenChange={handleModelPopoverOpen}>
            <Popover.Trigger
              type="button"
              className="st-pill st-model-button"
              disabled={busy}
              aria-label={t("模型", "Models")}
              title={lead ? lead.runtime + " / " + lead.model : t("选择模型", "Choose model")}
            >
              <Cpu size={14} />
              <span>{lead?.model ?? t("选择模型", "Choose model")}</span>
              {lead?.effort && <small className="wb-badge">{lead.effort}</small>}
              <ChevronDown size={13} className="st-pill__chevron" />
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Positioner side="top" align="start" sideOffset={8} className="wb-popover-pos">
                <Popover.Popup className="wb-popover" style={{ minWidth: 290 }}>
                  <div className="wb-popover__head">
                    <span className="wb-popover__title">
                      {mode === "direct"
                        ? t("主模型", "Model")
                        : mode === "swarm"
                          ? t("Coordinator 主导模型", "Coordinator model")
                          : t("Orchestrator 主导模型", "Orchestrator model")}
                    </span>
                    <button
                      type="button"
                      className="wb-popover__pill-btn wb-popover__pill-btn--accent"
                      disabled={probing || savingModel}
                      onClick={() => void triggerProbe(true)}
                    >
                      <RefreshCw size={12} className={probing ? "animate-spin" : ""} />
                      {probing ? t("检测中…", "Checking…") : t("检测本机连接", "Refresh")}
                    </button>
                  </div>

                  {probeError && <div className="wb-popover__empty">{notice(probeError, t)}</div>}

                  {lead && activeModelInfo && activeModelInfo.efforts.length > 0 && (
                    <div style={{ padding: "4px 6px 6px" }}>
                      <div className="wb-popover__section" style={{ paddingLeft: 2 }}>
                        {t("推理强度", "Reasoning effort")}
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4 }}>
                        <button
                          type="button"
                          disabled={savingModel}
                          className={`wb-popover__pill-btn ${!lead.effort ? "wb-popover__pill-btn--accent" : ""}`}
                          style={!lead.effort ? { background: "var(--tint)" } : undefined}
                          onClick={() => void pickModel({ ...lead, effort: undefined })}
                        >
                          {t("默认", "Default")}
                        </button>
                        {activeModelInfo.efforts.map((effort) => (
                          <button
                            key={effort}
                            type="button"
                            disabled={savingModel}
                            className={`wb-popover__pill-btn ${lead.effort === effort ? "wb-popover__pill-btn--accent" : ""}`}
                            style={lead.effort === effort ? { background: "var(--tint)" } : undefined}
                            onClick={() => void pickModel({ ...lead, effort })}
                          >
                            {effort}
                          </button>
                        ))}
                      </div>
                      <div className="wb-popover__sep" />
                    </div>
                  )}

                  {catalog.filter((c) => c.models.length > 0).length === 0 ? (
                    <div className="wb-popover__empty">
                      {probing
                        ? t("正在检测本机 Codex / Antigravity…", "Checking local Codex / Antigravity…")
                        : t(
                            "暂无可选模型，请点击上方「检测本机连接」或配置 Native 房间。",
                            "No models loaded yet. Click Refresh or link a Native room.",
                          )}
                    </div>
                  ) : (
                    catalog
                      .filter((c) => c.models.length > 0)
                      .map((conn) => (
                        <div key={conn.runtime}>
                          <div className="wb-popover__section">
                            {conn.runtime === "native_ai_sdk"
                              ? "Native"
                              : conn.runtime === "codex"
                                ? "Codex"
                                : "Antigravity"}
                            {" · "}
                            {conn.models.length}
                          </div>
                          {conn.models.map((item) => {
                            const selected =
                              lead?.runtime === conn.runtime &&
                              lead.model === item.id &&
                              lead.agentId === item.agentId;
                            return (
                              <button
                                key={conn.runtime + ":" + item.id + ":" + (item.agentId ?? "")}
                                type="button"
                                className="wb-popover__item"
                                role="menuitemradio"
                                aria-checked={selected}
                                disabled={savingModel}
                                onClick={() =>
                                  void pickModel({
                                    runtime: conn.runtime,
                                    model: item.id,
                                    agentId: item.agentId,
                                    subscriptionOnly:
                                      conn.runtime !== "native_ai_sdk" && lead?.subscriptionOnly ? true : undefined,
                                  })
                                }
                              >
                                <span className="wb-popover__item-body">
                                  <span className="wb-popover__item-label">
                                    <span>{item.label || item.id}</span>
                                    {item.vision && <span className="wb-badge">Vision</span>}
                                  </span>
                                  {item.label && item.label !== item.id && (
                                    <span className="wb-popover__item-desc">{item.id}</span>
                                  )}
                                </span>
                                {selected && <Check size={15} className="wb-popover__check" />}
                              </button>
                            );
                          })}
                        </div>
                      ))
                  )}

                  <div className="wb-popover__footer">
                    <span className="wb-popover__item-desc" style={{ paddingLeft: 4 }}>
                      {leadRole}
                    </span>
                    <button
                      type="button"
                      className="wb-popover__pill-btn wb-popover__pill-btn--accent"
                      onClick={() => {
                        setModelOpen(false);
                        showSettings();
                      }}
                    >
                      <Settings2 size={13} />
                      {t("全部角色与高级设置", "All roles & settings")}
                    </button>
                  </div>
                </Popover.Popup>
              </Popover.Positioner>
            </Popover.Portal>
          </Popover.Root>

          <Quota {...{ hs, id, lead, t, running }} />

          {/* Inline Tool Approval Policy Popover (works even mid-run!) */}
          {conversation && (
            <Popover.Root open={toolOpen} onOpenChange={setToolOpen}>
              <Popover.Trigger
                type="button"
                className={`st-pill st-tool-toggle ${activeToolMeta.pillClass}`}
                aria-label={t("工作区工具策略", "Workspace tool policy")}
                title={activeToolMeta.label}
                disabled={busy}
              >
                <ActiveToolIcon size={14} />
                <span>{activeToolMeta.short}</span>
                <ChevronDown size={13} className="st-pill__chevron" />
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Positioner side="top" align="start" sideOffset={8} className="wb-popover-pos">
                  <Popover.Popup className="wb-popover" style={{ minWidth: 280 }}>
                    <div className="wb-popover__head">
                      <span className="wb-popover__title">{t("工作区工具与审批策略", "Tool approval policy")}</span>
                    </div>
                    {(["off", "ask", "auto_read", "auto"] as const).map((policy) => {
                      const meta = toolPolicyMeta[policy];
                      const Icon = meta.icon;
                      const selected = toolPolicy === policy;
                      const disabledWhileRunning = running && (policy === "off" || toolPolicy === "off");
                      return (
                        <button
                          key={policy}
                          type="button"
                          className="wb-popover__item"
                          role="menuitemradio"
                          aria-checked={selected}
                          disabled={disabledWhileRunning}
                          onClick={() => {
                            onChangeToolPolicy(policy);
                            setToolOpen(false);
                          }}
                        >
                          <span className="wb-popover__item-icon">
                            <Icon size={15} />
                          </span>
                          <span className="wb-popover__item-body">
                            <span className="wb-popover__item-label">{meta.label}</span>
                            <span className="wb-popover__item-desc">{meta.desc}</span>
                          </span>
                          {selected && <Check size={15} className="wb-popover__check" />}
                        </button>
                      );
                    })}
                  </Popover.Popup>
                </Popover.Positioner>
              </Popover.Portal>
            </Popover.Root>
          )}

          {!running && !conversation && (
            <select
              aria-label={t("返工上限", "Revision limit")}
              value={limit}
              onChange={(e) => cap(Number(e.target.value))}
            >
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {t("返工", "Retries")} {n}
                </option>
              ))}
            </select>
          )}

          {running && conversation ? (
            <button type="button" className="st-stop" disabled={busy} onClick={stop}>
              <Square size={12} fill="currentColor" />
              {t("停止", "Stop")}
            </button>
          ) : (
            <button
              type="button"
              className="primary st-send"
              aria-label={running ? t("追加要求", "Follow up") : t("发送", "Send")}
              title={running ? t("追加要求", "Follow up") : t("发送 (Enter)", "Send (Enter)")}
              disabled={!canSend}
              onClick={submit}
            >
              {running && t("追加要求", "Follow up")}
              <ArrowUp size={17} />
            </button>
          )}
        </div>
      </div>
    </footer>
  );
}
