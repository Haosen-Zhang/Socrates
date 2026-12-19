import { ArrowDown, ArrowUpRight, Check, Copy, LoaderCircle, RotateCcw } from "lucide-react";
import { memo, useLayoutEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { DialogueTurn, StudioRole, StudioTask } from "@socrates/core";
import { copyText } from "../clipboard";
import { MD_COMPONENTS } from "../markdownLink";
import { useTransientFlag } from "../useTransientFlag";
import { MemberAvatar } from "./MemberConversation";
import { modelName, notice, type Lang } from "./model";
import { active, Summary } from "./Runs";
import { ToolActivity, type ToolProps } from "./ToolActivity";
import { stepApprovalKey } from "./toolPolicy";

const safeMarkdown = { ...MD_COMPONENTS, img: ({ alt }: { alt?: string }) => <span>{alt}</span> };
const Answer = memo(function Answer({ text }: { text: string }) {
  return (
    <div className="md-body st-answer">
      <Markdown components={safeMarkdown} remarkPlugins={[remarkGfm]}>
        {text}
      </Markdown>
    </div>
  );
});

function CopyReply({ text, t }: { text: string; t: Lang }) {
  const [copied, markCopied] = useTransientFlag(1600);
  const [error, fail] = useState(false);
  return (
    <button
      type="button"
      aria-label={t("复制回复", "Copy reply")}
      title={t("复制回复", "Copy reply")}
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
      {copied ? <Check size={13} /> : <Copy size={13} />}
      <span>{error ? t("请手动复制", "Select to copy") : copied ? t("已复制", "Copied") : t("复制", "Copy")}</span>
    </button>
  );
}

function progress(task: StudioTask, t: Lang) {
  if (task.status === "paused") return t("已暂停", "Paused");
  if (task.status === "interrupted") return t("上次运行中断，未自动重试", "Interrupted. No automatic retry.");
  if (task.status === "cancelled") return t("已停止", "Stopped");
  if (task.phase === "brief") return t("正在规划…", "Planning…");
  if (task.phase === "workers") return t("成员协作中…", "Workers active…");
  if (task.phase === "execute") return t("执行者处理中…", "Executor working…");
  return t("正在思考与回复…", "Responding…");
}

type Props = ToolProps & {
  openWorker: (task: StudioTask, role: StudioRole) => void;
  list: StudioTask[];
  inherited?: DialogueTurn[];
  t: Lang;
  partial: string;
  busy: boolean;
  send: (action: string) => void;
  restore: (task: StudioTask) => void;
  inspect: (id: string) => void;
  autoApprovingKeys?: ReadonlySet<string>;
};

export function Conversation({
  list,
  inherited,
  t,
  partial,
  busy,
  send,
  restore,
  inspect,
  openWorker,
  request,
  project,
  refresh,
  toolPolicy,
  onChangeToolPolicy,
  autoApprovingKeys,
}: Props) {
  const end = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const [away, setAway] = useState(false);
  const current = list[0];

  useLayoutEffect(() => {
    const container = end.current?.closest(".st-talk");
    if (!container) return;
    follow.current = true;
    setAway(false);
    const track = () => {
      const nearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 96;
      follow.current = nearBottom;
      setAway(!nearBottom && container.scrollHeight - container.clientHeight > 160);
    };
    container.addEventListener("scroll", track, { passive: true });
    return () => container.removeEventListener("scroll", track);
  }, [current?.id]);

  useLayoutEffect(() => {
    const container = end.current?.closest(".st-talk");
    if (container && follow.current) container.scrollTop = container.scrollHeight;
  }, [list, partial]);

  const jumpToBottom = () => {
    const container = end.current?.closest(".st-talk");
    if (!container) return;
    follow.current = true;
    setAway(false);
    container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
  };

  return (
    <div className="st-conversation" role="log" aria-label={t("对话记录", "Conversation history")}>
      {!!inherited?.length && <div className="sc-inherited">
        {inherited.map((turn,i)=><article className="st-turn" key={i}>
          <div className="st-question">{turn.user}</div>
          {turn.assistant && <Answer text={turn.assistant}/>}
        </article>)}
        <div className="sc-history-separator">{t("以上为继承的对话记录","Inherited conversation")}</div>
      </div>}
      {list
        .slice()
        .reverse()
        .map((turn) => {
          const lead = turn.roles[turn.mode === "swarm" ? "coordinator" : "orchestrator"];
          const running = active(turn);
          const text = turn.review;
          const inFlight = turn.id === current?.id && turn.status === "running" ? partial : "";
          const hasPendingOrRunningTools = turn.toolSteps?.some((s) => s.status === "pending" || s.status === "running");
          return (
            <article key={turn.id} className="st-turn">
              <div className="st-question">
                {turn.goal}
                {turn.documents?.map((d, i) => (
                  <small key={i}>{d.name}</small>
                ))}
                {!!turn.refs?.length && (
                  <small>
                    {t("参考图", "References")} × {turn.refs.length}
                  </small>
                )}
              </div>
              <div className="st-author">
                <i aria-hidden="true" className={running ? "is-live" : ""} />
                <span>
                  {turn.mode === "swarm" ? "Coordinator" : turn.mode === "direct" ? lead?.model : "Orchestrator"}
                </span>
                <small>
                  {lead?.runtime}
                  {turn.mode !== "direct" && " · " + lead?.model}
                </small>
                <button type="button" onClick={() => inspect(turn.id)}>
                  {turn.mode === "swarm" ? "Swarm" : t("记录", "Activity")} <ArrowUpRight size={13} />
                </button>
              </div>
              {turn.mode === "swarm" && turn.lines?.length ? (
                <div className="st-workers">
                  {turn.lines.map((line) => (
                    <button
                      type="button"
                      key={line.role}
                      onClick={() => openWorker(turn, line.role)}
                      disabled={!!current && active(current) && current.id !== turn.id}
                    >
                      <MemberAvatar role={line.role} t={t} size={19} />
                      {modelName(line.role, t)}
                      <ArrowUpRight size={12} />
                    </button>
                  ))}
                </div>
              ) : null}
              {turn.toolSteps?.map((step) => (
                <ToolActivity
                  key={step.id}
                  {...{ turn, step, t, request, project, refresh, toolPolicy, onChangeToolPolicy }}
                  autoApproving={!!autoApprovingKeys?.has(stepApprovalKey(turn.id, turn.epoch, step.id))}
                />
              ))}
              {text ? (
                <>
                  <Answer text={text} />
                  <div className="st-turn-actions">
                    <CopyReply t={t} text={text} />
                    <button type="button" disabled={busy} onClick={() => restore(turn)}>
                      <RotateCcw size={13} />
                      <span>{t("复用提问", "Reuse prompt")}</span>
                    </button>
                  </div>
                </>
              ) : turn.error ? (
                <p role="alert">{notice(turn.error, t)}</p>
              ) : hasPendingOrRunningTools ? null : inFlight ? (
                <div className="st-streaming">{inFlight}</div>
              ) : (
                <div className="st-status-pill" role="status">
                  {turn.status === "running" && <LoaderCircle size={13} />}
                  <span>{progress(turn, t)}</span>
                </div>
              )}
              {running ? (
                <Summary task={turn} {...{ t, busy, send }} />
              ) : (
                !text && (
                  <div className="st-turn-actions" style={{ opacity: 1 }}>
                    <button type="button" disabled={busy} onClick={() => restore(turn)}>
                      <RotateCcw size={13} />
                      <span>{t("放回输入框", "Restore draft")}</span>
                    </button>
                  </div>
                )
              )}
            </article>
          );
        })}
      <div ref={end} />
      {away && (
        <div style={{ position: "sticky", bottom: 6, display: "flex", justifyContent: "center", pointerEvents: "none" }}>
          <button
            type="button"
            className="st-scroll-bottom"
            style={{ position: "static", transform: "none", pointerEvents: "auto" }}
            onClick={jumpToBottom}
          >
            <ArrowDown size={13} />
            {t("回到底部", "Jump to latest")}
          </button>
        </div>
      )}
    </div>
  );
}
