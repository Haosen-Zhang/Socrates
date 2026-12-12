import { sidecarFetch, streamSseEvents, type Handshake } from "../transport";
import { useEffect, useState, useCallback } from "react";
import type { StudioRole, StudioBinding, StudioTask, StudioConnection, BoardEvent } from "@socrates/core";
import type { Lang, Draft, Level, Request, View } from "./model";
export const active = (task?: StudioTask) =>
  !!task && ["approval", "running", "quota", "paused", "interrupted"].includes(task.status);
export function Connections({
  t,
  id,
  request,
  data,
  load,
  mode,
}: {
  t: Lang;
  id: string;
  request: Request;
  data?: View;
  load: () => Promise<void>;
  mode: Draft["mode"];
}) {
  const [info, set] = useState<StudioConnection[]>([]),
    [pending, wait] = useState(false),
    [error, fail] = useState("");
  const [level, select] = useState<Level>("session");
  const [overrides, change] = useState<Partial<Record<StudioRole, string>>>({});
  const catalog = data ? [data.native, ...info] : info;
  const roles: StudioRole[] =
    mode === "orchestrator"
      ? ["orchestrator", "executor"]
      : ["coordinator", "lookdev", "technical_artist", "verifier", "modeler", "engine_integrator"];
  async function run(fn: () => Promise<void>) {
    wait(true);
    fail("");
    try {
      await fn();
    } catch (e) {
      fail(String(e));
    } finally {
      wait(false);
    }
  }
  async function save(role: StudioRole, b?: StudioBinding) {
    const bindings = { ...data?.settings[level], [role]: b };
    await run(async () => {
      await request(id + "/bindings", { level, bindings }, "PUT");
      await load();
    });
  }
  return (
    <div className="st-inspector st-config">
      <h3>{t("角色与模型", "Role assignments")}</h3>
      <select
        value={level}
        aria-label="Scope"
        onChange={(e) => {
          select(e.target.value as Level);
          change({});
        }}
      >
        <option value="session">{t("本次会话", "Session")}</option>
        <option value="project">{t("项目默认", "Project defaults")}</option>
        <option value="global">{t("全局默认", "Global defaults")}</option>
      </select>
      {roles.map((role) => {
        const settings = data?.settings;
        const b = settings?.[level][role];
        const inherited =
          (level === "session" ? settings?.project[role] : undefined) ??
          (level !== "global" ? settings?.global[role] : undefined);
        const runtime = overrides[role] ?? b?.runtime ?? inherited?.runtime ?? "codex";
        const c = catalog.find((x) => x.runtime === runtime);
        const m = c?.models.find((x) => b?.runtime === runtime && b.model === x.id && b.agentId === x.agentId);
        return (
          <fieldset key={role} disabled={pending}>
            <legend>{role.replace("_", " ")} Model</legend>
            <div className="st-row">
              <select
                aria-label={role + " runtime"}
                value={runtime}
                onChange={(e) => change({ ...overrides, [role]: e.target.value })}
              >
                <option value="codex">Codex</option>
                <option value="antigravity">Antigravity</option>
                <option value="native_ai_sdk">Native</option>
              </select>
              <select
                aria-label={role + " model"}
                value={m ? String(c!.models.indexOf(m)) : ""}
                onChange={(e) => {
                  if (e.target.value === "") return;
                  const chosen = c!.models[Number(e.target.value)]!;
                  void save(role, { runtime: c!.runtime, model: chosen.id, agentId: chosen.agentId });
                }}
              >
                <option value="">{b?.runtime === runtime ? b.model : t("选择模型", "Select model")}</option>
                {c?.models.map((o, i) => (
                  <option key={o.id + o.agentId} value={i}>
                    {o.label}
                    {o.vision ? " ◉" : ""}
                  </option>
                ))}
              </select>
              {b && m?.efforts.length ? (
                <select
                  value={b.effort ?? ""}
                  aria-label={role + " effort"}
                  onChange={(e) => void save(role, { ...b, effort: e.target.value || undefined })}
                >
                  <option value="">{t("默认", "Default")}</option>
                  {m.efforts.map((e) => (
                    <option key={e}>{e}</option>
                  ))}
                </select>
              ) : null}
            </div>
            <small>{b ? b.runtime + " · " + b.model : t("继承", "Inherit") + " · " + (inherited?.model ?? "—")}</small>
            {b && (
              <div className="st-row">
                {b.runtime !== "native_ai_sdk" && (
                  <label>
                    <input
                      type="checkbox"
                      checked={!!b.subscriptionOnly}
                      onChange={(e) => void save(role, { ...b, subscriptionOnly: e.target.checked })}
                    />
                    {t("仅限已确认订阅", "Verified subscription only")}
                  </label>
                )}
                <button
                  onClick={() => {
                    change({ ...overrides, [role]: undefined });
                    void save(role);
                  }}
                >
                  {t("清除", "Clear")}
                </button>
              </div>
            )}
          </fieldset>
        );
      })}
      <button
        disabled={pending}
        onClick={() =>
          void run(async () =>
            set(
              await Promise.all(
                ["codex", "antigravity"].map((runtime) => request<StudioConnection>(id + "/probe", { runtime })),
              ),
            ),
          )
        }
      >
        {pending ? "…" : t("检测本机连接", "Check local connections")}
      </button>
      <small>
        {t(
          "仅握手，不发起推理。Native 需关联有可用成员的 Work 房间。",
          "Handshake only. Native needs an eligible linked Work member.",
        )}
      </small>
      {catalog.map((c) => (
        <p key={c.runtime}>
          {c.runtime} · {c.status} · {c.funding} · {c.models.length}
        </p>
      ))}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
export function useRuns(
  hs: Handshake,
  id: string,
  request: Request,
  load: () => Promise<void>,
  choose: (v: string) => void,
  fail: (e: string) => void,
) {
  const [task, show] = useState<StudioTask>(),
    [events, log] = useState<BoardEvent[]>([]);
  const [list, history] = useState<StudioTask[]>([]);
  const refresh = useCallback(
    async (selected?: string) => {
      const all = await request<StudioTask[]>(id + "/tasks");
      history(all);
      const latest = selected ?? all[0]?.id;
      if (!latest) return;
      const next = await request<{ task: StudioTask; events: BoardEvent[] }>(id + "/tasks/" + latest);
      show(next.task);
      log(next.events);
    },
    [id, request],
  );
  useEffect(() => {
    void refresh().catch((e) => fail(String(e)));
  }, [refresh, fail]);
  useEffect(() => {
    if (task?.status !== "running") return;
    const c = new AbortController();
    const update = async () => {
      try {
        const res = await sidecarFetch(hs, "/studio/" + id + "/tasks/" + task.id + "/events?after=" + events.length, {
          signal: c.signal,
        });
        if (!res.ok) throw Error("studio_stream_offline");
        for await (const event of streamSseEvents(res)) {
          if (event && !c.signal.aborted) {
            await refresh();
            return;
          }
        }
        if (!c.signal.aborted) await refresh();
      } catch {
        if (!c.signal.aborted) {
          await new Promise((ok) => setTimeout(ok, 900));
          if (!c.signal.aborted) await refresh();
        }
      }
    };
    void update().catch((e) => fail(String(e)));
    return () => c.abort();
  }, [task, events.length, refresh, fail, id, hs]);
  useEffect(() => {
    if (task?.candidate) {
      choose(task.candidate);
      void load().catch((e) => fail(String(e)));
    }
  }, [task?.candidate, load, choose, fail]);
  async function control(action: string, text?: string) {
    if (!task) return;
    await request(id + "/tasks/" + task.id, { epoch: task.epoch, action, text });
    await refresh();
  }
  return { task, events, control, refresh, list };
}
type Panel = { t: Lang; task: StudioTask; events: BoardEvent[] };
export function Log({ t, task, events }: Panel) {
  return (
    <section className="st-inspector st-log">
      <h3>
        {t("执行记录", "Activity")} · {task.phase}
      </h3>
      {Object.values(task.roles).map(
        (b) =>
          b && (
            <p key={b.role}>
              {b.role} · {b.runtime} / {b.model} · {b.funding}
            </p>
          ),
      )}
      {events
        .filter((e) => !e.private)
        .map((e) => (
          <div key={e.seq}>
            <small>
              {e.seq} · {e.author} → {e.recipients.join(", ")} · {e.kind}
            </small>
            <p>{e.text}</p>
            {e.usage && (
              <small>
                {e.usage.total ?? "—"} tokens {e.usage.currency} {e.usage.cost}
              </small>
            )}
          </div>
        ))}
    </section>
  );
}
export function Summary({
  task,
  t,
  send,
  busy,
}: {
  task: StudioTask;
  t: Lang;
  send: (a: string) => void;
  busy: boolean;
}) {
  const labels: Record<string, string> = {
    approve: t("批准修改副本", "Approve copy edit"),
    reject: t("拒绝", "Reject"),
    pause: t("暂停", "Pause"),
    resume: t("恢复", "Resume"),
    cancel: t("取消", "Cancel"),
  };
  return (
    <section className="st-result" aria-live="polite">
      <small>
        {task.mode} · {task.phase} · {task.status} · {t("返工", "Revisions")} {task.revisions}/{task.limit}
      </small>
      <p>{task.goal}</p>
      <strong>{task.review ?? task.plan}</strong>
      {task.error && <p role="alert">{task.error}</p>}
      {task.status === "approval" && (
        <p>
          {t("以下光源与对应灯罩将同时调整", "Lights and matching shades")} ·{" "}
          {task.edits?.map((e) => e.light + " × " + e.factor).join(" / ")}
        </p>
      )}
      {active(task) && (
        <div className="st-row">
          {(task.status === "approval"
            ? ["approve", "reject"]
            : task.status === "running"
              ? ["pause", "cancel"]
              : ["resume", "cancel"]
          ).map((a) => (
            <button
              disabled={busy}
              key={a}
              className={a === "approve" ? "primary" : ""}
              onClick={() => {
                if (
                  a !== "resume" ||
                  window.confirm(
                    t("恢复可能再次调用模型并计费，继续吗？", "Resume may repeat a billed request. Continue?"),
                  )
                )
                  send(a);
              }}
            >
              {labels[a]}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
