import { useEffect, useRef, useState } from "react";
import { ReactFlow, Background, MarkerType } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { studioWorkers, type StudioRole, type StudioTask, type BoardEvent, type Speaker } from "@socrates/core";
import { Tabs } from "@base-ui/react/tabs";
import { CheckCircle2, ChevronRight, Circle, OctagonPause } from "lucide-react";
import { modelName, notice, type Lang, type Request } from "./model";
import { activityLabel, memberEvents, memberStatus } from "./member";
import { MemberAvatar } from "./MemberConversation";

const label = (s: string) => (s === "lookdev" ? "Lighting" : s === "technical_artist" ? "Tools" : s.replace("_", " "));
type Props = {
  task: StudioTask;
  events: BoardEvent[];
  t: Lang;
  request: Request;
  refresh: (id?: string) => Promise<void>;
  selected?: StudioRole;
  openMember: (role: StudioRole) => void;
  jump: (id: string) => void;
};
function Graph({ events, t, navigate }: { events: BoardEvent[]; t: Lang; navigate: (id: string) => void }) {
  const [frame, seek] = useState<number | null>(null),
    [play, start] = useState(false),
    [speed, rate] = useState(1),
    [group, groupBy] = useState(false);
  const count = events.length,
    cursor = frame ?? count;
  useEffect(() => {
    if (!play) return;
    if (cursor >= count) {
      start(false);
      return;
    }
    const timer = setTimeout(() => seek(cursor + 1), 900 / speed);
    return () => clearTimeout(timer);
  }, [cursor, count, speed, play]);
  const person = (s: Speaker) => (group && studioWorkers.some((w) => w === s) ? "Workers" : s);
  const names = Array.from(new Set(events.flatMap((e) => [e.author, ...e.recipients]).map(person)));
  const edges = new Map<
    string,
    { id: string; source: string; target: string; label: string; animated: boolean; markerEnd: { type: MarkerType } }
  >();
  const seen = events.slice(0, cursor);
  for (const e of seen)
    for (const r of e.recipients) {
      const source = person(e.author),
        target = person(r),
        id = source + "." + target;
      if (target !== source)
        edges.set(id, {
          id,
          source,
          target,
          label: e.kind,
          animated: e.seq === seen[seen.length - 1]?.seq,
          markerEnd: { type: MarkerType.ArrowClosed },
        });
    }
  const nodes = names.map((id, i) => ({
    id,
    position: {
      x: 180 + 164 * Math.cos((2 * Math.PI * i) / names.length),
      y: 195 + 175 * Math.sin((2 * Math.PI * i) / names.length),
    },
    data: { label: label(id) },
    style: {
      borderRadius: 12,
      width: 115,
      fontSize: 13,
      background: "var(--hi)",
      color: "var(--text)",
      border: "1px solid var(--accent)",
    },
  }));
  return (
    <div className="st-graph">
      <button aria-pressed={group} onClick={() => groupBy(!group)}>
        {group ? t("按工作组", "Groups") : t("按成员", "Members")}
      </button>
      <div style={{ height: 345 }}>
        <ReactFlow
          key={String(group)}
          nodes={nodes}
          edges={Array.from(edges.values())}
          onNodeClick={(_e, node) => navigate(node.id)}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          fitView
        >
          <Background />
        </ReactFlow>
      </div>
      <small>
        {cursor} / {count} · {seen[cursor - 1]?.kind}
      </small>
      <input
        aria-label="Timeline"
        type="range"
        value={cursor}
        max={count}
        min={0}
        onChange={(e) => {
          start(false);
          seek(Number(e.target.value));
        }}
      />
      <div className="st-row">
        <button
          onClick={() => {
            start(false);
            seek(Math.max(0, cursor - 1));
          }}
        >
          −1
        </button>
        <button
          onClick={() => {
            if (cursor === count) seek(0);
            start(!play);
          }}
        >
          {play ? "Ⅱ" : "▶"}
        </button>
        <button
          onClick={() => {
            start(false);
            seek(Math.min(count, cursor + 1));
          }}
        >
          +1
        </button>
        <select aria-label="Speed" value={speed} onChange={(e) => rate(Number(e.target.value))}>
          {[0.5, 1, 2, 4].map((v) => (
            <option key={v} value={v}>
              {v}×
            </option>
          ))}
        </select>
        <button
          aria-pressed={frame === null}
          onClick={() => {
            start(false);
            seek(null);
          }}
        >
          Live
        </button>
      </div>
      <p>{seen[cursor - 1]?.text}</p>
    </div>
  );
}
const screens = ["Overview", "Board", "Members", "Graph"];
export function Team({ task, events, t, request, refresh, jump, openMember, selected }: Props) {
  const key = "team." + task.id + ".";
  const [tab, select] = useState(() => {
    const saved = sessionStorage.getItem(key + "tab");
    return saved && screens.includes(saved) ? saved : "Overview";
  });
  const [search, filter] = useState(""),
    [kind, only] = useState(""),
    [follow, track] = useState(true),
    [busy, working] = useState(false),
    [error, fail] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const roles = Object.keys(task.roles) as StudioRole[];
  const board = events.filter((e) => !e.private && e.runId === task.id);
  const url = task.session + "/tasks/" + task.id;
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = follow ? el.scrollHeight : Number(sessionStorage.getItem(key + "Board.scroll") ?? 0);
  }, [tab, follow, key, board.length]);
  async function stop(role: StudioRole) {
    working(true);
    fail("");
    try {
      await request(url + "/stop", { role });
      await refresh(task.id);
    } catch (e) {
      fail(notice(String(e), t));
    } finally {
      working(false);
    }
  }
  const messages = board.filter(
    (e) =>
      (!kind || kind === e.kind) &&
      [e.author, ...e.recipients, e.text].join(" ").toLowerCase().includes(search.toLowerCase()),
  );
  const lines = task.lines ?? [];
  const done = lines.filter((l) => l.state === "verified").length;
  const navigate = (id: string) => {
    const role = roles.find((r) => r === id);
    if (role) openMember(role);
  };
  const member = (role: StudioRole) => {
    const b = task.roles[role]!;
    const posts = memberEvents(task, board, role).filter((e) => e.author === role);
    const line = lines.find((l) => l.role === role);
    const totals = posts.flatMap((e) => (e.usage?.total == null ? [] : [e.usage.total]));
    const name = modelName(role, t);
    const active = line?.state === "running" && task.status === "running";
    return (
      <div className="st-member-line" key={role}>
        <button
          data-member={role}
          className="st-member-card"
          aria-pressed={role === selected}
          aria-label={t("打开 " + name + " 会话", "Open " + name + " conversation")}
          onClick={() => openMember(role)}
        >
          <MemberAvatar role={role} t={t} size={36} />
          <span className="st-member-caption">
            <strong>{name}</strong>
            <small>
              {b.runtime} · {b.model}
            </small>
            {tab === "Members" && (
              <small>
                {b.funding === "subscription"
                  ? t("订阅", "Subscription")
                  : b.funding === "api"
                    ? "API"
                    : t("计费方式未知", "Funding unknown")}
                {totals.length ? " · " + totals.reduce((a, b) => a + b, 0) + " tokens" : ""}
              </small>
            )}
          </span>
          <small>{memberStatus(task, role, t)}</small>
          <ChevronRight size={14} />
        </button>
        {active && (
          <button className="st-member-stop" disabled={busy} onClick={() => void stop(role)}>
            <OctagonPause size={14} />
            {t("停止此成员", "Stop member")}
          </button>
        )}
      </div>
    );
  };
  const words: Record<string, string> = { Overview: "概览", Members: "成员", Board: "消息板", Graph: "关系图" };
  return (
    <section className="st-inspector st-team">
      <Tabs.Root
        value={tab}
        onValueChange={(value) => {
          select(String(value));
          sessionStorage.setItem(key + "tab", String(value));
        }}
      >
        <Tabs.List aria-label="Swarm" className="st-row st-tabs">
          {screens.map((name) => (
            <Tabs.Tab value={name} key={name}>
              {t(words[name]!, name)}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        <small className="st-board-count">
          {roles.length} {t("名成员", "members")} · {board.length} {t("条公开消息", "public messages")} · {task.calls}/
          {task.budget} {t("次调用", "calls")}
        </small>
        <Tabs.Panel value="Overview">
          <div className="st-team-goal">
            <small>{t("本轮目标", "Goal")}</small>
            <strong>{task.goal}</strong>
            {task.base && (
              <small>
                {t("锁定几何和相机", "Geometry & camera locked")} · {task.base.slice(0, 7)}
              </small>
            )}
            {task.plan && <p>{task.plan}</p>}
            {task.candidate && (
              <button onClick={() => jump(task.candidate!)}>
                {t("当前候选", "Candidate")} · {task.candidate.slice(0, 7)}
              </button>
            )}
          </div>
          {!!lines.length && (
            <div className="st-work-lines">
              <h3>
                {t("任务", "Tasks")}
                <small>
                  {done} / {lines.length} {t("已通过", "verified")}
                </small>
              </h3>
              <progress value={done} max={lines.length} aria-label={t("验收进度", "Verified tasks")} />
              {lines.map((l) => (
                <button key={l.role} aria-pressed={l.role === selected} onClick={() => openMember(l.role)}>
                  {l.state === "verified" ? <CheckCircle2 className="st-verified" size={15} /> : <Circle size={15} />}
                  <span>
                    {l.assignment}
                    <small>
                      {modelName(l.role, t)} · {memberStatus(task, l.role, t)}
                    </small>
                  </span>
                  <ChevronRight size={14} />
                </button>
              ))}
            </div>
          )}
          {board
            .filter((e) => e.kind === "stalled")
            .map((e) => (
              <p key={e.seq} role="alert">
                {e.text} · {t("响应时间较长", "Slow response")}
              </p>
            ))}
          <h3>{t("协作成员", "The team")}</h3>
          {roles.map(member)}
        </Tabs.Panel>
        <Tabs.Panel value="Graph">
          <Graph events={board} t={t} navigate={navigate} />
        </Tabs.Panel>
        <Tabs.Panel value="Members">{roles.map(member)}</Tabs.Panel>
        <Tabs.Panel value="Board">
          <div className="st-row st-member-filter">
            <input placeholder={t("搜索", "Search")} value={search} onChange={(e) => filter(e.target.value)} />
            <select aria-label={t("事件类型", "Event type")} value={kind} onChange={(e) => only(e.target.value)}>
              <option value="">{t("全部", "All")}</option>
              {Array.from(new Set(board.map((e) => e.kind))).map((n) => (
                <option key={n} value={n}>
                  {activityLabel(n, t)}
                </option>
              ))}
            </select>
            <button aria-pressed={follow} onClick={() => track(!follow)}>
              Live
            </button>
          </div>
          <div
            ref={scroller}
            className="st-history"
            onScroll={(e) => sessionStorage.setItem(key + "Board.scroll", String(e.currentTarget.scrollTop))}
          >
            {messages.map((e) => (
              <article key={e.seq}>
                <small>
                  #{e.seq} · {activityLabel(e.kind, t)}
                </small>
                <div className="st-board-people">
                  {[e.author, ...e.recipients].map((speaker, i) => {
                    const role = roles.find((r) => r === speaker);
                    return (
                      <span key={i}>
                        {i === 1 ? " → " : i > 1 ? ", " : ""}
                        {role ? <button onClick={() => openMember(role)}>{modelName(role, t)}</button> : speaker}
                      </span>
                    );
                  })}
                </div>
                <p>{e.text}</p>
                {e.artifactRefs.map((v) => (
                  <button key={v} onClick={() => jump(v)}>
                    ↗ {v.slice(0, 7)}
                  </button>
                ))}
                {e.usage?.total != null && (
                  <small>
                    {e.usage.total} tokens · {e.usage.currency} {e.usage.cost}
                  </small>
                )}
              </article>
            ))}
          </div>
        </Tabs.Panel>
      </Tabs.Root>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
