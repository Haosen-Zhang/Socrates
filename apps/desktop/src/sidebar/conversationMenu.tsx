import { useState, type MouseEvent } from "react";
import {
  AppWindow,
  Archive,
  ArchiveRestore,
  Check,
  Copy,
  FileText,
  Folder,
  FolderInput,
  FolderPlus,
  GitFork,
  Link2,
  List,
  Mail,
  MailOpen,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Share,
  Text,
  Rows3,
} from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { isReusableProjectWorkspace, type WorkspaceRecord } from "@socrates/core";
import { ConfirmationDialog, notify } from "../foundation";
import { useActionMenu, type Actions } from "../foundation/ActionMenu";
import { copyAction } from "../foundation/TextActions";
import { openConversationWindow, saveTranscript } from "../window/conversationLinks";
import { useStore, useT } from "../store";
import "./conversationMenu.css";

export interface NavigationItem {
  title: string;
  pinned: boolean;
  unread: boolean;
  section: string | null;
  sections: string[];
  link: string;
  archived: boolean;
  workspace?: WorkspaceRecord;
  markdown: () => Promise<string>;
  change: (update: NavigationChange) => void | Promise<void>;
  rename?: (title: string) => void;
  extras?: Actions;
  canMove?: boolean;
  canFork?: boolean;
}
export type NavigationChange =
  | { action: "rename" | "fork"; title: string }
  | { action: "pin" | "unread" | "archive"; value: boolean }
  | { action: "section"; name: string | null }
  | { action: "move"; workspace: string; confirm: true };

interface Modal {
  title: string;
  description: string;
  confirm?: string;
  max?: number;
  text?: string;
  preview?: string;
  save: (value: string) => void | Promise<void>;
}

// The preview is the exact text being shared. Never publish a public URL,
// upload assets, or include the local workspace directory or a runtime log.
export function conversationMarkdown(
  title: string,
  turns: { user: string; assistant: string }[],
  labels: { user: string; assistant: string },
) {
  const lines = ["# " + title.replace(/[\r\n]+/g, " ")];
  for (const turn of turns) {
    if (turn.user) lines.push("## " + labels.user, turn.user);
    if (turn.assistant) lines.push("## " + labels.assistant, turn.assistant);
  }
  return lines.join("\n\n") + "\n";
}

export function useConversationMenu() {
  const t = useT();
  const menu = useActionMenu();
  const [modal, show] = useState<Modal>();
  const [pending, wait] = useState(false);
  const [value, edit] = useState("");
  const [error, fail] = useState("");
  const reason = (e: unknown) => {
    const key = e instanceof Error ? e.message : "";
    return key.startsWith("studio_") && t(key) !== key ? t(key) : t("conversation_failed");
  };
  const attempt = async (fn: () => void | Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      notify(reason(e));
    }
  };
  const ask = (data: Modal) => {
    edit(data.text ?? "");
    fail("");
    show(data);
  };
  const submit = async () => {
    if (!modal || pending) return;
    if (modal.max && !value.trim()) {
      fail(t("conversation_empty"));
      return;
    }
    wait(true);
    try {
      await modal.save(value.trim());
      show(undefined);
    } catch (e) {
      fail(modal.preview === undefined ? reason(e) : t("conversation_export_failed"));
    } finally {
      wait(false);
    }
  };
  function display(event: MouseEvent<HTMLElement>, item: NavigationItem) {
    const act = (update: NavigationChange) => void attempt(() => item.change(update));
    const archive = {
      icon: item.archived ? ArchiveRestore : Archive,
      label: t(item.archived ? "unarchive" : "archive"),
      hotkey: "A",
      run: () => act({ action: "archive", value: !item.archived }),
    };
    if (item.archived) {
      menu.open(event, [archive, ...(item.extras ?? [])]);
      return;
    }
    const move = (workspace: WorkspaceRecord) =>
      ask({
        title: t("conversation_move"),
        description: t("conversation_move_confirm", { name: workspace.label }),
        confirm: t("conversation_move"),
        save: () => item.change({ action: "move", workspace: workspace.id, confirm: true }),
      });
    const projects = useStore
      .getState()
      .workspaces.filter((w) => w.id !== item.workspace?.id && isReusableProjectWorkspace(w));
    const section = (name: string | null) => act({ action: "section", name });
    const sections: Actions = [
      {
        icon: item.section ? Rows3 : Check,
        label: t("conversation_no_section"),
        selected: !item.section,
        run: () => section(null),
      },
      ...item.sections.map((name) => ({
        label: name,
        selected: item.section === name,
        icon: item.section === name ? Check : List,
        run: () => section(name),
      })),
      null,
      {
        label: t("conversation_new_section"),
        icon: Plus,
        run: () =>
          ask({
            title: t("conversation_new_section"),
            description: t("conversation_section_hint"),
            max: 48,
            save: (name) => item.change({ action: "section", name }),
          }),
      },
    ];
    const entries: Actions = [
      {
        label: t(item.pinned ? "conversation_unpin" : "conversation_pin"),
        icon: item.pinned ? PinOff : Pin,
        hotkey: "P",
        run: () => act({ action: "pin", value: !item.pinned }),
      },
      {
        label: t("rename"),
        icon: Pencil,
        hotkey: "R",
        run: () =>
          ask({
            title: t("rename"),
            description: t("conversation_title"),
            text: item.title,
            max: 250,
            save: (title) => (item.rename ? item.rename(title) : item.change({ action: "rename", title })),
          }),
      },
      {
        label: t("conversation_share"),
        icon: Share,
        run: () =>
          void attempt(async () => {
            const text = await item.markdown();
            ask({
              title: t("conversation_share"),
              description: t("conversation_share_hint"),
              preview: text,
              confirm: t("conversation_export"),
              save: async () => {
                if (await saveTranscript(text)) notify(t("conversation_exported"));
              },
            });
          }),
      },
      {
        label: t("msg_copy"),
        icon: Copy,
        children: [
          { label: t("conversation_link"), icon: Link2, hotkey: "L", run: () => void copyAction(item.link) },
          {
            label: t("conversation_markdown"),
            icon: FileText,
            hotkey: "M",
            run: () => void attempt(async () => copyAction(await item.markdown())),
          },
          {
            label: t("conversation_directory"),
            icon: Folder,
            hotkey: "D",
            disabled: !item.workspace,
            run: () => void copyAction(item.workspace?.canonicalPath ?? ""),
          },
        ],
      },
      null,
      {
        label: t(item.unread ? "conversation_read" : "conversation_unread"),
        icon: item.unread ? MailOpen : Mail,
        run: () => act({ action: "unread", value: !item.unread }),
      },
      ...(item.canMove === false
        ? []
        : [
            {
              label: t("conversation_move"),
              icon: FolderInput,
              children: [
                ...projects.map((ws) => ({ label: ws.label || ws.displayPath, icon: Folder, run: () => move(ws) })),
                ...(projects.length ? [null] : []),
                {
                  label: t("conversation_choose"),
                  icon: FolderPlus,
                  run: () =>
                    void attempt(async () => {
                      const folder = await open({ directory: true, multiple: false, title: t("conversation_choose") });
                      if (!folder) return;
                      const project = await useStore.getState().registerWorkspacePath(folder);
                      if (!isReusableProjectWorkspace(project) || project.id === item.workspace?.id)
                        throw Error("studio_project_unavailable");
                      move(project);
                    }),
                },
              ],
            },
          ]),
      { label: t("conversation_section"), icon: List, children: sections },
      null,
      ...(item.canFork === false
        ? []
        : [
            {
              label: t("conversation_fork"),
              icon: GitFork,
              run: () => act({ action: "fork", title: item.title.slice(0, 226) + " · " + t("conversation_fork") }),
            },
          ]),
      {
        label: t("conversation_window"),
        icon: AppWindow,
        hotkey: "O",
        run: () => void attempt(() => openConversationWindow(item.link)),
      },
      ...(item.extras ?? []),
      null,
      archive,
    ];
    menu.open(event, entries);
  }
  const dialogs = (
    <>
      {menu.popup}
      {modal && (
        <ConfirmationDialog
          open
          onOpenChange={(next) => {
            if (!next) show(undefined);
          }}
          onConfirm={submit}
          title={modal.title}
          description={modal.description}
          cancelLabel={t("cancel")}
          confirmLabel={modal.confirm ?? t("save")}
          pending={pending}
          error={error}
        >
          {modal.max && (
            <input
              className="sc-name"
              aria-label={modal.title}
              value={value}
              maxLength={modal.max}
              ref={(el) => {
                if (el && !el.dataset.started) {
                  el.dataset.started = "1";
                  requestAnimationFrame(() => {
                    el.focus();
                    el.select();
                  });
                }
              }}
              onChange={(e) => edit(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                  e.preventDefault();
                  void submit();
                }
              }}
            />
          )}
          {modal.preview !== undefined && (
            <>
              <pre className="sc-export select-text">{modal.preview}</pre>
              <div className="sc-share">
                <button type="button" onClick={() => void copyAction(modal.preview!)}>
                  <Text size={14} />
                  {t("conversation_markdown")}
                </button>
                {typeof navigator.share === "function" && (
                  <button
                    type="button"
                    onClick={() =>
                      void navigator.share({ text: modal.preview }).catch((e) => {
                        if (e.name !== "AbortError") fail(reason(e));
                      })
                    }
                  >
                    <Share size={14} />
                    {t("conversation_native_share")}
                  </button>
                )}
              </div>
            </>
          )}
        </ConfirmationDialog>
      )}
    </>
  );
  return { display, dialogs, isOpen: !!menu.popup };
}
