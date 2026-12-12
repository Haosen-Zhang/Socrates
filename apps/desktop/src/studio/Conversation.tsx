import { ToolActivity, type ToolProps } from "./ToolActivity";
import { MemberAvatar } from "./MemberConversation";
import { modelName } from "./model";
import { memo, useLayoutEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowUpRight, Check, Copy, RotateCcw } from "lucide-react";
import type { StudioTask, StudioRole } from "@socrates/core";
import { MD_COMPONENTS } from "../markdownLink";
import { type Lang, notice } from "./model";
import { active, Summary } from "./Runs";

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
  const [ok, set] = useState(false);
  const [error, fail] = useState(false);
  return (
    <button
      aria-label={t("复制回复", "Copy reply")}
      title={t("复制回复", "Copy reply")}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          set(true);
          fail(false);
          setTimeout(() => set(false), 1600);
        } catch {
          fail(true);
        }
      }}
    >
      {ok ? <Check size={14} /> : <Copy size={14} />}
      {error ? t("请手动复制", "Select text to copy") : ""}
    </button>
  );
}

function progress(task: StudioTask, t: Lang) {
  if (task.status === "paused") return t("已暂停", "Paused");
  if (task.status === "interrupted") return t("上次运行中断，未自动重试", "Interrupted. No automatic retry.");
  if (task.status === "cancelled") return t("已停止", "Stopped");
  if (task.phase === "brief") return t("正在规划", "Planning");
  if (task.phase === "workers") return t("成员协作中", "Workers active");
  if (task.phase === "execute") return t("执行者正在处理", "Executor working");
  return t("正在回复", "Responding");
}
type Props = ToolProps & {
  openWorker: (task: StudioTask, role: StudioRole) => void;
  list: StudioTask[];
  t: Lang;
  partial: string;
  busy: boolean;
  send: (action: string) => void;
  restore: (task: StudioTask) => void;
  inspect: (id: string) => void;
};
export function Conversation({
  list,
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
}: Props) {
  const end = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const current = list[0];
  useLayoutEffect(() => {
    const container = end.current?.closest(".st-talk");
    if (!container) return;
    follow.current = true;
    const track = () => {
      follow.current = container.scrollHeight - container.scrollTop - container.clientHeight < 84;
    };
    container.addEventListener("scroll", track);
    return () => container.removeEventListener("scroll", track);
  }, [current?.id]);
  useLayoutEffect(() => {
    const container = end.current?.closest(".st-talk");
    if (container && follow.current) container.scrollTop = container.scrollHeight;
  }, [list, partial]);
  return (
    <div className="st-conversation" role="log" aria-label={t("对话记录", "Conversation history")}>
      {list
        .slice()
        .reverse()
        .map((turn) => {
          const lead = turn.roles[turn.mode === "swarm" ? "coordinator" : "orchestrator"];
          const running = active(turn);
          const text = turn.review;
          const inFlight = turn.id === current?.id && turn.status === "running" ? partial : "";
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
                <button onClick={() => inspect(turn.id)}>
                  {turn.mode === "swarm" ? "Swarm" : t("记录", "Activity")} <ArrowUpRight size={13} />
                </button>
              </div>
              {turn.mode === "swarm" && turn.lines?.length ? (
                <div className="st-workers">
                  {turn.lines.map((line) => (
                    <button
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
                <ToolActivity key={step.id} {...{ turn, step, t, request, project, refresh }} />
              ))}
              {text ? (
                <>
                  <Answer text={text} />
                  <CopyReply t={t} text={text} />
                </>
              ) : turn.error ? (
                <p role="alert">{notice(turn.error, t)}</p>
              ) : turn.toolSteps?.some((s) => s.status === "pending" || s.status === "running") ? null : inFlight ? (
                <div className="st-streaming">{inFlight}</div>
              ) : (
                <p role="status">{progress(turn, t)}</p>
              )}
              {running ? (
                <Summary task={turn} {...{ t, busy, send }} />
              ) : (
                !text && (
                  <button disabled={busy} onClick={() => restore(turn)}>
                    <RotateCcw size={13} />
                    {t("放回输入框", "Restore draft")}
                  </button>
                )
              )}
            </article>
          );
        })}
      <div ref={end} />
    </div>
  );
}
