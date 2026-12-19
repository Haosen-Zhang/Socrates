import type { DialogueTurn, StudioConversation, WorkspaceRecord } from "@socrates/core";
import { ArchiveRestore, ChevronRight, Ellipsis, MessageSquare, Pin, Plus } from "lucide-react";
import { type MouseEvent } from "react";
import { useT } from "../store";
import { conversationMarkdown, useConversationMenu, type NavigationChange } from "../sidebar/conversationMenu";
import { conversationLink } from "../window/conversationLinks";
import { notify, Tooltip } from "../foundation";
import type { Request } from "./model";

export function ConversationList({
  rows,
  workspace,
  request,
  selected,
  change,
  newConversation,
  refresh,
}: {
  rows: StudioConversation[];
  workspace?: WorkspaceRecord;
  request: Request;
  selected: string;
  change: (id: string) => void;
  newConversation: () => void;
  refresh: (next?: { id: string; workspaceId: string }) => Promise<void>;
}) {
  const t = useT();
  const menu = useConversationMenu();
  const active = rows.filter((item) => !item.archived);
  const archived = rows.filter((item) => item.archived);
  const sections = Array.from(new Set(active.flatMap((s) => (s.section ? [s.section] : []))));
  const update = async (id: string, update: NavigationChange) => {
    const next = await request<{ id: string; workspaceId: string }>(id + "/navigation", update);
    const follow =
      update.action === "move" || update.action === "fork" || (update.action === "archive" && !update.value);
    await refresh(follow ? next : undefined);
  };
  const row = (s: StudioConversation) => {
    const show = (event: MouseEvent<HTMLElement>) =>
      menu.display(event, {
        ...s,
        workspace,
        sections,
        link: conversationLink("work", s.id),
        markdown: async () =>
          conversationMarkdown(s.title, await request<DialogueTurn[]>(s.id + "/transcript"), {
            user: t("conversation_user"),
            assistant: "Socrates",
          }),
        change: (action) => update(s.id, action),
      });
    const Icon = s.archived ? ArchiveRestore : s.pinned ? Pin : MessageSquare;
    return (
      <div key={s.id} className="sc-conversation" onContextMenu={show}>
        <Tooltip label={s.archived ? t("unarchive") + " · " + s.title : s.title} disabled={menu.isOpen}>
          <button
            type="button"
            className="wb-link"
            aria-current={s.id === selected ? "page" : undefined}
            onClick={() => {
              if (s.archived) {
                void update(s.id, { action: "archive", value: false }).catch(() => notify(t("conversation_failed")));
                return;
              }
              change(s.id);
              if (s.unread)
                void update(s.id, { action: "unread", value: false }).catch(() => notify(t("conversation_failed")));
            }}
          >
            <Icon size={15} />
            <span className="truncate">{s.title}</span>
            {s.unread && <i role="img" aria-label={t("conversation_unread_badge")} className="sc-unread" />}
          </button>
        </Tooltip>
        <button
          type="button"
          aria-label={t("conversation_more", { name: s.title })}
          className="wb-icon sc-more"
          onClick={show}
        >
          <Ellipsis size={15} />
        </button>
      </div>
    );
  };
  return (
    <>
      <div className="wb-section">
        <span>{t("conversation_list")}</span>
        <button
          type="button"
          className="wb-icon"
          title={t("conversation_new") + " (⌘⇧N)"}
          aria-label={t("conversation_new")}
          onClick={newConversation}
        >
          <Plus size={16} />
        </button>
      </div>
      {active.filter((s) => s.pinned || !s.section).map(row)}
      {sections.map((name) => {
        const group = active.filter((s) => !s.pinned && s.section === name);
        return (
          !!group.length && (
            <details className="sc-group" key={name} open>
              <summary className="wb-section">
                <ChevronRight size={12} />
                <span className="truncate">{name}</span>
                {group.length}
              </summary>
              {group.map(row)}
            </details>
          )
        );
      })}
      {archived.length > 0 && (
        <details className="sc-group">
          <summary className="wb-section">
            <ChevronRight size={12} />
            <span>{t("conversation_archived", { n: archived.length })}</span>
          </summary>
          {archived.map(row)}
        </details>
      )}
      {menu.dialogs}
    </>
  );
}
