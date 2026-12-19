import {
  studioParticipants,
  studioWorkers,
  type SceneVersion,
  type StudioBinding,
  type StudioConversation,
  type StudioRole,
  type StudioSession,
  type StudioTask,
  type StudioTurnMode,
  type StudioWorker,
} from "@socrates/core";
import {
  Box,
  Camera,
  ChevronDown,
  FolderInput,
  FolderTree,
  Maximize2,
  MessageSquare,
  Minimize2,
  PanelRight,
  RotateCcw,
  Settings2,
  X,
} from "lucide-react";
import { Activity, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { ConfirmationDialog } from "../foundation";
import { clampPanelSize } from "../layout/panelResize";
import { useStorePick } from "../selectors";
import { useStore, useT } from "../store";
import { requireOk, sidecarFetch, type Handshake } from "../transport";
import type { WindowToolbarMode } from "../window/windowChrome";
import WindowRoomToolbar from "../window/WindowRoomToolbar";
import { recall, remember, restoredScene } from "../work/workbench";
import WorkspaceDock from "../workspace/WorkspaceDock";
import type { WorkspaceDockMode } from "../workspace/workspaceDockState";
import { Art, Picture } from "./Art";
import { Conversation } from "./Conversation";
import { Editor, Lantern } from "./Lantern";
import { MemberConversation } from "./MemberConversation";
import {
  api,
  boundModels,
  dispatchTurn,
  draftFor,
  isConversation,
  messageBody,
  modelName,
  notice,
  type Draft,
  type Lang,
  type View,
} from "./model";
import { active, Connections, Log, Summary, useRuns } from "./Runs";
import SceneStart, { SceneMark } from "./SceneStart";
import { ConversationList } from "./ConversationList";
import { StudioComposer } from "./StudioComposer";
import { Team } from "./Team";
import {
  isToolsEnabled,
  resolveDraftToolPolicy,
  shouldAutoApproveStudioTool,
  stepApprovalKey,
  windowToolGrants,
  useStudioPreferences,
  type StudioToolPolicy,
} from "./toolPolicy";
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
  const [scenes, list] = useState<StudioConversation[]>([]);
  const [selected, select] = useState("");
  const [error, fail] = useState("");
  const [loading, wait] = useState(!!workspace);
  const [attempt, retry] = useState(0);
  const [creating, create] = useState(false);
  const storageKey = "studio-current." + workspace;

  useEffect(() => {
    if (!workspace) return;
    let activeFlag = true;
    wait(true);
    fail("");
    void request<StudioConversation[]>("sessions?workspace=" + encodeURIComponent(workspace))
      .then((rows) => {
        if (!activeFlag) return;
        list(rows);
        select(restoredScene(rows.filter(s=>!s.archived), recall(storageKey)));
      })
      .catch((cause) => {
        if (activeFlag) fail(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (activeFlag) wait(false);
      });
    return () => {
      activeFlag = false;
    };
  }, [request, workspace, storageKey, attempt]);

  // ⌘⇧N / Ctrl+Shift+N starts a fresh conversation quickly.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "n") {
        event.preventDefault();
        create(true);
        onNavigate();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onNavigate]);

  const change = (id: string) => {
    select(id);
    remember(storageKey, id);
    remember("socrates.studio.project", workspace);
    create(false);
    onNavigate();
  };

  const project = workspaces.find((item) => item.id === workspace);
  const probeSessionId = selected || scenes.find(s=>!s.archived)?.id;
  const refreshLibrary = useCallback(async(next?:{id:string;workspaceId:string})=>{
    if(!workspace)return;
    if(next && next.workspaceId!==workspace){
      remember("studio-current."+next.workspaceId,next.id);
      onProject(next.workspaceId);
      return;
    }
    const rows=await request<StudioConversation[]>("sessions?workspace="+encodeURIComponent(workspace));
    list(rows);
    const available=rows.filter(s=>!s.archived);
    if(next){
      select(next.id);
      remember(storageKey,next.id);
      create(false);
      onNavigate();
    }else{
      select(current=>restoredScene(available,current));
    }
  },[request,workspace,storageKey,onProject,onNavigate]);
  useEffect(()=>{
    if(!workspace)return;
    const update=()=>void refreshLibrary().catch(()=>{});
    window.addEventListener("focus",update);
    return ()=>window.removeEventListener("focus",update);
  },[refreshLibrary,workspace]);

  return (
    <div className="st st-surface">
      {navigation &&
        workspace &&
        createPortal(
          <ConversationList rows={scenes} workspace={project} request={request} selected={creating?"":selected}
            change={change} newConversation={()=>{create(true);onNavigate();}} refresh={refreshLibrary}/>,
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
                  <button type="button" className="primary" onClick={() => retry((value) => value + 1)}>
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
            probeSessionId={probeSessionId}
            t={t}
            onCancel={selected ? () => create(false) : undefined}
            onCreate={async (next) => {
              if (!workspace) {
                remember("studio-current." + next.workspaceId, next.id);
                remember("socrates.studio.project", next.workspaceId);
                await useStore.getState().loadWorkspaces();
                onProject(next.workspaceId);
              } else {
                list((rows) => [...rows.filter(s=>s.pinned), {...next,pinned:false,archived:false,unread:false,section:null}, ...rows.filter(s=>!s.pinned)]);
                change(next.id);
              }
            }}
          />
        ))}
      {selected && (
        <Activity mode={creating ? "hidden" : "visible"}>
          <Session key={selected} {...props} displayTitle={scenes.find(s=>s.id===selected)?.title} id={selected} probeSessionId={selected} t={t} />
        </Activity>
      )}
    </div>
  );
}

function Session({
  hs,
  id,
  probeSessionId,
  displayTitle,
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
}: StudioProps & {
  id: string;
  probeSessionId?: string;
  displayTitle?: string;
  t: Lang;
  onCreate?: (next: StudioSession) => Promise<void>;
  onCancel?: () => void;
}) {
  const { workspaces } = useStorePick("workspaces");
  const { defaultToolPolicy, confirmBeforeSend, setDefaultToolPolicy } = useStudioPreferences();
  const [title, setTitle] = useState("");
  const [room, setRoom] = useState("");
  const draftKey = id || "new." + workspace;
  const [importing, importPanel] = useState(false);
  const [initialPane] = useState(() => id && sessionStorage.getItem("studio-focus." + id));
  const request = useMemo(() => api(hs), [hs]);
  const [data, set] = useState<View>();
  const [defaults, setDefaults] = useState<Omit<View["settings"], "session">>();

  const loadDefaults = useCallback(async () => {
    const result = await request<Omit<View["settings"], "session">>(
      "defaults" + (workspace ? "?workspace=" + encodeURIComponent(workspace) : ""),
    );
    setDefaults(result);
  }, [workspace, request]);

  useEffect(() => {
    if (id) return;
    let alive = true;
    void loadDefaults().catch((e) => {
      if (alive) fail(String(e));
    });
    return () => {
      alive = false;
    };
  }, [id, loadDefaults]);

  const [busy, working] = useState(false);
  const [error, fail] = useState("");
  const [current, choose] = useState("");
  const [path, input] = useState("");
  const [camera, focus] = useState("");
  const [pendingConfirm, setPendingConfirm] = useState<{ title: string; description: string; onConfirm: () => void } | null>(null);
  const [pendingRestore, setPendingRestore] = useState<StudioTask | null>(null);

  const [draft, edit] = useState<Draft>(() => {
    const storedRaw = sessionStorage.getItem("studio." + draftKey);
    const initial = draftFor(draftKey);
    if (!storedRaw && defaultToolPolicy !== "off") {
      initial.toolPolicy = defaultToolPolicy;
      initial.workspaceTools = true;
    }
    if (!initial.target && id && recall("studio-view." + id) === "conversation") initial.target = "conversation";
    return initial;
  });

  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    let frame = 0;
    const onResize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setViewportWidth(window.innerWidth));
    };
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  const [wide, enlarge] = useState(false);
  const [pane, tab] = useState<WorkspaceDockMode>(() => (window.innerWidth >= 980 ? "overview" : "closed"));
  const [size, resize] = useState(() => Number(localStorage.getItem("studio-width")) || 400);
  const maxDockWidth = Math.max(300, Math.floor(viewportWidth * 0.42));
  const clampedDockWidth = clampPanelSize(size, 300, maxDockWidth);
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
  }, [id, load]);

  useEffect(() => {
    sessionStorage.setItem("studio." + draftKey, JSON.stringify(draft));
  }, [draft, draftKey]);

  const update = useCallback((patch: Partial<Draft>) => edit((old) => ({ ...old, ...patch })), []);

  const toolPolicy = resolveDraftToolPolicy(draft);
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

  async function startSession(
    focusPane: "settings" | "import" | "none",
    firstTurn?: ReturnType<typeof messageBody>,
    initialBinding?: { role: StudioRole; binding: StudioBinding },
  ) {
    if (!onCreate) return undefined;
    const session = await request<StudioSession>("sessions", {
      workspace: workspace || null,
      room: room || null,
      title: title.trim() || draft.text.trim().split("\n")[0]?.slice(0, 48) || t("新对话", "New conversation"),
    });
    if (initialBinding) {
      await request(
        session.id + "/bindings",
        { level: "session", bindings: { [initialBinding.role]: initialBinding.binding } },
        "PUT",
      );
    }
    sessionStorage.setItem("studio." + session.id, JSON.stringify(draft));
    sessionStorage.removeItem("studio." + draftKey);
    if (focusPane !== "none") sessionStorage.setItem("studio-focus." + session.id, focusPane);
    if (firstTurn) {
      try {
        const sent = await dispatchTurn(request, session.id, "messages", firstTurn);
        windowToolGrants.set(sent, toolPolicy);
        sessionStorage.setItem(
          "studio." + session.id,
          JSON.stringify({ ...draft, text: "", documents: [], refs: [], target: "conversation" }),
        );
      } catch (e) {
        sessionStorage.setItem("studio-first-error." + session.id, String(e));
      }
    }
    await onCreate(session);
    return session.id;
  }

  function showSettings() {
    if (!id) return void attempt(async () => { await startSession("settings"); });
    configure(true);
    tab("overview");
    enlarge(false);
    onNavigate();
  }

  const { task, events, control, refresh, list, partial } = useRuns(hs, id, request, load, choose, fail);
  const taskPolicy = windowToolGrants.policy(task);
  const handleChangeToolPolicy = useCallback(
    (nextPolicy: StudioToolPolicy) => {
      if (task?.status === "running") windowToolGrants.set(task, nextPolicy);
      setDefaultToolPolicy(nextPolicy);
      update({ toolPolicy: nextPolicy, workspaceTools: isToolsEnabled(nextPolicy) });
    },
    [task, setDefaultToolPolicy, update],
  );

  const [member, openMember] = useState<{ taskId: string; role: StudioRole }>();
  const person =
    member && task?.mode === "swarm" && member.taskId === task.id && task.roles[member.role] ? member.role : undefined;
  const [selectedPool, pick] = useState<StudioWorker[]>(["lookdev", "technical_artist"]);
  const [concurrency, threads] = useState(3);
  const [budget, setBudget] = useState(32);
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
  const leadRole = roles[0]!;
  const bindings = boundModels(data ?? (defaults ? { settings: { ...defaults, session: {} } } : undefined));
  const lead = bindings[leadRole];
  const missing = roles.filter((role) => !bindings[role]);
  const messages = useMemo(() => list.filter((row) => row.base === null), [list]);
  const sceneTask = task?.base ? task : list.find((row) => row.base);
  const paneVisible = (!!id && !!(picked || settings || task)) || (!!workspace && (pane === "files" || pane === "diff"));
  const toggleFiles = useCallback(() => {
    if (!workspace) return;
    enlarge(false);
    tab(current => current === "files" && !wide ? "closed" : "files");
    if (narrow) onNavigate();
  }, [workspace, wide, narrow, onNavigate]);
  useEffect(() => {
    if (!workspace) return;
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || !event.shiftKey || event.altKey || event.key.toLowerCase() !== "e" ||
        event.defaultPrevented || event.isComposing || event.repeat || document.querySelector('[role="dialog"],[role="menu"]')) return;
      event.preventDefault();
      toggleFiles();
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [workspace, toggleFiles]);
  const prev =
    versions.find((v) => v.id === picked?.parent) ??
    (picked !== base ? base : versions.filter((v) => v !== picked).slice(-1)[0]);

  // Frontend-driven auto-approval controller for Auto Read / Auto tool policies.
  // Reuses the exact backend preview + decide endpoints with strict per-step deduplication.
  const autoInFlightRef = useRef(new Set<string>());
  const autoFailedRef = useRef(new Set<string>());
  const [autoApprovingKeys, setAutoApprovingKeys] = useState<Set<string>>(() => new Set());
  const effectiveAutoKeys = useMemo(() => {
    const next = new Set(autoApprovingKeys);
    if (task?.status === "running" && task.toolSteps?.length) {
      for (const step of task.toolSteps) {
        if (shouldAutoApproveStudioTool(taskPolicy, step)) {
          const key = stepApprovalKey(task.id, task.epoch, step.id);
          if (!autoFailedRef.current.has(key)) next.add(key);
        }
      }
    }
    return next;
  }, [autoApprovingKeys, task, taskPolicy]);

  useEffect(() => {
    if (!id || !task || task.status !== "running" || !task.toolSteps?.length) return;
    const candidates = task.toolSteps.filter((step) => {
      if (!shouldAutoApproveStudioTool(taskPolicy, step)) return false;
      const key = stepApprovalKey(task.id, task.epoch, step.id);
      return !autoInFlightRef.current.has(key) && !autoFailedRef.current.has(key);
    });
    if (!candidates.length) return;

    for (const step of candidates) {
      const key = stepApprovalKey(task.id, task.epoch, step.id);
      autoInFlightRef.current.add(key);
      setAutoApprovingKeys((prevSet) => new Set(prevSet).add(key));
      const toolPath = task.session + "/tasks/" + task.id + "/tools";
      void (async () => {
        try {
          await request<{ preview: string }>(toolPath + "/" + step.id);
          if (!shouldAutoApproveStudioTool(windowToolGrants.policy(task), step)) return;
          await request(toolPath, { id: step.id, epoch: task.epoch, decision: "allow" });
          await refresh(task.id);
        } catch (e) {
          autoFailedRef.current.add(key);
          fail(String(e));
        } finally {
          autoInFlightRef.current.delete(key);
          setAutoApprovingKeys((prevSet) => {
            if (!prevSet.has(key)) return prevSet;
            const next = new Set(prevSet);
            next.delete(key);
            return next;
          });
        }
      })();
    }
  }, [id, task, taskPolicy, request, refresh]);

  const onSelectLeadModel = useCallback(
    async (binding: StudioBinding) => {
      if (id) {
        const nextBindings = { ...data?.settings.session, [leadRole]: binding };
        await request(id + "/bindings", { level: "session", bindings: nextBindings }, "PUT");
        await load();
        return;
      }
      if (probeSessionId) {
        const level = workspace ? "project" : "global";
        const currentLevel = (level === "project" ? defaults?.project : defaults?.global) ?? {};
        await request(probeSessionId + "/bindings", { level, bindings: { ...currentLevel, [leadRole]: binding } }, "PUT");
        await loadDefaults();
        return;
      }
      await startSession("none", undefined, { role: leadRole, binding });
    },
    [id, data?.settings.session, leadRole, request, load, probeSessionId, workspace, defaults, loadDefaults],
  );

  const onEnsureProbeSession = useCallback(async () => {
    if (id) return id;
    if (probeSessionId) return probeSessionId;
    return startSession("none");
  }, [id, probeSessionId]);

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

  const adopt = async (v: SceneVersion, recordHistory = true) => {
    await request(id + "/promote", { base: base?.id, target: v.id });
    if (recordHistory && base) setHistory((h) => [base.id, ...h]);
    select(v);
    await load();
  };

  const upload = async (file: File) => {
    if (!id) throw Error(t("请先发送首条消息或创建会话后再附加图片。", "Send a message or create the session before attaching images."));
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

  const executeSubmit = (expected: Record<string, StudioBinding>) => {
    if (!id)
      return void attempt(async () => {
        await startSession("none", messageBody(draft, expected, { pool, concurrency, budget }));
      });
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
        const sent = await dispatchTurn(request, id, conversation ? "messages" : "tasks", body);
        windowToolGrants.set(sent, toolPolicy);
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

    if (confirmBeforeSend) {
      const recipients = running
        ? ""
        : roles
            .map((role) => {
              const b = expected[role]!;
              return modelName(role, t) + " · " + b.runtime + " / " + b.model;
            })
            .join("  |  ");
      const description = conversation
        ? [
            recipients,
            draft.workspaceTools
              ? t("已开启工作区工具 · 调用上限 ", "Workspace tools active · Call limit: ") + budget
              : mode === "swarm"
                ? t("Swarm 协作 · 最多调用 ", "Swarm mode · Call limit: ") + budget
                : mode === "orchestrator"
                  ? t("Orchestrator 协作 · 计划调用 3 次", "Orchestrator mode · 3 model calls")
                  : t("Direct 对话 · 调用主模型 1 次", "Direct mode · 1 model call"),
            t("将发送本条消息、近期公开对话和本次附件。", "Sends this message, recent public turns and attachments."),
          ]
            .filter(Boolean)
            .join("\n")
        : t(
            "将按已选角色发送指令和场景图，可能消耗订阅或 API 费用。",
            "Shares this instruction and scene images with the selected roles.",
          );
      setPendingConfirm({
        title: t("确认发送本轮请求", "Send this turn?"),
        description,
        onConfirm: () => {
          setPendingConfirm(null);
          executeSubmit(expected);
        },
      });
      return;
    }

    executeSubmit(expected);
  };

  function switchTarget(scene: boolean) {
    openMember(undefined);
    update({ target: scene ? "scene" : "conversation" });
    remember("studio-view." + id, scene ? "scene" : "conversation");
    model(false);
    importPanel(false);
    fail("");
  }

  function inspect(taskId: string) {
    openMember(undefined);
    configure(false);
    tab("overview");
    enlarge(false);
    void refresh(taskId).catch((e) => fail(String(e)));
  }

  function applyRestore(turn: StudioTask) {
    update({
      text: turn.goal,
      conversationMode: turn.mode,
      documents: turn.documents,
      refs: turn.refs?.map((refId, index) => ({ id: refId, name: t("参考图", "Reference") + " " + (index + 1) })) ?? [],
    });
  }

  function restore(turn: StudioTask) {
    if (draft.text.trim() || draft.refs.length || draft.documents?.length) {
      setPendingRestore(turn);
      return;
    }
    applyRestore(turn);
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
    edit((currentDraft) => ({
      ...currentDraft,
      documents: [...(currentDraft.documents ?? []), { name: file.name, text }],
    }));
  }

  const projectDisplayPath = workspaces.find((w) => w.id === workspace)?.displayPath ?? workspace;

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
        type="button"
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
                type="button"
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
              jump={(targetId) => {
                const version = versions.find((v) => v.id === targetId);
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

  const starters = [
    {
      label: t("梳理项目架构与关键文件", "Map project architecture"),
      prompt: t("请梳理当前项目的核心目录结构、架构分层与关键入口文件。", "Map the project directory structure, architecture layers, and key entry points."),
      policy: "auto_read" as StudioToolPolicy,
    },
    {
      label: t("评审方案并找潜在风险", "Review design & risks"),
      prompt: t("我需要从架构、性能和边界条件三个维度评审一个设计方案，请先问我几个关键问题。", "Help me review a design across architecture, performance, and edge cases."),
      policy: undefined,
    },
    {
      label: t("启动 Swarm 多角色协作", "Launch Swarm review"),
      prompt: t("请分派视觉与技术两个角度并行分析这个场景的优化方案，并汇总为可执行清单。", "Run parallel visual and technical reviews and synthesize an actionable plan."),
      mode: "swarm" as StudioTurnMode,
    },
  ];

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
                    type="button"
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
            <div className="wb-scene-links__footer">
              <button
                type="button"
                className="wb-link"
                aria-current={settings && pane === "overview" ? "page" : undefined}
                onClick={() => {
                  configure(true);
                  tab("overview");
                  enlarge(false);
                  onNavigate();
                }}
              >
                <Settings2 size={15} />
                <span>{t("模型与连接", "Models & connections")}</span>
              </button>
            </div>
          </div>,
          navigation,
        )}
      <main data-maximized={wide}>
        <StudioHeader
          title={displayTitle ?? data?.session.title ?? (id ? "…" : t("新对话", "New conversation"))}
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
          {onCancel && (
            <button type="button" onClick={onCancel}>
              {t("取消", "Cancel")}
            </button>
          )}
          {person ? null : base ? (
            <div className="st-row st-target">
              <button type="button" aria-pressed={conversation} disabled={running} onClick={() => switchTarget(false)}>
                <MessageSquare size={15} />
                {t("对话", "Chat")}
              </button>
              <button
                type="button"
                aria-pressed={!conversation && !modeling}
                disabled={running}
                onClick={() => switchTarget(true)}
              >
                <Camera size={15} />
                {t("场景", "Scene")}
              </button>
            </div>
          ) : (
            workspace && (
              <button
                type="button"
                aria-pressed={importing}
                disabled={busy || running}
                onClick={() => {
                  if (!id) return void attempt(async () => { await startSession("import"); });
                  importPanel(!importing);
                }}
              >
                <FolderInput size={16} />
                {t("导入场景", "Import scene")}
              </button>
            )
          )}
          {!person && base && !conversation && (
            <button type="button" aria-pressed={modeling} onClick={() => model(!modeling)}>
              <Box size={16} />
              {t("建模", "Modeling")}
            </button>
          )}
          <div className="st-row">
            {!person && base && !conversation && (
              <button
                type="button"
                disabled={!history[0] || busy}
                title={t("撤回采用", "Undo adoption")}
                onClick={() =>
                  void attempt(async () => {
                    const targetId = history[0];
                    const old = versions.find((v) => v.id === targetId);
                    if (!old) return;
                    await adopt(old, false);
                    setHistory((h) => h.slice(1));
                  })
                }
              >
                <RotateCcw size={15} />
              </button>
            )}
            {workspace && (
              <button
                type="button"
                title={t("项目文件", "Project files")}
                aria-label={t("项目文件", "Project files")}
                aria-keyshortcuts="Control+Shift+E Meta+Shift+E"
                aria-pressed={!wide && pane === "files"}
                onClick={toggleFiles}
              >
                <FolderTree size={16} />
              </button>
            )}
            <button
              type="button"
              title={wide ? t("还原布局", "Restore layout") : t("专注模式", "Focus mode")}
              onClick={() => enlarge(!wide)}
            >
              {wide ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
            <button
              type="button"
              aria-pressed={!wide && pane !== "closed" && paneVisible}
              title={picked || task ? t("协作栏", "Inspector") : t("模型与连接", "Models & connections")}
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
                    <button type="button" title={t("关闭", "Close")} onClick={() => importPanel(false)}>
                      <X size={16} />
                    </button>
                  </div>
                  {importForm}
                </div>
              )}
              {conversation ? (
                messages.length || data?.inherited?.length ? (
                  <Conversation
                    list={messages}
                    inherited={data?.inherited}
                    {...{ t, partial, busy, restore, inspect, request, refresh }}
                    toolPolicy={taskPolicy}
                    autoApprovingKeys={effectiveAutoKeys}
                    onChangeToolPolicy={handleChangeToolPolicy}
                    project={projectDisplayPath}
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
                          "直接输入问题开始工作，或在底部切换协作模式、模型与工具自动审批策略。",
                          "Start typing below, or adjust mode, model, and tool approval policy right in the composer.",
                        )}
                      </p>
                      <div className="st-starters">
                        {starters.map((item) => (
                          <button
                            type="button"
                            key={item.label}
                            onClick={() => {
                              update({
                                text: item.prompt,
                                ...(item.mode ? { conversationMode: item.mode } : {}),
                              });
                              if (item.policy) handleChangeToolPolicy(item.policy);
                            }}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                      {!id && (
                        <SceneStart
                          {...{ workspace, title, room, setRoom, setTitle, onProject, onNewRoom, t, busy, fail }}
                          start={() => void attempt(async () => { await startSession("none"); })}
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
                probeSessionId,
                request,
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
                onSelectLeadModel,
                onEnsureProbeSession,
                update,
                error,
                fail,
                submit,
                showSettings,
              }}
              nativeConnection={data?.native}
              onChangeToolPolicy={handleChangeToolPolicy}
              attach={(file) => void attempt(() => attach(file))}
              stop={() => void attempt(() => control("cancel"))}
            />
          </>
        )}
      </main>
      {!wide && pane !== "closed" && paneVisible && (
        <>
          <button type="button" className="st-shade" aria-label="Close" onClick={() => tab("closed")} />
          <div className="st-dock" style={{ "--workspace-dock-width": clampedDockWidth + "px" } as CSSProperties}>
            <WorkspaceDock
              handshake={hs}
              workspaceId={workspace}
              mode={pane}
              overview={
                <>
                  {(picked || task) && (settings || !conversation) && (
                    <div className="st-row st-switch">
                      <button type="button" aria-pressed={!settings} onClick={() => configure(false)}>
                        {conversation ? t("协作", "Activity") : t("场景", "Scene")}
                      </button>
                      <button type="button" aria-pressed={settings} onClick={() => configure(true)}>
                        {t("模型", "Models")}
                      </button>
                    </div>
                  )}
                  {panel}
                </>
              }
              onSelect={(next) => next === "overview" && !picked && !task ? showSettings() : tab(next)}
              onClose={() => tab("closed")}
              resize={
                narrow
                  ? undefined
                  : {
                      size: clampedDockWidth,
                      min: 300,
                      max: maxDockWidth,
                      label: t("调整协作栏", "Resize inspector"),
                      onResize: resize,
                      onCommit: (n) => localStorage.setItem("studio-width", String(n)),
                    }
              }
            />
          </div>
        </>
      )}
      <ConfirmationDialog
        open={pendingConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setPendingConfirm(null);
        }}
        title={pendingConfirm?.title ?? ""}
        description={pendingConfirm?.description ?? ""}
        confirmLabel={t("继续发送", "Send")}
        cancelLabel={t("取消", "Cancel")}
        onConfirm={() => pendingConfirm?.onConfirm()}
      />
      <ConfirmationDialog
        open={pendingRestore !== null}
        onOpenChange={(open) => {
          if (!open) setPendingRestore(null);
        }}
        title={t("替换当前草稿？", "Replace current draft?")}
        description={t(
          "输入框里已有未发送的内容，放回这条提问将覆盖当前草稿。",
          "You already have text or attachments in the composer. Restoring will replace them.",
        )}
        confirmLabel={t("替换草稿", "Replace")}
        cancelLabel={t("取消", "Cancel")}
        onConfirm={() => {
          if (pendingRestore) applyRestore(pendingRestore);
          setPendingRestore(null);
        }}
      />
    </>
  );
}
