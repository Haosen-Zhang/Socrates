import { useEffect, useState } from "react";
import { ClipboardPaste, Copy, MessageSquarePlus, Scissors, TextSelect } from "lucide-react";
import { copyText } from "../clipboard";
import { tr } from "../i18n";
import { useStore, useT } from "../store";
import { useActionMenu, type Actions } from "./ActionMenu";
import { notify } from "./Notifications";

type Editor = HTMLTextAreaElement | HTMLInputElement;
const textArea = "[data-conversation-draft]";
const quotable =
  "[data-quote-from], .md-body, .st-question, .st-answer, .st-streaming, .st-action-detail, .pixel-workspace-diff-view, .tool-activity-details, .public-reasoning-copy, .st-member-detail pre";

export function currentDraft() {
  return Array.from(document.querySelectorAll<HTMLTextAreaElement>(textArea)).find(
    (input) => !input.disabled && !input.readOnly && input.getClientRects().length && !input.closest("[inert]"),
  );
}

export async function copyAction(text: string | Promise<string>) {
  const ok = await copyText(text);
  notify(tr(useStore.getState().lang, ok ? "action_copied" : "action_copy_failed"));
}

function replace(input: Editor, start: number, end: number, text: string) {
  if (!input.isConnected || input.disabled || input.readOnly) return;
  input.focus({ preventScroll: true });
  input.setSelectionRange(start, end);
  // Keep native undo where supported and dispatch input for controlled editors.
  if (text && document.execCommand?.("insertText", false, text)) return;
  input.setRangeText(text, start, end, "end");
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

export function addToDraft(text: string, source = "", asPath = false) {
  const draft = currentDraft();
  const lang = useStore.getState().lang;
  if (!draft) {
    notify(tr(lang, "action_no_draft"));
    return;
  }
  const quote = asPath
    ? text
    : (source ? source + "\n" : "") +
      text
        .trim()
        .split(/\r?\n/)
        .map((line) => "> " + line)
        .join("\n");
  const addition = (draft.value ? "\n\n" : "") + quote + "\n";
  const limit = draft.maxLength > 0 ? draft.maxLength : 16000;
  if (draft.value.length + addition.length > limit) {
    notify(tr(lang, "action_text_limit"));
    return;
  }
  document.getSelection()?.removeAllRanges();
  replace(draft, draft.value.length, draft.value.length, addition);
  draft.scrollTop = draft.scrollHeight;
}

function quoteSelection(target: Element) {
  const selection = document.getSelection();
  const area = target.closest(quotable);
  if (
    !selection?.rangeCount ||
    selection.isCollapsed ||
    !area ||
    !area.contains(selection.anchorNode) ||
    !area.contains(selection.focusNode) ||
    !currentDraft() ||
    area.closest("[role=dialog]")
  )
    return;
  const text = selection.toString();
  if (!text.trim()) return;
  const source = area.closest<HTMLElement>("[data-quote-from]")?.dataset.quoteFrom ?? "";
  return { text, source };
}

export function blockWebviewShortcuts(event: KeyboardEvent) {
  const key = event.key.toLowerCase();
  const developerKey =
    event.key === "F12" ||
    (((event.ctrlKey && event.shiftKey) || (event.metaKey && event.altKey)) && ["i", "j", "c", "u"].includes(key));
  if (
    developerKey ||
    ((event.ctrlKey || event.metaKey) &&
      key === "u" &&
      !event.altKey &&
      !event.shiftKey &&
      !(event.target instanceof Element && event.target.closest("input, textarea, [contenteditable]")))
  ) {
    event.preventDefault();
    event.stopPropagation();
  }
}

export function TextActions() {
  const t = useT();
  const lang = useStore((s) => s.lang);
  const { open, popup } = useActionMenu();
  const [quick, setQuick] = useState<{ x: number; y: number; text: string; source: string } | null>(null);
  useEffect(() => {
    const hide = () => setQuick(null);
    const up = (e: MouseEvent) => {
      if (e.button !== 0 || !(e.target instanceof Element) || e.target.closest(".sc-quote")) return;
      const selection = quoteSelection(e.target);
      if (!selection) return;
      setQuick({
        ...selection,
        x: Math.max(6, Math.min(innerWidth - 180, e.clientX - 38)),
        y: e.clientY < 56 ? e.clientY + 18 : e.clientY - 48,
      });
    };
    const down = (e: Event) => {
      if (!(e.target instanceof Element && e.target.closest(".sc-quote"))) hide();
    };
    const context = (e: MouseEvent) => {
      const target = e.target;
      if (!(target instanceof Element) || target.closest(".sc-menu,.pixel-room-row")) return;
      const input =
        (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) && target.selectionStart !== null
          ? target
          : null;
      const start = input?.selectionStart ?? 0,
        end = input?.selectionEnd ?? 0;
      const selected = input ? input.value.slice(start, end) : (document.getSelection()?.toString() ?? "");
      const sensitive = input?.type === "password";
      const editable = input && !input.readOnly && !input.disabled;
      const selection = quoteSelection(target);
      const options: Actions = [];
      if (selection)
        options.push(
          {
            label: tr(lang, "action_quote"),
            icon: MessageSquarePlus,
            run: () => addToDraft(selection.text, selection.source),
          },
          null,
        );
      if (editable && !sensitive)
        options.push({
          label: tr(lang, "action_cut"),
          icon: Scissors,
          disabled: !selected,
          run: async () => {
            if ((await copyText(selected)) && input.value.slice(start, end) === selected)
              replace(input, start, end, "");
          },
        });
      if (!sensitive && (selected || input))
        options.push({
          label: tr(lang, "msg_copy"),
          icon: Copy,
          disabled: !selected,
          run: () => void copyAction(selected),
        });
      if (editable)
        options.push({
          label: tr(lang, "action_paste"),
          icon: ClipboardPaste,
          run: async () => {
            const original = input.value;
            try {
              const text = await navigator.clipboard.readText();
              if (text && input.value === original) replace(input, start, end, text);
            } catch {
              input.focus();
              notify(tr(lang, "action_paste_hint"));
            }
          },
        });
      const region = target.closest(quotable);
      if (input || region)
        options.push({
          label: tr(lang, "action_select_all"),
          icon: TextSelect,
          run: () => {
            if (input) {
              input.focus();
              input.select();
            } else if (region) document.getSelection()?.selectAllChildren(region);
          },
        });
      if (options.length) open(e, options);
    };
    document.addEventListener("contextmenu", context);
    document.addEventListener("mouseup", up);
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("scroll", hide, true);
    document.addEventListener("keydown", hide);
    window.addEventListener("blur", hide);
    return () => {
      document.removeEventListener("contextmenu", context);
      document.removeEventListener("mouseup", up);
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("scroll", hide, true);
      document.removeEventListener("keydown", hide);
      window.removeEventListener("blur", hide);
    };
  }, [lang, open]);
  return (
    <>
      {popup}
      {quick && (
        <button
          type="button"
          className="sc-quote"
          style={{ top: quick.y, left: quick.x }}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            addToDraft(quick.text, quick.source);
            setQuick(null);
          }}
        >
          <MessageSquarePlus size={15} />
          {t("action_quote")}
        </button>
      )}
    </>
  );
}
