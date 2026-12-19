import { useCallback, useEffect, useRef, useState } from "react";
import type {
  BoardEvent,
  StudioBinding,
  StudioRole,
  StudioTask,
  StudioTurnMode,
} from "@socrates/core";
import { ConfirmationDialog } from "../foundation";
import { sidecarFetch, streamSseEvents, type Handshake } from "../transport";
import { useStudioConnections } from "./connectionsStore";
import { modelName, notice, type Lang, type Level, type Request, type View } from "./model";
import { QuotaPanel } from "./Quota";
import { useStudioPreferences } from "./toolPolicy";

import { isStudioTaskActive as active } from "@socrates/core";
export { active };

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
  mode: StudioTurnMode;
}) {
  const { connections: info, probing, error: probeError, probeAll } = useStudioConnections();
  const [pending, wait] = useState(false);
  const [error, fail] = useState("");
  const [level, select] = useState<Level>("session");
  const [overrides, change] = useState<Partial<Record<StudioRole, string>>>({});
  const catalog = data ? [data.native, ...info] : info;
  const roles: StudioRole[] =
    mode === "direct"
      ? ["orchestrator"]
      : mode === "orchestrator"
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

  const busy = pending || probing;

  return (
    <div className="st-inspector st-config">
      <h3>{mode === "direct" ? t("对话模型", "Conversation model") : t("角色与模型", "Role assignments")}</h3>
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
          <fieldset key={role} disabled={busy}>
            <legend>{mode === "direct" ? t("主模型", "Model") : modelName(role, t)}</legend>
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
                disabled={!c?.models.length}
                value={m ? String(c!.models.indexOf(m)) : ""}
                onChange={(e) => {
                  if (e.target.value === "") return;
                  const chosen = c!.models[Number(e.target.value)]!;
                  void save(role, {
                    runtime: c!.runtime,
                    model: chosen.id,
                    agentId: chosen.agentId,
                    subscriptionOnly: c!.runtime !== "native_ai_sdk" && b?.subscriptionOnly ? true : undefined,
                  });
                }}
              >
                <option value="">{b?.runtime === runtime ? b.model : t("选择模型", "Select model")}</option>
                {c?.models.map((o, i) => (
                  <option key={o.id + o.agentId} value={i}>
                    {o.label || o.id}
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
            {!c && <small>{t("先检测本机连接，再选择模型。", "Check local connections to list models.")}</small>}
            {runtime === "antigravity" && c?.status === "missing" && (
              <small>
                {t(
                  "未找到 agy 命令行工具。可设置 SOCRATES_AGY_BIN 后重启。",
                  "agy was not found. Set SOCRATES_AGY_BIN and restart.",
                )}
              </small>
            )}
            {runtime === "codex" && c?.status === "missing" && (
              <small>
                {t(
                  "未找到 codex 命令行工具。可设置 SOCRATES_CODEX_BIN 后重启。",
                  "codex was not found. Set SOCRATES_CODEX_BIN and restart.",
                )}
              </small>
            )}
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
                  type="button"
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
        type="button"
        className={info.length ? "" : "primary"}
        disabled={busy}
        onClick={() => void run(async () => { await probeAll(id, request, true); })}
      >
        {busy ? "…" : t("检测本机连接", "Check local connections")}
      </button>
      <small>
        {t(
          "仅握手，不发起推理。Native 需关联有可用成员的 Work 房间。",
          "Handshake only. Native needs an eligible linked Work member.",
        )}
      </small>
      {catalog
        .filter((c) => c.runtime !== "native_ai_sdk" || c.models.length > 0)
        .map((c) => (
          <p key={c.runtime}>
            {c.runtime} ·{" "}
            {c.status === "missing"
              ? t("未检测到", "Not detected")
              : c.status === "ready"
                ? t("已连接", "Connected")
                : c.status}
            {c.status === "ready" && " · " + c.funding + " · " + c.models.length + t(" 个模型", " models")}
          </p>
        ))}
      {(error || probeError) && <p role="alert">{notice(error || probeError, t)}</p>}
      {info
        .filter((c) => c.status === "ready")
        .map(
          (c) =>
            c.runtime !== "native_ai_sdk" && <QuotaPanel key={c.runtime} runtime={c.runtime} {...{ id, request, t }} />,
        )}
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
  const [task, show] = useState<StudioTask>();
  const [events, log] = useState<BoardEvent[]>([]);
  const [partial, preview] = useState<{ id: string; epoch: number; text: string }>();
  const sequence = useRef(0);
  const cursorRef = useRef(0);
  const [list, history] = useState<StudioTask[]>([]);

  const refresh = useCallback(
    async (selected?: string) => {
      if (!id) return;
      const current = ++sequence.current;
      const all = await request<StudioTask[]>(id + "/tasks");
      if (sequence.current !== current) return;
      const latest = active(all[0]) ? all[0]?.id : (selected ?? all[0]?.id);
      if (!latest) {
        history(all);
        return;
      }
      const next = await request<{ task: StudioTask; events: BoardEvent[] }>(id + "/tasks/" + latest);
      if (sequence.current !== current) return;
      cursorRef.current = next.events.length;
      history(all.map((row) => (row.id === next.task.id ? next.task : row)));
      show(next.task);
      log(next.events);
    },
    [id, request],
  );

  useEffect(() => {
    void refresh().catch((e) => fail(String(e)));
    // Another window may have sent a turn while this view was in the background.
    const focused = () => void refresh().catch(() => {});
    window.addEventListener("focus", focused);
    return () => {
      sequence.current++;
      window.removeEventListener("focus", focused);
    };
  }, [refresh, fail]);

  // Keep the SSE stream alive across non-partial events instead of tearing down and
  // reconnecting on every refresh. Only re-open when taskId, epoch, or running state changes.
  const activeTaskId = task?.status === "running" ? task.id : "";
  const activeTaskEpoch = task?.status === "running" ? task.epoch : -1;

  useEffect(() => {
    if (!id || !activeTaskId) return;
    const c = new AbortController();
    let refreshing = false;
    let queuedRefresh = false;

    const triggerRefresh = () => {
      if (c.signal.aborted) return;
      if (refreshing) {
        queuedRefresh = true;
        return;
      }
      refreshing = true;
      void refresh(activeTaskId)
        .catch(() => {})
        .finally(() => {
          refreshing = false;
          if (queuedRefresh && !c.signal.aborted) {
            queuedRefresh = false;
            triggerRefresh();
          }
        });
    };

    const runStream = async () => {
      while (!c.signal.aborted) {
        try {
          const res = await sidecarFetch(
            hs,
            "/studio/" + id + "/tasks/" + activeTaskId + "/events?after=" + cursorRef.current,
            { signal: c.signal },
          );
          if (!res.ok) throw Error("studio_stream_offline");
          for await (const event of streamSseEvents(res)) {
            if (!event || c.signal.aborted) break;
            if (event.kind === "partial" && event.runId === activeTaskId && typeof event.text === "string") {
              preview({ id: activeTaskId, epoch: activeTaskEpoch, text: event.text });
              continue;
            }
            if (typeof event.seq === "number" && event.seq > cursorRef.current) {
              cursorRef.current = event.seq;
            }
            triggerRefresh();
          }
          if (!c.signal.aborted) {
            await refresh(activeTaskId);
            return;
          }
        } catch {
          if (c.signal.aborted) return;
          await new Promise((ok) => setTimeout(ok, 900));
          if (!c.signal.aborted) {
            try {
              await refresh(activeTaskId);
            } catch {
              // Retry loop continues until aborted or task leaves running state.
            }
          }
        }
      }
    };

    void runStream().catch((e) => fail(String(e)));
    return () => c.abort();
  }, [activeTaskId, activeTaskEpoch, refresh, fail, id, hs]);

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

  return {
    task,
    events,
    control,
    refresh,
    list,
    partial: task?.status === "running" && task.id === partial?.id && task.epoch === partial.epoch ? partial.text : "",
  };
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
  const { confirmBeforeSend } = useStudioPreferences();
  const [confirmResume, setConfirmResume] = useState(false);
  const labels: Record<string, string> = {
    approve: t("批准修改副本", "Approve copy edit"),
    reject: t("拒绝", "Reject"),
    pause: t("暂停", "Pause"),
    resume: t("恢复", "Resume"),
    cancel: t("取消", "Cancel"),
  };
  return (
    <section className="st-result" aria-live="polite">
      {task.base !== null && (
        <>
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
        </>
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
              type="button"
              disabled={busy}
              key={a}
              className={a === "approve" || a === "resume" ? "primary" : ""}
              onClick={() => {
                if (a === "resume" && confirmBeforeSend) {
                  setConfirmResume(true);
                  return;
                }
                send(a);
              }}
            >
              {labels[a]}
            </button>
          ))}
        </div>
      )}
      <ConfirmationDialog
        open={confirmResume}
        onOpenChange={setConfirmResume}
        title={t("恢复任务？", "Resume task?")}
        description={t("恢复可能再次调用模型并计费，确认继续吗？", "Resuming may issue a billed model call. Continue?")}
        confirmLabel={t("继续恢复", "Resume")}
        cancelLabel={t("取消", "Cancel")}
        onConfirm={() => {
          setConfirmResume(false);
          send("resume");
        }}
      />
    </section>
  );
}
