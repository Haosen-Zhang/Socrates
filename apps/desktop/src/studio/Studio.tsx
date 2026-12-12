import { Lantern, Editor } from "./Lantern";
import { Team } from "./Team";
import { studioWorkers, type StudioWorker } from "@socrates/core";
import { Connections, Summary, active, Log, useRuns } from "./Runs";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  Box,
  Camera,
  ChevronLeft,
  Columns2,
  FolderOpen,
  ImagePlus,
  Maximize2,
  Minimize2,
  PanelLeft,
  PanelRight,
  Plus,
  RotateCcw,
  Settings2,
  X,
} from "lucide-react";
import { type SceneVersion } from "@socrates/core";
import { useStorePick } from "../selectors";
import { sidecarFetch, requireOk, type Handshake } from "../transport";
import WorkspaceDock from "../workspace/WorkspaceDock";
import type { WorkspaceDockMode } from "../workspace/workspaceDockState";
import { Art, Picture } from "./Art";
import { api, draftFor, type View, type Draft, type Lang } from "./model";
import "./studio.css";

export function Studio({ hs, project, close }: { hs: Handshake; project: string | null; close: () => void }) {
  const { lang, workspaces, registerWorkspacePath, sessions, currentSessionId } = useStorePick(
    "lang",
    "workspaces",
    "registerWorkspacePath",
    "sessions",
    "currentSessionId",
  );
  const ref = useRef<HTMLDialogElement>(null);
  const t: Lang = useCallback((zh, en) => (lang === "en" ? en : zh), [lang]);
  const request = useMemo(() => api(hs), [hs]);
  const [workspace, choose] = useState(project ?? workspaces.find((w) => !w.archived)?.id ?? "");
  const [left, showLeft] = useState(window.innerWidth >= 1100);
  const [rooms, list] = useState<{ id: string; title: string }[]>([]);
  const [selected, select] = useState("");
  const [error, fail] = useState("");
  const [room, setRoom] = useState("");
  const available = sessions.filter((s) => s.kind === "cowork" && s.workspaceId === workspace);
  const [title, setTitle] = useState("");
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    let active = true;
    list([]);
    select("");
    fail("");
    setRoom(available.some((r) => r.id === currentSessionId) ? (currentSessionId ?? "") : "");
    if (workspace)
      void request<typeof rooms>("sessions?workspace=" + encodeURIComponent(workspace))
        .then((rows) => {
          if (active) {
            list(rows);
            select(
              rows.find((s) => s.id === sessionStorage.getItem("studio-current." + workspace))?.id ?? rows[0]?.id ?? "",
            );
            if (!rows.length) showLeft(true);
          }
        })
        .catch((e) => {
          if (active) fail(String(e));
        });
    return () => {
      active = false;
    };
  }, [request, workspace]);
  const change = (id: string) => {
    select(id);
    sessionStorage.setItem("studio-current." + workspace, id);
    if (innerWidth < 1100) showLeft(false);
  };
  const create = async () => {
    const s = await request<{ id: string; title: string }>("sessions", {
      workspace,
      title: title.trim() || t("场景会话 ", "Scene ") + (rooms.length + 1),
      room: room || null,
    });
    list([s, ...rooms]);
    change(s.id);
    setTitle("");
  };
  const navigation = (
    <>
      <header>
        <button onClick={close} title={t("返回 Work", "Back to Work")}>
          <ChevronLeft size={17} /> Work
        </button>
        <strong>Socrates</strong>
      </header>
      <div className="st-pad">
        <label>{t("项目", "Project")}</label>
        <div className="st-row">
          <select aria-label={t("项目", "Project")} value={workspace} onChange={(e) => choose(e.target.value)}>
            <option value="" disabled>
              {t("选择工作区", "Choose workspace")}
            </option>
            {workspaces
              .filter((w) => !w.archived)
              .map((w) => (
                <option key={w.id} value={w.id}>
                  {w.label}
                </option>
              ))}
          </select>
          <button
            title={t("打开项目", "Open project")}
            onClick={() =>
              void open({ directory: true, multiple: false })
                .then(async (p) => {
                  if (p) choose((await registerWorkspacePath(p)).id);
                })
                .catch((e) => fail(String(e)))
            }
          >
            <FolderOpen size={17} />
          </button>
        </div>
        <label>{t("场景会话", "Scene sessions")}</label>
        {rooms.map((s) => (
          <button key={s.id} className="st-item" aria-pressed={selected === s.id} onClick={() => change(s.id)}>
            <Box size={14} />
            {s.title}
          </button>
        ))}
        <details open={!rooms.length}>
          <summary>
            <Plus size={14} /> {t("新建会话", "New session")}
          </summary>
          <input placeholder={t("名称", "Title")} value={title} onChange={(e) => setTitle(e.target.value)} />
          <select aria-label="Work room" value={room} onChange={(e) => setRoom(e.target.value)}>
            <option value="">{t("外部运行时 · 无需 API", "External only · no API")}</option>
            {available.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
          <button disabled={!workspace} className="primary" onClick={() => void create().catch((e) => fail(String(e)))}>
            {t("创建", "Create")}
          </button>
        </details>
        {error && <p role="alert">{error}</p>}
      </div>
    </>
  );
  return (
    <dialog
      className="st"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      {selected ? (
        <Session key={selected} {...{ hs, id: selected, workspace, t, navigation, left, showLeft, close }} />
      ) : (
        <>
          <aside className="st-left">{navigation}</aside>
          <main>
            <header>
              <strong>{t("场景工作台", "Scene studio")}</strong>
              <button onClick={close}>
                <X />
              </button>
            </header>
            <div className="st-blank">
              <Box size={38} />
              <h2>{t("开始一个场景", "Start a scene")}</h2>
              <p>
                {t(
                  "选择项目并创建场景会话。已有 Work 房间可使用原成员的 Native 模型。",
                  "Select a project and create a scene session. Link a Work room to use its Native models.",
                )}
              </p>
            </div>
          </main>
        </>
      )}
    </dialog>
  );
}

function Session({
  hs,
  id,
  workspace,
  t,
  navigation,
  left,
  showLeft,
  close,
}: {
  hs: Handshake;
  id: string;
  workspace: string;
  t: Lang;
  navigation: React.ReactNode;
  left: boolean;
  showLeft: (v: boolean) => void;
  close: () => void;
}) {
  const request = useMemo(() => api(hs), [hs]);
  const [data, set] = useState<View>();
  const [busy, working] = useState(false),
    [error, fail] = useState("");
  const [current, choose] = useState(""),
    [path, input] = useState(""),
    [camera, focus] = useState("");
  const [draft, edit] = useState<Draft>(() => draftFor(id));
  const [wide, enlarge] = useState(false);
  const [pane, tab] = useState<WorkspaceDockMode>(innerWidth >= 980 ? "overview" : "closed");
  const [size, resize] = useState(Number(localStorage.getItem("studio-width")) || 400);
  const [modeling, model] = useState(false);
  const [settings, configure] = useState(false);
  const [narrow, compact] = useState(innerWidth < 980);
  const [filter, search] = useState("");
  const [history, remember] = useState<string[]>([]);
  const load = useCallback(async () => {
    const d = await request<View>(id);
    if (d.session.workspaceId !== workspace) throw Error("studio_project_changed");
    set(d);
  }, [id, workspace, request]);
  useEffect(() => {
    const change = () => {
      compact(innerWidth < 980);
      if (innerWidth < 980) {
        tab("closed");
        showLeft(false);
      }
    };
    window.addEventListener("resize", change);
    return () => window.removeEventListener("resize", change);
  }, [showLeft]);
  useEffect(() => {
    void load().catch((e) => fail(String(e)));
  }, [load]);
  useEffect(() => {
    sessionStorage.setItem("studio." + id, JSON.stringify(draft));
  }, [draft, id]);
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
  const { task, events, control, refresh, list } = useRuns(hs, id, request, load, choose, fail);
  const [pool, pick] = useState<StudioWorker[]>(["lookdev", "technical_artist"]);
  const [concurrency, threads] = useState(3),
    [budget, setBudget] = useState(32);
  const [limit, cap] = useState(2);
  const running = active(list[0]);
  const versions = data?.versions ?? [];
  const base = versions.find((v) => v.id === data?.session.baseline);
  const picked = versions.find((v) => v.id === current) ?? base;
  const prev =
    versions.find((v) => v.id === picked?.parent) ??
    (picked !== base ? base : versions.filter((v) => v !== picked).slice(-1)[0]);
  const select = (v: SceneVersion) => {
    model(false);
    choose(v.id);
    if (narrow) showLeft(false);
    if (v.id !== picked?.id) update({ region: undefined, objects: [] });
  };
  const adopt = async (v: SceneVersion) => {
    await request(id + "/promote", { base: base?.id, target: v.id });
    if (base) remember((h) => [base.id, ...h]);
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
  const submit = () =>
    void attempt(async () => {
      if (!base || modeling || !draft.text.trim()) return;
      const warning = t(
        "将按已选角色发送指令和场景图，可能消耗订阅或 API 费用。继续吗？",
        "Share the instruction and scene images with the chosen roles? Subscription or API charges may apply.",
      );
      if (!window.confirm(warning)) return;
      if (running) await control("append", draft.text);
      else {
        const body = {
          base: base.id,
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
        const key = "studio-send." + id;
        const last = JSON.parse(sessionStorage.getItem(key) ?? "null");
        const requestId = last?.body === JSON.stringify(body) ? last.request : crypto.randomUUID();
        sessionStorage.setItem(key, JSON.stringify({ request: requestId, body: JSON.stringify(body) }));
        await request(id + "/tasks", { ...body, request: requestId });
        sessionStorage.removeItem(key);
        await refresh();
      }
      update({ text: "", objects: [], region: undefined, refs: [] });
      configure(false);
      if (!narrow) tab("overview");
    });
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
      <label>{t("导入已保存的副本", "Import saved copy")}</label>
      <input
        placeholder={t("项目内相对路径 · .blend", "Relative path · .blend")}
        value={path}
        onChange={(e) => input(e.target.value)}
      />
      <input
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
        disabled={busy || !data?.blender || !path.trim()}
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
            if (narrow) tab("closed");
          })
        }
      >
        {data && !data.blender ? t("未找到 Blender", "Blender unavailable") : t("读取并渲染副本", "Render copy")}
      </button>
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
      {draft.mode === "swarm" && (
        <div className="st-inspector st-pool">
          <h3>{t("可选成员池", "Worker pool")}</h3>
          {studioWorkers.map((w) => (
            <label key={w}>
              <input
                type="checkbox"
                disabled={w === "lookdev"}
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
      <Connections {...{ t, id, request, data, load }} mode={draft.mode} />
    </>
  ) : (
    <>
      {task && (
        <>
          <div className="st-inspector">
            <select
              disabled={running}
              aria-label="Task"
              value={task.id}
              onChange={(e) => void refresh(e.target.value).catch((e) => fail(String(e)))}
            >
              {list.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.goal.slice(0, 40)}
                </option>
              ))}
            </select>
          </div>
          {task.mode === "swarm" ? (
            <Team
              key={task.id}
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
      {inspector}
    </>
  );
  return (
    <>
      {left && !wide && (
        <aside className="st-left">
          {navigation}
          <div className="st-pad st-grow">
            <label>{t("场景版本", "Versions")}</label>
            {[...versions].reverse().map((v, i) => (
              <button className="st-version" key={v.id} aria-pressed={picked === v} onClick={() => select(v)}>
                <Picture hs={hs} path={id + "/images/" + v.image} alt={v.report.camera} />
                <span>
                  V{versions.length - i} {base === v ? " · ✓" : ""}
                  <small>
                    {v.report.camera} · {new Date(v.created).toLocaleTimeString()}
                  </small>
                </span>
              </button>
            ))}
          </div>
          <div className="st-pad">
            <button
              className="st-item"
              onClick={() => {
                configure(true);
                tab("overview");
                if (narrow) showLeft(false);
              }}
            >
              <Settings2 size={16} />
              {t("连接与设置", "Connections")}
            </button>
          </div>
        </aside>
      )}
      <main>
        <header>
          <div className="st-row">
            <button
              title={t("项目栏", "Projects")}
              onClick={() => {
                enlarge(false);
                showLeft(!left);
                if (narrow) tab("closed");
              }}
            >
              <PanelLeft size={17} />
            </button>
            <strong>{data?.session.title ?? "…"}</strong>
            {base && (
              <button aria-pressed={modeling} onClick={() => model(!modeling)}>
                <Box size={16} />
                {t("建模", "Modeling")}
              </button>
            )}
          </div>
          <div className="st-row">
            <button
              disabled={!history[0] || busy}
              title={t("撤回采用", "Undo adoption")}
              onClick={() =>
                void attempt(async () => {
                  const old = versions.find((v) => v.id === history[0])!;
                  await adopt(old);
                  remember(history.slice(1));
                })
              }
            >
              <RotateCcw size={15} />
            </button>
            <button title={t("最大化", "Maximize")} onClick={() => enlarge(!wide)}>
              {wide ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
            <button
              title={t("协作栏", "Inspector")}
              onClick={() => {
                enlarge(false);
                tab(pane === "closed" || wide ? "overview" : "closed");
                if (narrow) showLeft(false);
              }}
            >
              <PanelRight size={16} />
            </button>
            <button title={t("返回 Work", "Back to Work")} onClick={close}>
              <X size={16} />
            </button>
          </div>
        </header>
        <div className="st-talk">
          {modeling && base ? (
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
              {task && <Summary {...{ task, t, busy }} send={(a) => void attempt(() => control(a))} />}
            </>
          ) : (
            <div className="st-blank">
              <Box size={36} />
              <h2>{t("在副本中创作", "Create on a copy")}</h2>
              <p>
                {t(
                  "选择一个已保存的 Blender 工程，从当前镜头开始。",
                  "Start from a saved Blender scene and its active camera.",
                )}
              </p>
              <button
                onClick={() => {
                  configure(false);
                  tab("overview");
                }}
              >
                <Columns2 size={15} />
                {t("打开场景检查", "Open inspector")}
              </button>
            </div>
          )}
        </div>
        <footer>
          {error && (
            <p role="alert" onClick={() => fail("")}>
              {error}
            </p>
          )}
          {busy && <p role="status">{t("处理中…", "Working…")}</p>}
          <div className="st-compose">
            <div className="st-chips">
              {draft.refs.map((r) => (
                <button
                  key={r.id}
                  title={r.name}
                  onClick={() => update({ refs: draft.refs.filter((i) => i.id !== r.id) })}
                >
                  <Picture hs={hs} path={id + "/images/" + r.id} alt={r.name} /> ×
                </button>
              ))}
              {draft.objects.map((o) => (
                <button key={o} onClick={() => update({ objects: draft.objects.filter((n) => n !== o) })}>
                  {o} ×
                </button>
              ))}
            </div>
            <textarea
              aria-label={t("主对话", "Main conversation")}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.nativeEvent.isComposing &&
                  (e.metaKey || e.ctrlKey) &&
                  !busy &&
                  base &&
                  (running || picked === base)
                ) {
                  e.preventDefault();
                  submit();
                }
              }}
              value={draft.text}
              onChange={(e) => update({ text: e.target.value })}
              placeholder={t("描述要改动的画面与保持项…", "Describe what should change and what to preserve…")}
            />
            <div className="st-row st-tools">
              <label className="st-add" title={t("添加参考图", "Add reference")}>
                <ImagePlus size={17} />
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void attempt(() => upload(file));
                  }}
                />
              </label>
              <select
                disabled={running}
                aria-label="Mode"
                value={draft.mode}
                onChange={(e) => update({ mode: e.target.value as Draft["mode"] })}
              >
                <option value="orchestrator">Orchestrator</option>
                <option value="swarm">Swarm</option>
              </select>
              <button
                onClick={() => {
                  configure(true);
                  tab("overview");
                }}
              >
                <Settings2 size={15} /> {t("模型", "Models")}
              </button>
              {!running && (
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
              <button
                className="primary"
                style={{ marginLeft: "auto" }}
                disabled={
                  busy ||
                  !base ||
                  modeling ||
                  !draft.text.trim() ||
                  (!running && picked !== base) ||
                  (running && task?.phase === "render")
                }
                onClick={submit}
              >
                {running ? t("追加要求", "Follow up") : t("发送", "Send")} ↑
              </button>
            </div>
          </div>
        </footer>
      </main>
      {!wide && pane !== "closed" && (
        <>
          <button className="st-shade" aria-label="Close" onClick={() => tab("closed")} />
          <div className="st-dock" style={{ "--workspace-dock-width": size + "px" } as CSSProperties}>
            <WorkspaceDock
              handshake={hs}
              workspaceId={workspace}
              mode={pane}
              overview={
                <>
                  <div className="st-row st-switch">
                    <button aria-pressed={!settings} onClick={() => configure(false)}>
                      {t("场景", "Scene")}
                    </button>
                    <button aria-pressed={settings} onClick={() => configure(true)}>
                      {t("模型", "Models")}
                    </button>
                  </div>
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
                      max: Math.max(300, innerWidth - (left ? 660 : 435)),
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
