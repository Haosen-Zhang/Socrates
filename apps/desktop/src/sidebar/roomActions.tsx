import type { ConversationSession, SessionMessage, StoredMessage, WorkspaceRecord } from "@socrates/core";
import { useEffect, useState, type MouseEvent } from "react";
import { FolderSearch, Settings2, Trash2 } from "lucide-react";
import { useStore, useT } from "../store";
import { ConfirmationDialog, notify } from "../foundation";
import { type Actions } from "../foundation/ActionMenu";
import { isOwnedManagedWorkspace } from "../roomSelection";
import { isLegacyWorkRoom } from "../work/nativeRoom";
import { remember } from "../work/workbench";
import { conversationLink } from "../window/conversationLinks";
import { requireOk, sidecarFetch } from "../transport";
import { revealLabel, revealPathInFinder } from "./revealInFinder";
import { conversationMarkdown, useConversationMenu, type NavigationChange } from "./conversationMenu";
import type { SidebarRoom } from "./sidebarLists";

export type RoomEntry = SidebarRoom & { source: "session" | "room" };
type Mark = { pinned?: boolean; unread?: boolean; section?: string | null };
const key = "socrates.sidebar.marks";
function read(): Record<string, Mark> {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

// Compatibility rooms keep their existing archive, removal and membership
// APIs. Presentation preferences are local, just like the selected room.
export function useRoomActions(
  entries: RoomEntry[],
  projectList: WorkspaceRecord[],
  onStudio: (id: string) => void,
  onCollab: (id: string) => void,
  onNavigate: () => void,
) {
  const t = useT();
  const [marks, set] = useState(read);
  const [deleting, setDeleting] = useState<RoomEntry>();
  const [deletingFiles, removeFiles] = useState(false);
  const [busy, wait] = useState(false);
  const menu = useConversationMenu();
  useEffect(() => {
    const sync = (e: StorageEvent) => {
      if (e.key === key) set(read());
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  function update(id: string, value: Mark | null) {
    const next = read();
    if (value) next[id] = { ...next[id], ...value };
    else delete next[id];
    set(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* keep in memory */
    }
  }
  const markRead = (id: string) => {
    if (marks[id]?.unread) update(id, { unread: false });
  };
  async function perform(entry: RoomEntry, change: NavigationChange) {
    const state = useStore.getState();
    const { id, source } = entry;
    const hs = state.handshake;
    if (!hs) return;
    const native = source === "session";
    switch (change.action) {
      case "pin":
        return update(id, { pinned: change.value });
      case "unread":
        return update(id, { unread: change.value });
      case "section":
        return update(id, { section: change.name });
      case "rename":
        return native ? state.renameSession(id, change.title) : state.renameRoom(id, change.title);
      case "archive":
        return native ? state.archiveSession(id, change.value) : state.archiveRoom(id, change.value);
      case "fork":
      case "move": {
        if (change.action === "fork" && entry.kind === "chat") {
          const next = await sidecarFetch(hs, "/" + source + "s/" + id + "/fork", {
            method: "POST",
            body: JSON.stringify({ title: change.title }),
          }).then(requireOk<{ id: string }>);
          await Promise.all([state.loadSessions(), state.loadRooms()]);
          onNavigate();
          if (native) await state.selectAgentSession(next.id);
          else await state.selectRoom(next.id);
          return;
        }
        const result = await sidecarFetch(hs, "/studio/from-room", {
          method: "POST",
          body: JSON.stringify({
            source,
            id,
            action: change.action,
            confirm: true,
            title: change.action === "fork" ? change.title : entry.name,
            workspace: change.action === "move" ? change.workspace : entry.workspaceId,
          }),
        }).then(requireOk<{ id: string; workspaceId: string }>);
        await Promise.all([state.loadSessions(), state.loadRooms()]);
        if (entry.kind === "chat") await state.setAppMode("cowork");
        remember("studio-current." + result.workspaceId, result.id);
        onStudio(result.workspaceId);
      }
    }
  }
  function show(e: MouseEvent<HTMLElement>, entry: RoomEntry, session?: ConversationSession) {
    const { id, source } = entry;
    const { pinned = false, unread = false, section = null } = marks[id] ?? {};
    const workspace = projectList.find((w) => w.id === entry.workspaceId);
    const extras: Actions = [];
    if (workspace)
      extras.push({
        icon: FolderSearch,
        label: t(revealLabel()),
        run: () => void revealPathInFinder(workspace.canonicalPath).catch(() => notify(t("action_reveal_failed"))),
      });
    if (session?.kind === "cowork" && !isLegacyWorkRoom(session))
      extras.push({ icon: Settings2, label: t("cowork_settings_title"), run: () => onCollab(id) });
    extras.push({
      icon: Trash2,
      label: t("delete"),
      run: () => {
        removeFiles(false);
        setDeleting(entry);
      },
    });
    menu.display(e, {
      title: entry.name,
      pinned,
      unread,
      section,
      archived: entry.archived,
      workspace,
      sections: Array.from(
        new Set(
          entries.filter((x) => !x.archived).flatMap((x) => (marks[x.id]?.section ? [marks[x.id].section!] : [])),
        ),
      ),
      link: conversationLink(source, id),
      change: (change) => perform(entry, change),
      extras,
      markdown: async () => {
        const hs = useStore.getState().handshake!;
        const messages = await sidecarFetch(hs, "/" + source + "s/" + id + "/messages").then(
          requireOk<(StoredMessage | SessionMessage)[]>,
        );
        const turns = messages.flatMap((m) => {
          if ("kind" in m && m.kind !== "text") return [];
          if (m.role === "user") return [{ user: m.content, assistant: "" }];
          if (m.role === "assistant" || m.role === "agent") return [{ user: "", assistant: m.content }];
          return [];
        });
        return conversationMarkdown(entry.name, turns, { user: t("conversation_user"), assistant: "Socrates" });
      },
    });
  }
  const managed =
    deleting?.source === "session" &&
    projectList.some((w) => w.id === deleting.workspaceId && isOwnedManagedWorkspace(w, deleting.id));
  const dialogs = (
    <>
      {menu.dialogs}
      {deleting && (
        <ConfirmationDialog
          open
          title={t("confirm_delete")}
          description={managed ? t("managed_workspace_delete_prompt") : deleting.name}
          onOpenChange={(v) => {
            if (!v) setDeleting(undefined);
          }}
          pending={busy}
          confirmLabel={
            managed ? t(deletingFiles ? "delete_room_and_files" : "delete_room_keep_files") : t("confirm_delete")
          }
          cancelLabel={t("cancel")}
          onConfirm={async () => {
            wait(true);
            try {
              const state = useStore.getState();
              if (deleting.source === "session")
                await state.removeSession(deleting.id, managed ? (deletingFiles ? "delete" : "keep") : undefined);
              else await state.removeRoom(deleting.id);
              update(deleting.id, null);
              setDeleting(undefined);
            } catch (e) {
              notify(e instanceof Error ? t(e.message) : t("conversation_failed"));
            } finally {
              wait(false);
            }
          }}
        >
          {managed && (
            <label>
              <input type="checkbox" checked={deletingFiles} onChange={(e) => removeFiles(e.target.checked)} />{" "}
              {t("delete_room_and_files")}
            </label>
          )}
        </ConfirmationDialog>
      )}
    </>
  );
  return { marks, markRead, show, dialogs, isOpen: menu.isOpen };
}
