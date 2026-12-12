import { useEffect, useRef, useState } from "react";
import { ReactFlow, Background, MarkerType } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { studioWorkers, type StudioRole, type StudioTask, type BoardEvent, type Speaker } from "@socrates/core";
import type { Lang, Request } from "./model";

const label = (s: string) => (s === "lookdev" ? "Lighting" : s === "technical_artist" ? "Tools" : s.replace("_", " "));
type Props = {
  task: StudioTask;
  events: BoardEvent[];
  t: Lang;
  request: Request;
  refresh: (id?: string) => Promise<void>;
  jump: (id: string) => void;
};
function Graph({ events, t }: { events: BoardEvent[]; t: Lang }) {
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
export function Team({ task, events, t, request, refresh, jump }: Props) {
  const key = "team." + task.id + ".";
  const [tab, select] = useState(() => sessionStorage.getItem(key + "tab") ?? "Overview");
  const [open, tabs] = useState<string[]>(() => JSON.parse(sessionStorage.getItem(key + "open") ?? "[]"));
  const [search, filter] = useState(""),
    [kind, only] = useState(""),
    [follow, track] = useState(true),
    [busy, working] = useState(false),
    [error, fail] = useState("");
  const privateField = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const input = privateField.current;
    if (input && sessionStorage.getItem(key + tab + ".cursor") !== null) {
      const pos = Number(sessionStorage.getItem(key + tab + ".cursor"));
      input.focus({ preventScroll: true });
      input.setSelectionRange(pos, pos);
    }
  }, [key, tab]);
  const scroller = useRef<HTMLDivElement>(null);
  const roles = Object.keys(task.roles) as StudioRole[],
    worker = roles.find((r) => r === tab);
  const board = events.filter((e) => !e.private);
  const people = roles.filter((r) => !task.retired?.includes(r));
  const log = worker ? events.filter((e) => e.author === worker || e.recipients.includes(worker)) : board;
  const url = task.session + "/tasks/" + task.id;
  const openTab = (name: string) => {
    if (!screens.includes(name) && !open.includes(name)) {
      tabs([...open, name]);
      sessionStorage.setItem(key + "open", JSON.stringify([...open, name]));
    }
    select(name);
    sessionStorage.setItem(key + "tab", name);
  };
  useEffect(() => {
    const el = scroller.current;
    if (el)
      el.scrollTop =
        tab === "Board" && follow ? el.scrollHeight : Number(sessionStorage.getItem(key + tab + ".scroll") ?? 0);
  }, [tab, follow, key, events.length]);
  async function action(path: string, body: object) {
    working(true);
    fail("");
    try {
      await request(url + path, body);
      await refresh(task.id);
      return true;
    } catch (e) {
      fail(String(e));
      return false;
    } finally {
      working(false);
    }
  }
  const messages = log.filter(
    (e) =>
      !!worker ||
      ((!kind || kind === e.kind) &&
        [e.author, ...e.recipients, e.text].join(" ").toLowerCase().includes(search.toLowerCase())),
  );
  const member = (role: StudioRole) => {
    const b = task.roles[role]!;
    const posts = events.filter((e) => e.author === role);
    const line = task.lines?.find((l) => l.role === role);
    const last = posts[posts.length - 1];
    const totals = posts.flatMap((e) => (e.usage?.total == null ? [] : [e.usage.total]));
    return (
      <article key={role}>
        <button disabled={role === "coordinator"} onClick={() => openTab(role)}>
          {label(role)} · {task.retired?.includes(role) ? t("已退役", "Retired") : (line?.state ?? task.status)}
        </button>
        <small>
          {b.runtime} / {b.model} · {b.funding} · {totals.length ? totals.reduce((a, b) => a + b, 0) : "—"} tokens
        </small>
        <p>
          {line?.assignment ?? label(role)} · {last?.kind ?? "—"}
        </p>
        {line?.state === "running" && (
          <button onClick={() => void action("/stop", { role })}>{t("停止此成员", "Stop member")}</button>
        )}
      </article>
    );
  };
  const words: Record<string, string> = { Overview: "概览", Members: "成员", Board: "消息板", Graph: "关系图" };
  return (
    <section className="st-inspector st-team">
      <div className="st-row st-tabs">
        {[...screens, ...open].map((name) => (
          <button key={name} aria-pressed={tab === name} onClick={() => openTab(name)}>
            {words[name] ? t(words[name]!, name) : label(name)}
          </button>
        ))}
      </div>
      <small>
        {people.length} {t("名活跃成员", "active")} · {board.length} {t("条公开消息", "public messages")} · {task.calls}
        /{task.budget} {t("次调用", "calls")}
      </small>
      {tab === "Overview" && (
        <>
          <h3>{t("本轮目标", "Goal")}</h3>
          <p>{task.goal}</p>
          {task.base && (
            <small>
              {t("锁定几何和相机", "Geometry & camera locked")} · {task.base.slice(0, 7)}
            </small>
          )}
          <p>{task.plan}</p>
          {task.candidate && (
            <button onClick={() => jump(task.candidate!)}>
              {t("当前候选", "Candidate")} · {task.candidate.slice(0, 7)}
            </button>
          )}
          <p>
            {task.phase} · {task.status}
          </p>
          {task.lines?.map((l) => (
            <button key={l.role} onClick={() => openTab(l.role)}>
              {label(l.role)} · {l.state} · {l.assignment}
            </button>
          ))}
          {board
            .filter((e) => e.kind === "stalled")
            .map((e) => (
              <p key={e.seq} role="alert">
                {e.text} · {t("响应时间较长", "Slow response")}
              </p>
            ))}
        </>
      )}
      {tab === "Graph" && <Graph events={board} t={t} />}
      {tab === "Members" && roles.map(member)}
      {tab === "Board" && (
        <div className="st-row">
          <input placeholder={t("搜索", "Search")} value={search} onChange={(e) => filter(e.target.value)} />
          <select value={kind} onChange={(e) => only(e.target.value)}>
            <option value="">{t("全部", "All")}</option>
            {Array.from(new Set(board.map((e) => e.kind))).map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
          <button aria-pressed={follow} onClick={() => track(!follow)}>
            Live
          </button>
        </div>
      )}
      {worker && (
        <>
          {member(worker)}
          <button
            onClick={() => {
              const next = open.filter((v) => v !== worker);
              tabs(next);
              sessionStorage.setItem(key + "open", JSON.stringify(next));
              openTab("Members");
            }}
          >
            {t("关闭标签", "Close tab")} ×
          </button>
        </>
      )}
      {(tab === "Board" || worker) && (
        <div
          key={"feed." + tab}
          ref={scroller}
          className="st-history"
          onScroll={(e) => sessionStorage.setItem(key + tab + ".scroll", String(e.currentTarget.scrollTop))}
        >
          {messages.map((e) => (
            <article key={e.seq}>
              <small>
                #{e.seq} · {label(e.author)} → {e.recipients.map(label).join(", ")} · {e.kind}
                {e.private ? " · 🔒" : ""}
              </small>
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
      )}
      {worker && (
        <form
          key={"form." + worker}
          onSubmit={async (e) => {
            e.preventDefault();
            const el = e.currentTarget.querySelector("textarea")!;
            if (
              !el.value.trim() ||
              !window.confirm(
                t("此私聊会单独调用成员，可能计费。继续吗？", "Send a private, potentially billed request?"),
              )
            )
              return;
            if (
              await action("/direct", { role: worker, text: el.value, request: crypto.randomUUID(), confirm: true })
            ) {
              el.value = "";
              sessionStorage.removeItem(key + worker + ".draft");
            }
          }}
        >
          <textarea
            aria-label="Private"
            ref={privateField}
            onSelect={(e) => sessionStorage.setItem(key + worker + ".cursor", String(e.currentTarget.selectionStart))}
            placeholder={t("仅此成员可见，不改变公共目标", "Private, no change to the shared goal")}
            defaultValue={sessionStorage.getItem(key + worker + ".draft") ?? ""}
            onChange={(e) => sessionStorage.setItem(key + worker + ".draft", e.target.value)}
          />
          <button
            disabled={
              busy ||
              !(
                task.status === "approval" ||
                (task.phase === "workers" &&
                  task.status === "running" &&
                  task.lines?.some((l) => l.role === worker && l.state === "verified"))
              ) ||
              task.retired?.includes(worker)
            }
          >
            {t("发送私聊", "Send privately")}
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
