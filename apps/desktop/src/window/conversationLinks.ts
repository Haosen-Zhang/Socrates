import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import type { StudioSession } from "@socrates/core";
import { notify } from "../foundation/Notifications";
import { useStore } from "../store";
import { tr } from "../i18n";
import { requireOk, sidecarFetch, type Handshake } from "../transport";
import { remember } from "../work/workbench";

export type LinkKind = "work" | "session" | "room";
const linkPattern =
  /^socrates:\/\/(work|session|room)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
export function parseConversationLink(link: string) {
  const matched = linkPattern.exec(link);
  return matched ? { kind: matched[1] as LinkKind, id: matched[2] } : null;
}
export const conversationLink = (kind: LinkKind, id: string) => "socrates://" + kind + "/" + id;

export async function openConversationWindow(link: string) {
  if (!parseConversationLink(link)) throw Error("conversation_link_invalid");
  await invoke("open_conversation_window", { link });
}

export async function saveTranscript(text: string) {
  if ("__TAURI_INTERNALS__" in window) return invoke<boolean>("save_conversation_markdown", { text });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=UTF-8" }));
  a.download = "Socrates.md";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return true;
}

export function useConversationLinks(hs: Handshake | null, openStudio: (id: string) => void, openRooms: () => void) {
  const [version, remount] = useState(0);
  useEffect(() => {
    if (!hs) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    let revision = 0;
    async function open(link: string) {
      const target = parseConversationLink(link);
      if (!target || disposed) return;
      const active = ++revision;
      try {
        const store = useStore.getState();
        if (target.kind === "work") {
          const { session } = await sidecarFetch(hs!, "/studio/" + target.id).then(
            requireOk<{ session: StudioSession }>,
          );
          if (disposed || active !== revision) return;
          if (!store.workspaces.some((w) => w.id === session.workspaceId)) await store.loadWorkspaces();
          if (disposed || active !== revision) return;
          if (store.roomNavigation.mode !== "cowork") await store.setAppMode("cowork");
          if (disposed || active !== revision) return;
          remember("studio-current." + session.workspaceId, session.id);
          openStudio(session.workspaceId);
          remount((n) => n + 1);
        } else {
          if (target.kind === "session") {
            await store.loadSessions();
            if (disposed || active !== revision) return;
            if (!useStore.getState().sessions.some((s) => s.id === target.id && !s.archived)) throw Error();
            await store.selectAgentSession(target.id);
          } else {
            await store.loadRooms();
            if (disposed || active !== revision) return;
            if (!useStore.getState().rooms.some((r) => r.id === target.id && !r.archived)) throw Error();
            await store.selectRoom(target.id);
          }
          if (!disposed && active === revision) openRooms();
        }
      } catch {
        if (!disposed && active === revision) notify(tr(useStore.getState().lang, "conversation_missing"));
      }
    }
    if ("__TAURI_INTERNALS__" in window) {
      const current = getCurrentWindow();
      const label = /^conversation-(work|room|session)-(.+)$/.exec(current.label);
      if (label) void open(conversationLink(label[1] as LinkKind, label[2]));
      void current
        .listen<string>("conversation-navigate", (e) => void open(e.payload))
        .then((off) => {
          if (disposed) off();
          else unlisten = off;
        })
        .catch(() => {});
    }
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [hs, openRooms, openStudio]);
  return version;
}
