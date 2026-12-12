import { FolderOpen, MessageSquarePlus, SlidersHorizontal } from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { useStorePick } from "../selectors";
import { useT } from "../store";
import type { Lang } from "./model";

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
  title,
  room,
  setTitle,
  setRoom,
  onProject,
  start,
  onNewRoom,
  t,
  busy,
  fail,
}: {
  workspace: string;
  title: string;
  room: string;
  setTitle: (s: string) => void;
  setRoom: (s: string) => void;
  onProject: (project: string) => void;
  start: () => void;
  onNewRoom: () => void;
  t: Lang;
  busy: boolean;
  fail: (reason: string) => void;
}) {
  const { sessions, registerWorkspacePath } = useStorePick("sessions", "registerWorkspacePath");
  const tr = useT();
  const available = sessions.filter((s) => s.kind === "cowork" && !s.archived && s.workspaceId === workspace);
  async function choose() {
    const folder = await open({ directory: true, multiple: false, title: tr("work_open_project") });
    if (folder) onProject((await registerWorkspacePath(folder)).id);
  }
  return (
    <div className="st-first-options">
      {!workspace && (
        <button onClick={() => void choose().catch((e) => fail(String(e)))}>
          <FolderOpen size={16} />
          {tr("work_open_project")}
        </button>
      )}
      <details className="st-start">
        <summary>
          <SlidersHorizontal size={14} />
          {t("会话设置", "Conversation settings")}
        </summary>
        <label>
          {t("会话名称", "Name")}
          <input
            maxLength={100}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t("新对话", "New conversation")}
          />
        </label>
        {!!workspace && (
          <label>
            {t("模型来源", "Model source")}
            <select value={room} onChange={(e) => setRoom(e.target.value)}>
              <option value="">{t("外部客户端", "External clients")}</option>
              {available.map((item) => (
                <option key={item.id} value={item.id}>
                  Native · {item.title}
                </option>
              ))}
            </select>
          </label>
        )}
        <button className="primary" disabled={busy} onClick={start}>
          <MessageSquarePlus size={15} />
          {t("创建会话", "Create session")}
        </button>
        <button onClick={onNewRoom}>{tr("new_room")}</button>
      </details>
    </div>
  );
}
