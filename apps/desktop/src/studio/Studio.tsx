import { StudioComposer } from "./StudioComposer";
import { MemberConversation } from "./MemberConversation";
import { Conversation } from "./Conversation";
import { Lantern, Editor } from "./Lantern";
import { Team } from "./Team";
import {
  studioParticipants,
  studioWorkers,
  type StudioWorker,
  type StudioTask,
  type StudioSession,
  type StudioRole,
  type StudioTurnMode,
} from "@socrates/core";
import { Connections, Summary, active, Log, useRuns } from "./Runs";
import { Activity, useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import WindowRoomToolbar from "../window/WindowRoomToolbar";
import type { WindowToolbarMode } from "../window/windowChrome";
import { useT, useStore } from "../store";
import { recall, remember, restoredScene } from "../work/workbench";
import SceneStart, { SceneMark, type SceneLink } from "./SceneStart";
import {
  Box,
  Camera,
  ChevronDown,
  FolderInput,
  MessageSquare,
  X,
  Maximize2,
  Minimize2,
  PanelRight,
  Plus,
  RotateCcw,
  Settings2,
} from "lucide-react";
import { type SceneVersion } from "@socrates/core";
import { useStorePick } from "../selectors";
import { sidecarFetch, requireOk, type Handshake } from "../transport";
import WorkspaceDock from "../workspace/WorkspaceDock";
import type { WorkspaceDockMode } from "../workspace/workspaceDockState";
import { Art, Picture } from "./Art";
import {
  api,
  draftFor,
  dispatchTurn,
  boundModels,
  isConversation,
  messageBody,
  modelName,
  notice,
  type View,
  type Draft,
  type Lang,
} from "./model";
import "./studio.css";

interface StudioProps {
  hs: Handshake;
  workspace: string;
  navigation: HTMLDivElement | null;
  chrome: { sidebarHidden: boolean; toolbarMode: WindowToolbarMode; onToggleSidebar: () => void };
  narrow: boolean;
  onNavigate: () => void;
  onNewRoom: () => void;
  onProject: (project: string) => void;
}

function StudioHeader({
  chrome,
  title,
  children,
}: {
  chrome: StudioProps["chrome"];
  title: string;
  children?: React.ReactNode;
}) {
  const tr = useT();
  return (
    <WindowRoomToolbar
      {...chrome}
      title={title}
      collapseLabel={tr("sidebar_collapse")}
      expandLabel={tr("sidebar_expand")}
    >
      {children}
    </WindowRoomToolbar>
  );
}

// Mounted directly in Work. The shared sidebar owns navigation, the selected project owns its scenes.
export function Studio(props: StudioProps) {
  const { hs, workspace, navigation, chrome, onNavigate, onProject } = props;
  const { lang, workspaces } = useStorePick("lang", "workspaces");
  const t: Lang = useCallback((zh, en) => (lang === "en" ? en : zh), [lang]);
  const tr = useT();
  const request = useMemo(() => api(hs), [hs]);
  const [scenes, list] = useState<SceneLink[]>([]);
  const [selected, select] = useState("");
  const [error, fail] = useState("");
  const [loading, wait] = useState(!!workspace);
  const [attempt, retry] = useState(0);
  const [creating, create] = useState(false);
  const storageKey = "studio-current." + workspace;
  useEffect(() => {
    if (!workspace) return;
    let active = true;
    wait(true);
    fail("");
    void request<SceneLink[]>("sessions?workspace=" + encodeURIComponent(workspace))
      .then((rows) => {
        if (!active) return;
        list(rows);
        select(restoredScene(rows, recall(storageKey)));
      })
      .catch((cause) => {
        if (active) fail(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (active) wait(false);
      });
    return () => {
      active = false;
    };
  }, [request, workspace, storageKey, attempt]);
  const change = (id: string) => {
    select(id);
    remember(storageKey, id);
    remember("socrates.studio.project", workspace);
    create(false);
    onNavigate();
  };
  const project = workspaces.find((item) => item.id === workspace);
  return (
    <div className="st st-surface">
      {navigation &&
        workspace &&
        scenes.length > 0 &&
        createPortal(
          <>
            <div className="wb-section">
              <span>{t("会话", "Conversations")}</span>
              <button
                className="wb-icon"
                title={t("新建会话", "New conversation")}
                aria-label={t("新建会话", "New conversation")}
                onClick={() => {
                  create(true);
                  onNavigate();
                }}
              >
                <Plus size={16} />
              </button>
            </div>
            {scenes.map((s) => (
              <button
                key={s.id}
                className="wb-link"
                title={s.title}
                aria-current={!creating && selected === s.id ? "page" : undefined}
                onClick={() => change(s.id)}
              >
                <MessageSquare size={15} />
                <span className="truncate">{s.title}</span>
              </button>
            ))}
          </>,
          navigation,
        )}
      {(!selected || creating) &&
        (loading || error ? (
          <main>
            <StudioHeader chrome={chrome} title={project?.label ?? tr("work_studio")} />
            <div className="st-blank">
              {loading ? (
                <p role="status">{tr("loading")}</p>
              ) : (
                <>
                  <p role="alert">{notice(tr(error), t)}</p>
                  <button className="primary" onClick={() => retry((value) => value + 1)}>
                    {tr("work_refresh")}
                  </button>
                </>
              )}
            </div>
          </main>
        ) : (
          <Session
            key="draft"
            {...props}
            id=""
            t={t}
            onCancel={selected ? () => create(false) : undefined}
            onCreate={async (next) => {
              if (!workspace) {
                remember("studio-current." + next.workspaceId, next.id);
                remember("socrates.studio.project", next.workspaceId);
                await useStore.getState().loadWorkspaces();
                onProject(next.workspaceId);
              } else {
                list((rows) => [next, ...rows]);
                change(next.id);
              }
            }}
          />
        ))}
      {selected && (
        <Activity mode={creating ? "hidden" : "visible"}>
          <Session key={selected} {...props} id={selected} t={t} />
        </Activity>
      )}
    </div>
  );
}

function Session({
  hs,
  id,
  workspace,
  t,
  navigation,
  chrome,
  narrow,
  onNavigate,
  onNewRoom,
  onProject,
  onCreate,
  onCancel,
}: StudioProps & { id: string; t: Lang; onCreate?: (next: StudioSession) => Promise<void>; onCancel?: () => void }) {
  const [title, setTitle] = useState("");
  const [room, setRoom] = useState("");
  const draftKey = id || "new." + workspace;
  const [importing, importPanel] = useState(false);
  const [initialPane] = useState(() => id && sessionStorage.getItem("studio-focus." + id));
  const request = useMemo(() => api(hs), [hs]);
  const [data, set] = useState<View>();
  const [defaults, setDefaults] = useState<Omit<View["settings"], "session">>();
  useEffect(() => {
    if (id) return;
    let alive = true;
    void request<Omit<View["settings"], "session">>(
      "defaults" + (workspace ? "?workspace=" + encodeURIComponent(workspace) : ""),
    )
      .then((result) => {
        if (alive) setDefaults(result);
      })
      .catch((e) => {
        if (alive) fail(String(e));
      });
    return () => {
      alive = false;
    };
  }, [workspace, request, id]);
  const [busy, working] = useState(false),
    [error, fail] = useState("");
  const [current, choose] = useState(""),
    [path, input] = useState(""),
    [camera, focus] = useState("");
  const [draft, edit] = useState<Draft>(() => {
    const initial = draftFor(draftKey);
    if (!initial.target && id && recall("studio-view." + id) === "conversation") initial.target = "conversation";
    return initial;
  });
  const [wide, enlarge] = useState(false);
  const [pane, tab] = useState<WorkspaceDockMode>(innerWidth >= 980 ? "overview" : "closed");
  const [size, resize] = useState(Number(localStorage.getItem("studio-width")) || 400);
  const [modeling, model] = useState(false);
  const [settings, configure] = useState(initialPane === "settings");
  const [filter, search] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const load = useCallback(async () => {
    const d = await request<View>(id);
    if (d.session.workspaceId !== workspace) throw Error("studio_project_changed");
    set(d);
    fail("");
  }, [id, workspace, request]);
  useEffect(() => {
    if (narrow) tab("closed");
  }, [narrow]);
  useEffect(() => {
    if (!id || !initialPane) return;
    sessionStorage.removeItem("studio-focus." + id);
    if (initialPane === "settings") tab("overview");
    if (initialPane === "import") importPanel(true);
  }, [id, initialPane]);
  useEffect(() => {
    if (id)
      void load()
        .then(() => {
          const problem = sessionStorage.getItem("studio-first-error." + id);
          if (problem) {
            fail(problem);
            sessionStorage.removeItem("studio-first-error." + id);
          }
        })
        .catch((e) => fail(String(e)));
  }, [load]);
  useEffect(() => {
    sessionStorage.setItem("studio." + draftKey, JSON.stringify(draft));
  }, [draft, draftKey]);
  const update = (patch: Partial<Draft>) => edit((old) => ({ ...old, ...patch }));
  const attempt = async (fn: () => Promise<void>) => {
    working(true);
    fail("");
    try {
      await fn();
    } catch (e) {
      fail(String(e));
    } finally {
      working(false);
    }
  };
  async function startSession(focus: "settings" | "import" | "none", firstTurn?: ReturnType<typeof messageBody>) {
    if (!onCreate) return;
    const session = await request<StudioSession>("sessions", {
      workspace: workspace || null,
      room: room || null,
      title: title.trim() || draft.text.trim().split("\n")[0]?.slice(0, 48) || t("新对话", "New conversation"),
    });
    sessionStorage.setItem("studio." + session.id, JSON.stringify(draft));
    sessionStorage.removeItem("studio." + draftKey);
    if (focus !== "none") sessionStorage.setItem("studio-focus." + session.id, focus);
    if (firstTurn) {
      try {
        await dispatchTurn(request, session.id, "messages", firstTurn);
        sessionStorage.setItem(
          "studio." + session.id,
          JSON.stringify({ ...draft, text: "", documents: [], refs: [], target: "conversation" }),
        );
      } catch (e) {
        sessionStorage.setItem("studio-first-error." + session.id, String(e));
      }
    }
    await onCreate(session);
  }
  function showSettings() {
    if (!id) return void attempt(() => startSession("settings"));
    configure(true);
    tab("overview");
    enlarge(false);
    onNavigate();
  }
  const { task, events, control, refresh, list, partial } = useRuns(hs, id, request, load, choose, fail);
  const [member, openMember] = useState<{ taskId: string; role: StudioRole }>();
  const person =
    member && task?.mode === "swarm" && member.taskId === task.id && task.roles[member.role] ? member.role : undefined;
  const [selectedPool, pick] = useState<StudioWorker[]>(["lookdev", "technical_artist"]);
  const [concurrency, threads] = useState(3),
    [budget, setBudget] = useState(32);
  const [limit, cap] = useState(2);
  const running = active(list[0]);
  const versions = data?.versions ?? [];
  const base = versions.find((v) => v.id === data?.session.baseline);
  const picked = versions.find((v) => v.id === current) ?? base;
  const conversation = isConversation(draft, !!base, running ? list[0] : undefined);
  const mode: StudioTurnMode = running
    ? list[0]!.mode
    : conversation
      ? (draft.conversationMode ?? "direct")
      : draft.mode;
  const pool: StudioWorker[] =
    conversation || selectedPool.includes("lookdev") ? selectedPool : ["lookdev", ...selectedPool];
  const roles = studioParticipants(mode, pool);
  const bindings = boundModels(data ?? (defaults ? { settings: { ...defaults, session: {} } } : undefined));
  const lead = bindings[roles[0]!];
  const missing = roles.filter((role) => !bindings[role]);
  const messages = useMemo(() => list.filter((row) => row.base === null), [list]);
  const sceneTask = task?.base ? task : list.find((row) => row.base);
  const paneVisible = !!id && !!(picked || settings || task);
  const prev =
    versions.find((v) => v.id === picked?.parent) ??
    (picked !== base ? base : versions.filter((v) => v !== picked).slice(-1)[0]);
  const select = (v: SceneVersion) => {
    openMember(undefined);
    model(false);
    importPanel(false);
    update({ target: "scene" });
    remember("studio-view." + id, "scene");
    choose(v.id);
    if (narrow) onNavigate();
    if (v.id !== picked?.id) update({ region: undefined, objects: [] });
  };
  const adopt = async (v: SceneVersion) => {
    await request(id + "/promote", { base: base?.id, target: v.id });
    if (base) setHistory((h) => [base.id, ...h]);
    select(v);
    await load();
  };
  const upload = async (file: File) => {
    if (!file.type.startsWith("image/") || file.size > 10 * 1024 * 1024 || draft.refs.length >= 6)
      throw Error(t("图片需小于 10 MB，最多 6 张", "Up to 6 images, 10 MB each"));
    const img = await requireOk<{ id: string; mediaType: string }>(
      await sidecarFetch(
        hs,
        "/content/attachments/upload?workspaceId=" +
          encodeURIComponent(workspace) +
          "&filename=" +
          encodeURIComponent(file.name),
        { method: "POST", body: file },
      ),
    );
    if (!/^image\/(png|jpeg|webp)$/.test(img.mediaType)) throw Error("studio_invalid_image");
    edit((d) => ({ ...d, refs: [...d.refs.filter((i) => i.id !== img.id), { id: img.id, name: file.name }] }));
  };
  const canSend =
    !!draft.text.trim() &&
    !busy &&
    !modeling &&
    (!id || !!data) &&
    (conversation ? !running : !!base && (running ? task?.phase !== "render" : picked === base));
  const submit = () => {
    if (!canSend) return;
    if (!id && (missing.length || roles.some((role) => bindings[role]?.runtime === "native_ai_sdk" && !room)))
      return showSettings();
    if (!running && missing.length) {
      showSettings();
      fail(t("请先选择模型", "Select a model first") + " · " + missing.map((r) => modelName(r, t)).join(", "));
      return;
    }
    const expected = Object.fromEntries(roles.map((r) => [r, bindings[r]!]));
    const recipients = running
      ? ""
      : roles
          .map((role) => {
            const b = expected[role]!;
            return modelName(role, t) + " · " + b.runtime + " / " + b.model;
          })
          .join("\n");
    const warning = conversation
      ? [
          recipients,
          draft.workspaceTools
            ? t(
                "工作区工具逐项审批。批准后会将结果交给请求模型，可能经协作报告传给本轮其他成员。最多调用 ",
                "Each tool needs approval. Results go to the requesting model and may appear in reports to the team. Call limit: ",
              ) + budget
            : mode === "swarm"
              ? t("本轮最多调用 ", "Call limit: ") + budget
              : mode === "orchestrator"
                ? t("本轮计划调用模型 3 次。", "This turn uses three model calls.")
                : t("本轮调用主模型 1 次。", "This turn calls the selected model once."),
          t(
            "将发送本条消息、最近的公开对话和本次附件，可能消耗订阅或 API 额度。继续吗？",
            "Send this message, recent public turns and selected attachments? Subscription or API charges may apply.",
          ),
          ...(draft.documents ?? []).map((d) => d.name),
        ].join("\n\n")
      : t(
          "将按已选角色发送指令和场景图，可能消耗订阅或 API 费用。继续吗？",
          "Share the instruction and scene images with the chosen roles? Subscription or API charges may apply.",
        );
    if (!window.confirm(warning)) return;
    if (!id)
      return void attempt(() => startSession("none", messageBody(draft, expected, { pool, concurrency, budget })));
    void attempt(async () => {
      if (running) await control("append", draft.text);
      else {
        const body = conversation
          ? messageBody(draft, expected, { pool, concurrency, budget })
          : {
              base: base!.id,
              mode: draft.mode,
              pool,
              concurrency,
              budget,
              goal: draft.text,
              objects: draft.objects,
              region: draft.region,
              refs: draft.refs.map((r) => r.id),
              limit,
              confirm: true,
            };
        await dispatchTurn(request, id, conversation ? "messages" : "tasks", body);
        update({ text: "", objects: [], region: undefined, refs: [], documents: [] });
        await refresh();
      }
      if (running) update({ text: "" });
      configure(false);
      if (!narrow && (!conversation || mode !== "direct")) tab("overview");
      else tab("closed");
      fail("");
    });
  };
  function switchTarget(scene: boolean) {
    openMember(undefined);
    update({ target: scene ? "scene" : "conversation" });
    remember("studio-view." + id, scene ? "scene" : "conversation");
    model(false);
    importPanel(false);
    fail("");
  }
  function inspect(id: string) {
    openMember(undefined);
    configure(false);
    tab("overview");
    enlarge(false);
    void refresh(id).catch((e) => fail(String(e)));
  }
  function restore(turn: StudioTask) {
    if (
      (draft.text || draft.refs.length || draft.documents?.length) &&
      !window.confirm(t("替换当前草稿？", "Replace the current draft?"))
    )
      return;
    update({
      text: turn.goal,
      conversationMode: turn.mode,
      documents: turn.documents,
      refs: turn.refs?.map((id, index) => ({ id, name: t("参考图", "Reference") + " " + (index + 1) })) ?? [],
    });
  }
  async function attach(file: File) {
    if (file.type.startsWith("image/")) return upload(file);
    if (
      !conversation ||
      file.size > 16000 ||
      (draft.documents?.length ?? 0) >= 3 ||
      !/\.(txt|md|csv|json|ts|tsx|js|jsx|py|rs|cpp|h|cs|css|html|yaml|yml)$/i.test(file.name)
    )
      throw Error(
        t("支持图片和最多 3 份文本文件，文本每份上限 16 KB。", "Use images or up to 3 text files, 16 KB each."),
      );
    const text = await file.text();
    if (!text || text.includes("\0")) throw Error(t("请选择非空文本文件。", "Choose a nonempty text file."));
    edit((current) => ({ ...current, documents: [...(current.documents ?? []), { name: file.name, text }] }));
  }
  const importForm = (
    <div className="st-import-form">
      <input
        aria-label={t("工程路径", "Project path")}
        placeholder={t("项目内相对路径 · .blend", "Relative path · .blend")}
        value={path}
        onChange={(e) => input(e.target.value)}
      />
      <input
        aria-label={t("相机", "Camera")}
        placeholder={t("当前相机（可指定名称）", "Active camera or name")}
        value={camera}
        onChange={(e) => focus(e.target.value)}
      />
      <p>
        {t(
          "后台模式仅读取可信、已打包的本地工程。不会包含编辑器未保存的改动。",
          "Only use trusted, packed files. Background mode cannot see unsaved edits.",
        )}
      </p>
      <button
        className="primary"
        disabled={busy || running || !data?.blender || !path.trim()}
        onClick={() =>
          void attempt(async () => {
            const v = await request<SceneVersion>(id + "/import", {
              path: path.trim().split("\\").join("/"),
              camera: camera.trim() || undefined,
              request: crypto.randomUUID(),
              confirm: true,
            });
            await load();
            select(v);
            tab(narrow ? "closed" : "overview");
            configure(false);
          })
        }
      >
        {data && !data.blender ? t("未找到 Blender", "Blender unavailable") : t("读取并渲染副本", "Render copy")}
      </button>
    </div>
  );
  const inspector = (
    <div className="st-inspector">
      <h3>
        <Camera size={16} /> {t("场景检查", "Scene inspection")}
      </h3>
      {picked && (
        <>
          <p>
            {picked.report.name} · Blender {picked.report.version}
          </p>
          <p>{picked.source}</p>
          <p>
            {picked.report.frame} f · {picked.report.view} · EV {picked.report.exposure}
          </p>
          <small>SHA-256 · {picked.hash.slice(0, 16)}</small>
          <Editor {...{ t, request, id }} v={picked} attach={(objects) => update({ objects })} />
          {picked.report.objects
            .filter((o) => draft.objects.includes(o.name))
            .map((o) => (
              <details key={o.name}>
                <summary>
                  {o.name} · {o.type}
                </summary>
                <small>
                  {o.collections?.join(" / ")} · {o.parent ?? "—"}
                  <br />
                  {o.dimensions?.join(" × ")} · {o.instances} {t("实例", "instances")}
                  <br />
                  {o.materials?.map((m) => m.name + " × " + m.users).join(", ")}
                  <br />
                  {o.modifiers?.join(" / ")}
                </small>
              </details>
            ))}
        </>
      )}
      <details className="st-import">
        <summary>
          <ChevronDown size={14} />
          {t("导入其他副本", "Import another copy")}
        </summary>
        {importForm}
      </details>
      {picked && (
        <>
          <label>
            {t("选择对象", "Object targets")} · {picked.report.objects.length}
          </label>
          <input
            placeholder={t("搜索名称或类型", "Filter by name or type")}
            value={filter}
            onChange={(e) => search(e.target.value)}
          />
          {picked.report.objects
            .filter((o) => (o.type + " " + o.name).toLowerCase().includes(filter.toLowerCase()))
            .slice(0, 120)
            .map((o) => (
              <button
                className="st-item"
                aria-pressed={draft.objects.includes(o.name)}
                key={o.name}
                onClick={() =>
                  update({
                    objects: draft.objects.includes(o.name)
                      ? draft.objects.filter((n) => n !== o.name)
                      : [...draft.objects, o.name],
                  })
                }
              >
                <Box size={13} />
                {o.name}
                <small>{o.energy !== null ? o.energy + " W" : o.type}</small>
              </button>
            ))}
        </>
      )}
    </div>
  );
  const panel = settings ? (
    <>
      {mode === "swarm" && (
        <div className="st-inspector st-pool">
          <h3>{t("可选成员池", "Worker pool")}</h3>
          {studioWorkers.map((w) => (
            <label key={w}>
              <input
                type="checkbox"
                disabled={running || (!conversation && w === "lookdev") || (pool.length === 1 && pool.includes(w))}
                checked={pool.includes(w)}
                onChange={(e) => pick(e.target.checked ? [...pool, w] : pool.filter((x) => x !== w))}
              />
              {w}
            </label>
          ))}
          <div className="st-row">
            <label>
              {t("并发", "Parallel")}
              <select value={concurrency} onChange={(e) => threads(Number(e.target.value))}>
                {[1, 2, 3, 4].map((i) => (
                  <option key={i}>{i}</option>
                ))}
              </select>
            </label>
            <label>
              {t("调用上限", "Call limit")}
              <select value={budget} onChange={(e) => setBudget(Number(e.target.value))}>
                {[4, 8, 16, 32, 64].map((i) => (
                  <option key={i}>{i}</option>
                ))}
              </select>
            </label>
          </div>
        </div>
      )}
      <Connections {...{ t, id, request, data, load }} mode={mode} />
    </>
  ) : (
    <>
      {task && (
        <>
          {list.length > 1 && (
            <div className="st-inspector">
              <select
                disabled={running}
                aria-label={t("切换任务", "Switch task")}
                value={task.id}
                onChange={(e) => inspect(e.target.value)}
              >
                {list.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.goal.slice(0, 40)}
                  </option>
                ))}
              </select>
            </div>
          )}
          {task.mode === "swarm" ? (
            <Team
              key={task.id}
              selected={person}
              openMember={(role) => {
                openMember({ taskId: task.id, role });
                if (narrow) tab("closed");
              }}
              {...{ t, task, events, request, refresh }}
              jump={(id) => {
                const version = versions.find((v) => v.id === id);
                if (version) select(version);
                if (narrow) tab("closed");
              }}
            />
          ) : (
            <Log {...{ t, task, events }} />
          )}
        </>
      )}
      {!conversation && picked && inspector}
    </>
  );
  return (
    <>
      {id &&
        navigation &&
        createPortal(
          <div className="wb-scene-links">
            {versions.length > 0 && (
              <details open>
                <summary className="wb-section">
                  <span>{t("场景版本", "Versions")}</span>
                  <ChevronDown size={14} />
                </summary>
                {[...versions].reverse().map((v, i) => (
                  <button
                    className="st-version"
                    key={v.id}
                    aria-pressed={!conversation && picked === v}
                    disabled={running && conversation}
                    onClick={() => select(v)}
                  >
                    <Picture hs={hs} path={id + "/images/" + v.image} alt={v.report.camera} />
                    <span>
                      V{versions.length - i}
                      {base === v ? " · " + t("当前基线", "Baseline") : ""}
                      <small>
                        {v.report.camera} ·{" "}
                        {new Date(v.created).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </small>
                    </span>
                  </button>
                ))}
              </details>
            )}
            <button
              className="wb-link"
              onClick={() => {
                configure(true);
                tab("overview");
                enlarge(false);
                onNavigate();
              }}
            >
              <Settings2 size={16} />
              {t("连接与设置", "Connections")}
            </button>
          </div>,
          navigation,
        )}
      <main data-maximized={wide}>
        <StudioHeader
          title={data?.session.title ?? (id ? "…" : t("新对话", "New conversation"))}
          chrome={{
            ...chrome,
            sidebarHidden: wide || chrome.sidebarHidden,
            onToggleSidebar: () => {
              if (!wide || chrome.sidebarHidden) chrome.onToggleSidebar();
              enlarge(false);
              if (narrow) tab("closed");
            },
          }}
        >
          {onCancel && <button onClick={onCancel}>{t("取消", "Cancel")}</button>}
          {person ? null : base ? (
            <div className="st-row st-target">
              <button aria-pressed={conversation} disabled={running} onClick={() => switchTarget(false)}>
                <MessageSquare size={15} />
                {t("对话", "Chat")}
              </button>
              <button aria-pressed={!conversation && !modeling} disabled={running} onClick={() => switchTarget(true)}>
                <Camera size={15} />
                {t("场景", "Scene")}
              </button>
            </div>
          ) : (
            workspace && (
              <button
                aria-pressed={importing}
                disabled={busy || running}
                onClick={() => {
                  if (!id) return void attempt(() => startSession("import"));
                  importPanel(!importing);
                }}
              >
                <FolderInput size={16} />
                {t("导入场景", "Import scene")}
              </button>
            )
          )}
          {!person && base && !conversation && (
            <button aria-pressed={modeling} onClick={() => model(!modeling)}>
              <Box size={16} />
              {t("建模", "Modeling")}
            </button>
          )}
          <div className="st-row">
            {!person && base && !conversation && (
              <button
                disabled={!history[0] || busy}
                title={t("撤回采用", "Undo adoption")}
                onClick={() =>
                  void attempt(async () => {
                    const old = versions.find((v) => v.id === history[0])!;
                    await adopt(old);
                    setHistory(history.slice(1));
                  })
                }
              >
                <RotateCcw size={15} />
              </button>
            )}
            <button
              title={wide ? t("还原布局", "Restore layout") : t("最大化", "Maximize")}
              onClick={() => enlarge(!wide)}
            >
              {wide ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
            <button
              aria-pressed={!wide && pane !== "closed" && paneVisible}
              title={picked || task ? t("协作栏", "Inspector") : t("连接与设置", "Connections")}
              onClick={() => {
                enlarge(false);
                if (!paneVisible) showSettings();
                else tab(pane === "closed" || wide ? "overview" : "closed");
                if (narrow) onNavigate();
              }}
            >
              <PanelRight size={16} />
            </button>
          </div>
        </StudioHeader>
        {person && task ? (
          <MemberConversation
            key={task.id + person}
            {...{ task, events, t, request, refresh }}
            role={person}
            back={() => openMember(undefined)}
          />
        ) : (
          <>
            <div className="st-talk" key={conversation ? "dialogue" : "scene"}>
              {importing && !base && (
                <div className="st-inline-import">
                  <div className="st-row">
                    <h3>{t("导入 Blender 场景", "Import Blender scene")}</h3>
                    <button title={t("关闭", "Close")} onClick={() => importPanel(false)}>
                      <X size={16} />
                    </button>
                  </div>
                  {importForm}
                </div>
              )}
              {conversation ? (
                messages.length ? (
                  <Conversation
                    list={messages}
                    {...{ t, partial, busy, restore, inspect, request, refresh }}
                    project={useStore.getState().workspaces.find((w) => w.id === workspace)?.displayPath ?? workspace}
                    openWorker={(turn, role) => {
                      if (!running || task?.id === turn.id) {
                        openMember({ taskId: turn.id, role });
                        if (task?.id !== turn.id) void refresh(turn.id).catch((e) => fail(String(e)));
                      }
                    }}
                    send={(a) => void attempt(() => control(a))}
                  />
                ) : (
                  !importing && (
                    <div className="st-blank st-intro">
                      <SceneMark />
                      <h2>{t("今天想做什么？", "What would you like to work on?")}</h2>
                      <p>
                        {t(
                          "直接提问、讨论想法，或邀请多个模型一起工作。",
                          "Ask a question, explore an idea or work with several models.",
                        )}
                      </p>
                      {!id && (
                        <SceneStart
                          {...{ workspace, title, room, setRoom, setTitle, onProject, onNewRoom, t, busy, fail }}
                          start={() => void attempt(() => startSession("none"))}
                        />
                      )}
                    </div>
                  )
                )
              ) : modeling && base ? (
                <Lantern {...{ hs, t, id, request }} base={base.id} mode={draft.mode} goal={draft.text} />
              ) : picked ? (
                <>
                  <div className="st-caption">
                    <span className="st-dot" /> Blender · {t("后台渲染", "Background render")}
                  </div>
                  <Art
                    key={picked.id}
                    {...{ hs, t, prev }}
                    busy={busy || running}
                    session={id}
                    v={picked}
                    region={draft.region}
                    mark={(region) => update({ region })}
                    isBase={base === picked}
                    adopt={() => void attempt(() => adopt(picked))}
                  />
                  {sceneTask && (
                    <Summary task={sceneTask} {...{ t, busy }} send={(a) => void attempt(() => control(a))} />
                  )}
                </>
              ) : null}
            </div>
            <StudioComposer
              {...{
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
              }}
              attach={(file) => void attempt(() => attach(file))}
              stop={() => void attempt(() => control("cancel"))}
            />
          </>
        )}
      </main>
      {!wide && pane !== "closed" && paneVisible && (
        <>
          <button className="st-shade" aria-label="Close" onClick={() => tab("closed")} />
          <div className="st-dock" style={{ "--workspace-dock-width": size + "px" } as CSSProperties}>
            <WorkspaceDock
              handshake={hs}
              workspaceId={workspace}
              mode={pane}
              overview={
                <>
                  {(picked || task) && (settings || !conversation) && (
                    <div className="st-row st-switch">
                      <button aria-pressed={!settings} onClick={() => configure(false)}>
                        {conversation ? t("协作", "Activity") : t("场景", "Scene")}
                      </button>
                      <button aria-pressed={settings} onClick={() => configure(true)}>
                        {t("模型", "Models")}
                      </button>
                    </div>
                  )}
                  {panel}
                </>
              }
              onSelect={tab}
              onClose={() => tab("closed")}
              resize={
                narrow
                  ? undefined
                  : {
                      size,
                      min: 300,
                      max: Math.max(300, Math.floor(innerWidth * 0.42)),
                      label: t("调整协作栏", "Resize inspector"),
                      onResize: resize,
                      onCommit: (n) => localStorage.setItem("studio-width", String(n)),
                    }
              }
            />
          </div>
        </>
      )}
    </>
  );
}
