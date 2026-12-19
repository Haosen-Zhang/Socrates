import { Menu } from "@base-ui/react/menu";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useState, type MouseEvent as ReactMouseEvent } from "react";
import "./actions.css";

type Action = { label: string; icon?: LucideIcon; disabled?: boolean; hotkey?: string; selected?: boolean } & (
  | { run: () => void; children?: never }
  | { children: Actions; run?: never }
);
export type Actions = (Action | null)[];

function Items({ entries }: { entries: Actions }) {
  return entries.map((item, i) => {
    if (!item) return <Menu.Separator key={i} className="sc-menu-divider" />;
    const Icon = item.icon;
    const label = (
      <>
        {Icon ? <Icon size={15} strokeWidth={1.8} /> : <span />}
        <span className="sc-menu-label">{item.label}</span>
      </>
    );
    return item.children ? (
      <Menu.SubmenuRoot key={i}>
        <Menu.SubmenuTrigger className="sc-menu-action" disabled={item.disabled} label={item.label}>
          {label}
          <ChevronRight size={14} />
        </Menu.SubmenuTrigger>
        <Menu.Portal>
          <Menu.Positioner
            className="sc-position"
            side="right"
            align="start"
            sideOffset={4}
            alignOffset={-5}
            collisionPadding={6}
          >
            <Menu.Popup className="sc-menu">
              <Items entries={item.children} />
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.SubmenuRoot>
    ) : (
      <Menu.Item
        key={i}
        className="sc-menu-action"
        disabled={item.disabled}
        label={item.label}
        aria-keyshortcuts={item.hotkey}
        data-current={item.selected || undefined}
        onClick={item.run}
      >
        {label}
        {item.hotkey && <kbd aria-hidden>{item.hotkey}</kbd>}
      </Menu.Item>
    );
  });
}

interface Shown {
  x: number;
  y: number;
  entries: Actions;
  target: HTMLElement | null;
}
function shortcut(entries: Actions, key: string): Action | undefined {
  for (const item of entries) {
    if (!item || item.disabled) continue;
    if (item.hotkey === key) return item;
    if (item.children) {
      const found = shortcut(item.children, key);
      if (found) return found;
    }
  }
}

/** A single virtual anchor per surface also works for recycled tree rows. */
export function useActionMenu() {
  const [shown, show] = useState<Shown | null>(null);
  const close = useCallback(() => show(null), []);
  const open = useCallback((event: ReactMouseEvent<HTMLElement> | MouseEvent, entries: Actions) => {
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    const rect = target?.getBoundingClientRect();
    const cursor = event.clientX !== 0 || event.clientY !== 0;
    show({
      x: cursor ? event.clientX : (rect?.left ?? 0),
      y: cursor ? event.clientY : (rect?.bottom ?? 0),
      entries,
      target,
    });
  }, []);
  useEffect(() => {
    if (!shown) return;
    const keyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const item = shortcut(shown.entries, e.key.toUpperCase());
      if (!item?.run) return;
      e.preventDefault();
      e.stopPropagation();
      close();
      item.run();
    };
    const outside = (e: Event) => {
      if (!(e.target instanceof Element && e.target.closest(".sc-menu"))) close();
    };
    window.addEventListener("keydown", keyDown, true);
    window.addEventListener("blur", close);
    document.addEventListener("scroll", outside, true);
    document.addEventListener("contextmenu", outside, true);
    return () => {
      window.removeEventListener("keydown", keyDown, true);
      window.removeEventListener("blur", close);
      document.removeEventListener("scroll", outside, true);
      document.removeEventListener("contextmenu", outside, true);
    };
  }, [shown, close]);
  const popup = shown && (
    <Menu.Root
      open
      modal={false}
      onOpenChange={(next, details) => {
        if (!next) {
          close();
          if (details.reason === "escape-key") shown.target?.focus({ preventScroll: true });
        }
      }}
    >
      <Menu.Portal>
        <Menu.Positioner
          className="sc-position"
          anchor={{ getBoundingClientRect: () => DOMRect.fromRect({ x: shown.x, y: shown.y, width: 0, height: 0 }) }}
          side="bottom"
          align="start"
          sideOffset={2}
          collisionPadding={6}
        >
          <Menu.Popup className="sc-menu" finalFocus={false}>
            <Items entries={shown.entries} />
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
  return { open, popup, close };
}
