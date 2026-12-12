import { ArrowRight, FolderOpen, Plus } from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import { useStorePick } from "../selectors";
import { useT } from "../store";
import type { Lang, Request } from "./model";

export type SceneLink = { id: string; title: string };

export function SceneMark() {
  return (
    <svg
      className="st-mark"
      aria-hidden="true"
      viewBox="0 0 176 112"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinejoin="round"
    >
      <path d="M12 72 88 35 164 72 88 109Z" strokeDasharray="3 5" opacity=".32" />
      <path d="M30 65 88 37 146 65 88 93Z" fill="var(--tint)" />
      <path d="M30 65v7l58 28 58-28v-7L88 93Z" fill="var(--mid)" />
      <path d="M88 93v7M59 51l58 28M59 79l58-28M88 37v56" opacity=".44" />
      <circle cx="107" cy="29" r="11" fill="currentColor" opacity=".25" stroke="none" />
      <path d="m52 60 26-40 28 39-30 14Z" fill="var(--mid)" />
      <path d="M78 20 76 73l30-14Z" fill="var(--tint)" />
      <path d="m82 69 21-29 24 23-27 13Z" fill="var(--mid)" />
      <path d="m103 40-3 36 27-13Z" fill="currentColor" fillOpacity=".22" />
      <path d="M44 28h10m-5-5v10m77 10h8m-4-4v8M79 4v6m-3-3h6" strokeLinecap="round" />
    </svg>
  );
}

export default function SceneStart({
  workspace,
  request,
  count,
  onProject,
  onCreate,
  onNewRoom,
  onCancel,
  t,
}: {
  workspace: string;
  request: Request;
  count: number;
  onProject: (project: string) => void;
  onCreate: (scene: SceneLink) => void;
  onNewRoom: () => void;
  onCancel?: () => void;
  t: Lang;
}) {
  const { workspaces, sessions, registerWorkspacePath } = useStorePick(
    "workspaces",
    "sessions",
    "registerWorkspacePath",
  );
  const [title, setTitle] = useState("");
  const [room, setRoom] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const tr = useT();
  const project = workspaces.find((item) => item.id === workspace && !item.archived);
  const available = sessions.filter(
    (item) => item.kind === "cowork" && !item.archived && item.workspaceId === workspace,
  );
  const defaultTitle = t("场景会话 ", "Scene ") + (count + 1);
  const create = async () => {
    if (busy) return;
    setBusy(true);
    fail("");
    try {
      if (!project) {
        const folder = await open({ directory: true, multiple: false, title: tr("work_open_project") });
        if (folder) onProject((await registerWorkspacePath(folder)).id);
      } else {
        const next = await request<SceneLink>("sessions", {
          workspace,
          title: title.trim() || defaultTitle,
          room: room || null,
        });
        onCreate(next);
      }
    } catch (cause) {
      fail(tr(cause instanceof Error ? cause.message : String(cause)));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="st-start"
      onSubmit={(event) => {
        event.preventDefault();
        void create();
      }}
    >
      <SceneMark />
      <h2>{project ? t("新建场景会话", "New scene session") : t("打开你的第一个项目", "Open your first project")}</h2>
      <p>
        {project
          ? t(
              "从已保存的 Blender 场景开始，所有修改都在副本中进行。",
              "Start from a saved Blender scene. Changes stay in a copy.",
            )
          : t(
              "选择一个本地文件夹，管理场景、版本和协作房间。",
              "Choose a local folder for your scenes, versions and rooms.",
            )}
      </p>
      {project && (
        <>
          <label>
            {t("会话名称", "Session name")}
            <input
              value={title}
              maxLength={100}
              placeholder={defaultTitle}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label>
            {t("模型来源", "Model source")}
            <select value={room} onChange={(event) => setRoom(event.target.value)}>
              <option value="">{t("外部运行时 · 无需 API", "External runtimes · no API required")}</option>
              {available.map((item) => (
                <option key={item.id} value={item.id}>
                  Native · {item.title}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="primary" disabled={busy}>
        {project ? (
          <>
            {t("创建会话", "Create session")} <ArrowRight size={16} />
          </>
        ) : (
          <>
            <FolderOpen size={16} /> {tr("work_open_project")}
          </>
        )}
      </button>
      {onCancel ? (
        <button type="button" onClick={onCancel}>
          {tr("cancel")}
        </button>
      ) : (
        <button type="button" onClick={onNewRoom}>
          <Plus size={15} />
          {tr("new_room")}
        </button>
      )}
    </form>
  );
}
