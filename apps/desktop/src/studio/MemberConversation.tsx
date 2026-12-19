import { useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  LoaderCircle,
  LockKeyhole,
  MessageCircle,
  Wrench,
} from "lucide-react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { AGENT_AVATARS, type StudioTask, type BoardEvent, type StudioRole, type Speaker } from "@socrates/core";
import AgentAvatar from "../AgentAvatar";
import { copyText } from "../clipboard";
import { ConfirmationDialog } from "../foundation";
import { MD_COMPONENTS } from "../markdownLink";
import { useTransientFlag } from "../useTransientFlag";
import { activityLabel, memberAccess, memberEvents, memberStatus } from "./member";
import { modelName, notice, type Lang, type Request } from "./model";
import { useStudioPreferences } from "./toolPolicy";
import "./member.css";

const avatars: Record<StudioRole, number> = {
  coordinator: 0,
  lookdev: 1,
  technical_artist: 3,
  verifier: 2,
  modeler: 4,
  engine_integrator: 5,
  orchestrator: 0,
  executor: 1,
};
export function MemberAvatar({ role, t, size = 32 }: { role: StudioRole; t: Lang; size?: number }) {
  return <AgentAvatar label={modelName(role, t)} size={size} src={AGENT_AVATARS[avatars[role]]} lively={false} />;
}

const markdown = { ...MD_COMPONENTS, img: ({ alt }: { alt?: string }) => <span>{alt}</span> };
function Entry({ event: e, t, output }: { event: BoardEvent; t: Lang; output?: string }) {
  const [copied, markCopied] = useTransientFlag(1500);
  const [error, fail] = useState(false);
  const display = (s: Speaker) => (s === "user" ? t("你", "You") : s === "host" ? "Socrates" : modelName(s, t));
  const text = e.text;
  if (e.private && e.author === "user") return <div className="st-question">{text}</div>;
  const icon = e.kind.startsWith("tool_") ? (
    <Wrench size={15} />
  ) : e.kind === "pass" ? (
    <CheckCircle2 size={15} />
  ) : e.private ? (
    <LockKeyhole size={15} />
  ) : (
    <MessageCircle size={15} />
  );
  const title = e.kind === "assignment" ? t("来自 @", "Message from @") + e.author : activityLabel(e.kind, t);
  const time = new Date(e.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return (
    <details
      className="st-member-entry"
      open={["assignment", "direct", "reply", "handoff", "answer", "tool_error"].includes(e.kind)}
    >
      <summary>
        {icon}
        <span>{title}</span>
        <ChevronDown size={14} />
        <time dateTime={e.at}>{time}</time>
      </summary>
      <div className="st-member-detail">
        <small>
          #{e.seq} · {display(e.author)} → {e.recipients.map(display).join(", ")}
          {e.usage?.total != null && " · " + e.usage.total + " tokens"}
        </small>
        <div className="st-answer md-body">
          <Markdown components={markdown} remarkPlugins={[remarkGfm]}>
            {text}
          </Markdown>
        </div>
        {output && <pre>{output}</pre>}
        <button
          type="button"
          aria-label={t("复制消息", "Copy message")}
          title={t("复制消息", "Copy message")}
          onClick={async () => {
            const ok = await copyText(text);
            if (ok) {
              fail(false);
              markCopied();
            } else {
              fail(true);
            }
          }}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
          {error && t("请手动复制", "Select text to copy")}
        </button>
      </div>
    </details>
  );
}

interface Props {
  task: StudioTask;
  role: StudioRole;
  events: BoardEvent[];
  t: Lang;
  request: Request;
  refresh: (id?: string) => Promise<void>;
  back: () => void;
}
export function MemberConversation({ task, role, events, t, request, refresh, back }: Props) {
  const key = "team." + task.id + "." + role + ".";
  const binding = task.roles[role]!;
  const name = modelName(role, t);
  const access = memberAccess(task, role);
  const messages = memberEvents(task, events, role);
  const { confirmBeforeSend } = useStudioPreferences();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [text, edit] = useState(() => sessionStorage.getItem(key + "draft") ?? "");
  const [error, fail] = useState("");
  const [pending, wait] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const lock = useRef(false);
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    const saved = sessionStorage.getItem(key + "scroll");
    if (saved !== null) {
      el.scrollTop = Number(saved);
      follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
    }
    const cursor = sessionStorage.getItem(key + "cursor");
    if (cursor !== null && input.current) {
      input.current.focus({ preventScroll: true });
      input.current.setSelectionRange(Number(cursor), Number(cursor));
    }
  }, [key]);
  useLayoutEffect(() => {
    const el = panel.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [messages.length, pending]);
  const status = {
    ended: t(
      "这位成员已结束工作。可以查看记录，无法继续发消息。",
      "This member has finished. Their conversation is read-only.",
    ),
    paused: t("协作已暂停，恢复后可继续。", "Collaboration is paused. Resume to continue."),
    main: t("请返回主对话与协调员交流。", "Return to the main conversation to talk to the coordinator."),
    waiting: t("等待成员开始工作。", "Waiting for the member to start."),
    busy: t("当前并发已满。等待空闲后再发送。", "All slots are busy. Wait for a free slot."),
    unassigned: t("这位成员尚未收到任务。", "This member has no assignment yet."),
    limit: t("已达到本轮调用上限。", "This turn has reached its call limit."),
    open: "",
  }[access];
  async function executeSend() {
    if (lock.current || access !== "open" || !text.trim()) return;
    lock.current = true;
    wait(true);
    fail("");
    follow.current = true;
    const storageKey = key + "pending";
    try {
      const last = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
      const token = last?.text === text ? last.token : crypto.randomUUID();
      sessionStorage.setItem(storageKey, JSON.stringify({ text, token }));
      await request(task.session + "/tasks/" + task.id + "/direct", { role, text, request: token, confirm: true });
      if (sessionStorage.getItem(key + "draft") === text) sessionStorage.removeItem(key + "draft");
      sessionStorage.removeItem(storageKey);
      edit("");
    } catch (e) {
      const reason = String(e);
      if (reason.includes("studio_private_unconfirmed"))
        fail(
          t(
            "此前的请求尚无可确认的回复。已阻止重复调用。",
            "No confirmed reply to the previous request. A duplicate call was blocked.",
          ),
        );
      else if (reason.includes("studio_member_busy"))
        fail(t("成员正忙，请稍后再试。", "The member is busy. Try again later."));
      else if (reason.includes("studio_member_idle")) fail(t("该成员已停止工作。", "This member has stopped working."));
      else fail(notice(reason, t));
    } finally {
      try {
        await refresh(task.id);
      } catch (e) {
        fail(notice(String(e), t));
      }
      lock.current = false;
      wait(false);
    }
  }
  function send() {
    if (lock.current || access !== "open" || !text.trim()) return;
    if (confirmBeforeSend) {
      setConfirmOpen(true);
      return;
    }
    void executeSend();
  }
  return (
    <>
      <div
        className="st-talk st-member-thread"
        ref={panel}
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
          sessionStorage.setItem(key + "scroll", String(el.scrollTop));
        }}
      >
        <div className="st-member-top">
          <button className="st-member-back" onClick={back}>
            <ArrowLeft size={16} />
            {t("主对话", "Main conversation")}
          </button>
          <span aria-hidden="true">/</span>
          <MemberAvatar role={role} t={t} size={25} />
          <strong>{name}</strong>
          <small>{memberStatus(task, role, t)}</small>
        </div>
        <div className="st-member-log st-turn" role="log" aria-label={name}>
          <small>
            {binding.runtime} · {binding.model}
          </small>
          {!messages.length && <p>{t("尚无活动", "No activity yet")}</p>}
          {messages.map((e) => (
            <Entry
              key={e.eventKey}
              event={e}
              t={t}
              output={
                e.kind === "tool_result"
                  ? task.toolSteps?.find((s) => s.id === e.replyTo && s.role === role)?.output
                  : undefined
              }
            />
          ))}
          {pending && (
            <div role="status" className="st-row">
              <LoaderCircle size={16} />
              {t("正在等待成员回复…", "Waiting for reply…")}
            </div>
          )}
        </div>
      </div>
      <footer className="st-member-footer">
        {task.toolSteps?.some((s) => s.status === "pending") && (
          <button onClick={back}>
            <Wrench size={15} />
            {t("返回主对话处理工具请求", "Review tool requests in main conversation")}
            <ChevronDown size={14} />
          </button>
        )}
        {error && <p role="alert">{error}</p>}
        {status ? (
          <div role="status" className="st-member-readonly">
            <LockKeyhole size={16} />
            {status}
          </div>
        ) : (
          <form
            className="st-compose"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <textarea data-conversation-draft
              ref={input}
              maxLength={3000}
              readOnly={pending}
              aria-label="Private"
              placeholder={t("私信 ", "Message ") + name}
              value={text}
              onChange={(e) => {
                edit(e.target.value);
                sessionStorage.setItem(key + "draft", e.target.value);
              }}
              onSelect={(e) => sessionStorage.setItem(key + "cursor", String(e.currentTarget.selectionStart))}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.nativeEvent.isComposing &&
                  e.nativeEvent.keyCode !== 229 &&
                  !e.shiftKey &&
                  !e.altKey
                ) {
                  e.preventDefault();
                  if (!e.repeat) void send();
                }
              }}
            />
            <div className="st-row st-tools">
              <LockKeyhole size={14} />
              <small>{t("仅此成员可见，不改变公共目标", "Private, no change to the shared goal")}</small>
              <button
                className="primary st-send"
                aria-label={t("发送私聊", "Send privately")}
                disabled={!text.trim() || pending}
              >
                <ArrowUp size={18} />
              </button>
            </div>
          </form>
        )}
      </footer>
      <ConfirmationDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t("私信 " + name, "Message " + name)}
        description={
          binding.runtime +
          " / " +
          binding.model +
          " · " +
          t(
            "这次私聊仅发给该成员，单独调用一次模型，可能消耗订阅或 API 额度。",
            "This separate model call goes only to this member and may consume subscription or API credits.",
          )
        }
        confirmLabel={t("发送私聊", "Send privately")}
        cancelLabel={t("取消", "Cancel")}
        pending={pending}
        onConfirm={() => {
          setConfirmOpen(false);
          void executeSend();
        }}
      />
    </>
  );
}
