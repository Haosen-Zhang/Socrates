import { Quota } from "./Quota";
import { ArrowUp, Paperclip, Settings2, Wrench } from "lucide-react";
import type { StudioBinding, StudioTurnMode } from "@socrates/core";
import type { Handshake } from "../transport";
import { Picture } from "./Art";
import { notice, type Draft, type Lang } from "./model";

interface Props {
  hs: Handshake;
  id: string;
  t: Lang;
  mode: StudioTurnMode;
  lead?: StudioBinding;
  conversation: boolean;
  busy: boolean;
  running: boolean;
  canSend: boolean;
  limit: number;
  cap: (n: number) => void;
  draft: Draft;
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
  t,
  mode,
  lead,
  conversation,
  busy,
  running,
  canSend,
  limit,
  cap,
  draft,
  update,
  error,
  fail,
  submit,
  showSettings,
  attach,
  stop,
}: Props) {
  return (
    <footer>
      {error && (
        <p role="alert" onClick={() => fail("")}>
          {notice(error, t)}
        </p>
      )}
      {busy && <p role="status">{t("处理中…", "Working…")}</p>}
      <div className="st-compose">
        <div className="st-chips">
          {draft.refs.map((r) => (
            <button key={r.id} title={r.name} onClick={() => update({ refs: draft.refs.filter((i) => i.id !== r.id) })}>
              <Picture hs={hs} path={id + "/images/" + r.id} alt={r.name} /> ×
            </button>
          ))}
          {conversation &&
            draft.documents?.map((doc, i) => (
              <button key={i} onClick={() => update({ documents: draft.documents?.filter((_, n) => n !== i) })}>
                {doc.name} ×
              </button>
            ))}
          {!conversation &&
            draft.objects.map((o) => (
              <button key={o} onClick={() => update({ objects: draft.objects.filter((n) => n !== o) })}>
                {o} ×
              </button>
            ))}
        </div>
        <textarea
          aria-label={t("主对话", "Main conversation")}
          rows={2}
          readOnly={busy}
          onPaste={(e) => {
            const file = e.clipboardData.files[0];
            if (id && file && !busy && !running) {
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
              ? t("输入消息，Shift + Enter 换行", "Ask anything, Shift + Enter for a new line")
              : t("描述要改动的画面与保持项…", "Describe what should change and what to preserve…")
          }
        />
        {conversation && draft.workspaceTools && !running && (
          <div className="st-tool-info">
            {t(
              "工具逐项审批 · 读取、查找、列出目录，macOS 还支持写入与验证命令",
              "Ask before each action · Read, search and list files. Write and run checks on macOS.",
            )}
          </div>
        )}
        <div className="st-row st-tools">
          {id && (
            <label
              className="st-add"
              title={
                conversation
                  ? t("添加图片或文本文件", "Attach an image or text file")
                  : t("添加参考图", "Add reference")
              }
            >
              <Paperclip size={17} />
              <input
                type="file"
                aria-label={t("添加附件", "Attach file")}
                accept={
                  "image/png,image/jpeg,image/webp" +
                  (conversation
                    ? ",.md,.txt,.csv,.json,.ts,.tsx,.js,.jsx,.py,.rs,.cpp,.h,.cs,.css,.html,.yaml,.yml"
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
          <select
            disabled={running || busy}
            aria-label="Mode"
            value={mode}
            onChange={(e) => {
              const value = e.target.value as StudioTurnMode;
              if (conversation) update({ conversationMode: value });
              else if (value !== "direct") update({ mode: value });
              fail("");
            }}
          >
            {conversation && <option value="direct">{t("对话", "Direct")}</option>}
            <option value="orchestrator">Orchestrator</option>
            <option value="swarm">Swarm</option>
          </select>
          <button
            className="st-model-button"
            disabled={busy}
            aria-label={t("模型", "Models")}
            title={lead ? lead.runtime + " / " + lead.model : t("选择模型", "Choose model")}
            onClick={showSettings}
          >
            <Settings2 size={15} /> <span>{lead?.model ?? t("选择模型", "Choose model")}</span>
          </button>
          <Quota {...{ hs, id, lead, t, running }} />
          {conversation && (
            <button
              type="button"
              className="st-tool-toggle"
              aria-label={t("工作区工具", "Workspace tools")}
              disabled={running || busy}
              title={t("工作区工具 · 逐项审批", "Workspace tools · Ask before each action")}
              aria-pressed={!!draft.workspaceTools}
              onClick={() => update({ workspaceTools: !draft.workspaceTools })}
            >
              <Wrench size={15} />
              <span>{t("工具", "Tools")}</span>
            </button>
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
            <button className="st-stop" disabled={busy} onClick={stop}>
              {t("停止", "Stop")}
            </button>
          ) : (
            <button
              className="primary st-send"
              aria-label={running ? t("追加要求", "Follow up") : t("发送", "Send")}
              title={running ? t("追加要求", "Follow up") : t("发送", "Send")}
              disabled={!canSend}
              onClick={submit}
            >
              {running && t("追加要求", "Follow up")}
              <ArrowUp size={18} />
            </button>
          )}
        </div>
      </div>
    </footer>
  );
}
