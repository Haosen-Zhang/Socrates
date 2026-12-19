import {
  previewByteLimits,
  previewFormat,
  type WorkspaceBrowserEntry,
  type WorkspaceDirectoryListing,
} from "@socrates/core";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ChevronRight,
  ChevronsDownUp,
  Copy,
  Eye,
  FileText,
  FolderClosed,
  FolderOpen,
  FolderSearch,
  Link2,
  MessageSquarePlus,
  MoreHorizontal,
  RefreshCw,
  SquareDashed,
  TextCursorInput,
  X,
} from "lucide-react";
import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useActionMenu, type Actions } from "../foundation/ActionMenu";
import { notify } from "../foundation/Notifications";
import { addToDraft, copyAction, currentDraft } from "../foundation/TextActions";
import { revealLabel, revealPathInFinder } from "../sidebar/revealInFinder";
import { tr, type Lang } from "../i18n";
import { useStore, useT } from "../store";
import type { Handshake } from "../transport";
import { FileIcon } from "./FileIcon";
import { PreviewContent, PreviewNotice } from "./PreviewContent";
import { workspaceInspectionClient as api, type Preview } from "./workspaceInspectionClient";
import "./explorer.css";

type Row = WorkspaceBrowserEntry & { depth: number };
type Pages = Map<string, WorkspaceDirectoryListing>;
const clamp = (n: number) => Math.max(18, Math.min(80, n));
function flatten(pages: Pages, expanded: Set<string>) {
  const rows: Row[] = [];
  function append(parent: string, depth: number) {
    for (const entry of pages.get(parent)?.entries ?? []) {
      rows.push({ ...entry, depth });
      if (entry.kind === "directory" && expanded.has(entry.relativePath)) append(entry.relativePath, depth + 1);
    }
  }
  append("", 0);
  return rows;
}
function errorText(lang: Lang, error: unknown, path: string) {
  const key = error instanceof Error ? error.message : "";
  const kind = previewFormat(path).kind;
  const result = tr(lang, key, { limit: previewByteLimits[kind] / 1024 ** 2 });
  return key.startsWith("workspace_") && result !== key ? result : tr(lang, "workspace_preview_invalid");
}
function bytes(n: number) {
  return n < 1024 ? n + " B" : n < 1024 * 1024 ? (n / 1024).toFixed(1) + " KiB" : (n / 1024 ** 2).toFixed(1) + " MiB";
}

class PreviewBoundary extends Component<{ children: ReactNode; error: string }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <PreviewNotice message={this.props.error} /> : this.props.children;
  }
}

export default function FileExplorer({ hs, workspace }: { hs: Handshake; workspace: string }) {
  const t = useT();
  const lang = useStore((s) => s.lang);
  const [pages, setPages] = useState<Pages>(new Map());
  const [expanded, expand] = useState(new Set<string>());
  const [focused, focus] = useState("");
  const [failure, fail] = useState("");
  const [pending, wait] = useState(new Set<string>());
  const [path, select] = useState("");
  const [revision, refresh] = useState(0);
  const [preview, show] = useState<Preview>();
  const [error, setError] = useState("");
  const [split, resize] = useState(43);
  const [menuPath, mark] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const reloadId = useRef(0);
  const jobs = useRef(new Map<string, AbortController>());
  const { open, popup } = useActionMenu();

  const load = useCallback(
    async (folder: string) => {
      const requests = jobs.current;
      requests.get(folder)?.abort();
      const job = new AbortController();
      requests.set(folder, job);
      wait(new Set(requests.keys()));
      fail("");
      try {
        const page = await api.list(hs, workspace, folder, job.signal);
        if (!job.signal.aborted) setPages((old) => new Map(old).set(folder, page));
      } catch (e) {
        if (!job.signal.aborted) {
          setPages((old) => {
            const next = new Map(old);
            next.delete(folder);
            return next;
          });
          fail(errorText(lang, e, folder));
        }
      } finally {
        if (requests.get(folder) === job) {
          requests.delete(folder);
          wait(new Set(requests.keys()));
        }
      }
    },
    [hs, workspace, lang],
  );

  useEffect(() => {
    const requests = jobs.current;
    void load("");
    return () => {
      ++reloadId.current;
      for (const job of requests.values()) job.abort();
      requests.clear();
    };
  }, [load]);

  useEffect(() => {
    if (!path) return;
    show(undefined);
    setError("");
    const job = new AbortController();
    void api
      .preview(hs, workspace, path, job.signal)
      .then((file) => {
        if (!job.signal.aborted) show(file);
      })
      .catch((e) => {
        if (!job.signal.aborted) setError(errorText(lang, e, path));
      });
    return () => job.abort();
  }, [hs, workspace, path, revision, lang]);

  function choose(next: string) {
    show(undefined);
    setError("");
    select(next);
    refresh((n) => n + 1);
  }
  const rows = useMemo(() => flatten(pages, expanded), [pages, expanded]);
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => list.current,
    estimateSize: () => 29,
    overscan: 10,
    getItemKey: (index) => rows[index].relativePath,
  });
  function toggle(row: WorkspaceBrowserEntry) {
    const name = row.relativePath;
    focus(name);
    if (row.kind === "file") {
      choose(name);
      return;
    }
    const next = new Set(expanded);
    if (next.has(name)) {
      for (const expandedFolder of next) {
        if (expandedFolder === name || expandedFolder.startsWith(name + "/")) next.delete(expandedFolder);
      }
    } else {
      next.add(name);
      if (!pending.has(name)) void load(name);
    }
    expand(next);
  }
  function reload() {
    const id = ++reloadId.current;
    // Collapsed folders are refreshed when next expanded. Keep the number
    // of concurrent requests fixed, even for a large project tree.
    const queue = [
      "",
      ...rows.filter((r) => r.kind === "directory" && expanded.has(r.relativePath)).map((r) => r.relativePath),
    ];
    const run = async () => {
      while (id === reloadId.current && queue.length) await load(queue.shift()!);
    };
    for (let i = 0; i < 3; i++) void run();
    if (path) choose(path);
  }
  function options(row: WorkspaceBrowserEntry): Actions {
    const file = row.relativePath;
    const folder = row.kind === "directory";
    const opened = expanded.has(file);
    const withLocation = async (reveal: boolean) => {
      try {
        const location = api.location(hs, workspace, file);
        if (reveal) await revealPathInFinder((await location).path);
        else await copyAction(location.then((entry) => entry.path));
      } catch {
        notify(t(reveal ? "action_reveal_failed" : "action_copy_failed"));
      }
    };
    const result: Actions = [
      {
        label: t(folder ? (opened ? "action_collapse" : "action_expand") : "action_preview"),
        icon: folder ? (opened ? FolderClosed : FolderOpen) : Eye,
        run: () => toggle(row),
      },
      {
        label: t("action_quote"),
        icon: MessageSquarePlus,
        disabled: !currentDraft(),
        run: () => addToDraft("@" + file, "", true),
      },
      { label: t(revealLabel()), icon: FolderSearch, run: () => void withLocation(true) },
      null,
      { label: t("action_path"), icon: Copy, run: () => void withLocation(false) },
      { label: t("action_relative"), icon: Link2, run: () => void copyAction(file) },
      { label: t("action_name"), icon: TextCursorInput, run: () => void copyAction(row.name) },
    ];
    if (preview?.kind === "text" && path === file && !preview.truncated)
      result.push({ label: t("action_contents"), icon: FileText, run: () => void copyAction(preview.text) });
    result.push(null, {
      label: t("action_refresh"),
      icon: RefreshCw,
      run: () => (folder ? void load(file) : choose(file)),
    });
    return result;
  }
  function key(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const row = rows[index];
    let target = index;
    switch (event.key) {
      case "Home":
        target = 0;
        break;
      case "End":
        target = rows.length - 1;
        break;
      case "ArrowDown":
        target++;
        break;
      case "ArrowUp":
        target--;
        break;
      case "ArrowRight":
        if (row.kind === "directory") {
          if (!expanded.has(row.relativePath)) toggle(row);
          else if (rows[index + 1]?.depth > row.depth) target++;
        }
        break;
      case "ArrowLeft":
        if (expanded.has(row.relativePath)) toggle(row);
        else if (row.depth)
          target = rows.findIndex(
            (e) => e.relativePath === row.relativePath.slice(0, row.relativePath.lastIndexOf("/")),
          );
        break;
      default:
        return;
    }
    event.preventDefault();
    if (target === index || !rows[target]) return;
    focus(rows[target].relativePath);
    virtual.scrollToIndex(target, { align: "auto" });
    requestAnimationFrame(() =>
      list.current?.querySelector<HTMLButtonElement>('[data-index="' + target + '"]')?.focus({ preventScroll: true }),
    );
  }
  const active = rows.some((r) => r.relativePath === focused) ? focused : rows[0]?.relativePath;
  const name = path.split("/").pop() ?? path;
  const truncated =
    pages.get("")?.truncated || rows.some((r) => expanded.has(r.relativePath) && pages.get(r.relativePath)?.truncated);
  return (
    <section className="fx-explorer" ref={body}>
      <div className="fx-tree-pane" style={{ flexBasis: path ? split + "%" : "100%" }}>
        <div className="fx-toolbar">
          <strong>{t("preview_files")}</strong>
          <button
            type="button"
            title={t("action_collapse_all")}
            aria-label={t("action_collapse_all")}
            disabled={!expanded.size}
            onClick={() => expand(new Set())}
          >
            <ChevronsDownUp size={15} />
          </button>
          <button type="button" title={t("preview_reload_tree")} aria-label={t("preview_reload_tree")} onClick={reload}>
            <RefreshCw size={14} />
          </button>
        </div>
        {failure && (
          <div className="fx-caption" role="alert">
            {failure}
          </div>
        )}
        <div ref={list} role="tree" aria-label={t("workspace_files")} className="fx-tree" aria-busy={!!pending.size}>
          {!rows.length && !failure && (
            <PreviewNotice message={t(pending.size ? "loading" : "workspace_empty_folder")} />
          )}
          <div style={{ height: virtual.getTotalSize(), position: "relative" }}>
            {virtual.getVirtualItems().map((item) => {
              const row = rows[item.index];
              const folder = row.kind === "directory",
                opened = expanded.has(row.relativePath);
              return (
                <button
                  key={row.relativePath}
                  type="button"
                  role="treeitem"
                  data-index={item.index}
                  aria-level={row.depth + 1}
                  aria-selected={row.relativePath === path}
                  aria-expanded={folder ? opened : undefined}
                  tabIndex={row.relativePath === active ? 0 : -1}
                  className="fx-entry"
                  title={popup ? undefined : row.relativePath}
                  data-context={(!!popup && menuPath === row.relativePath) || undefined}
                  onFocus={() => focus(row.relativePath)}
                  onKeyDown={(e) => key(e, item.index)}
                  style={{ paddingLeft: 6 + row.depth * 16, transform: "translateY(" + item.start + "px)" }}
                  onClick={() => toggle(row)}
                  onContextMenu={(e) => {
                    mark(row.relativePath);
                    open(e, options(row));
                  }}
                >
                  {row.depth > 0 && <i style={{ width: row.depth * 16 }} />}
                  {folder ? <ChevronRight size={13} className="fx-chevron" /> : <span className="fx-spacer" />}
                  <FileIcon path={row.name} folder={folder} expanded={opened} />
                  <span className="fx-name">{row.name}</span>
                  {pending.has(row.relativePath) ? (
                    <small>…</small>
                  ) : opened && pages.get(row.relativePath)?.entries.length === 0 ? (
                    <small>{t("preview_empty_dir")}</small>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
        {truncated && <div className="fx-caption">{t("workspace_truncated")}</div>}
        {!path && !!rows.length && (
          <div className="fx-start">
            <SquareDashed size={14} />
            {t("workspace_select_file")}
          </div>
        )}
      </div>
      {path && (
        <>
          <div
            className="fx-divider"
            role="separator"
            tabIndex={0}
            aria-label={t("preview_resize")}
            aria-valuemin={18}
            aria-valuemax={80}
            aria-valuenow={Math.round(split)}
            onPointerDown={(e) => {
              if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const rect = body.current?.getBoundingClientRect();
              if (rect) resize(clamp((100 * (e.clientY - rect.top)) / rect.height));
            }}
            onDoubleClick={() => resize(43)}
            onKeyDown={(e) => {
              if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                resize(clamp(split + (e.key === "ArrowUp" ? -5 : 5)));
              }
            }}
          />
          <div className="fx-toolbar fx-preview-bar">
            <FileIcon path={path} />
            <strong title={path}>{name}</strong>
            {preview && <small>{bytes(preview.byteSize)}</small>}
            <button
              type="button"
              title={t("preview_reload")}
              aria-label={t("preview_reload")}
              onClick={() => choose(path)}
            >
              <RefreshCw size={14} />
            </button>
            <button
              type="button"
              title={t("preview_more")}
              aria-label={t("preview_more")}
              onClick={(e) => {
                mark(path);
                open(e, options({ relativePath: path, name, kind: "file" }));
              }}
            >
              <MoreHorizontal size={16} />
            </button>
            <button type="button" title={t("preview_close")} aria-label={t("preview_close")} onClick={() => choose("")}>
              <X size={14} />
            </button>
          </div>
          <div className="fx-preview" key={revision}>
            <PreviewBoundary error={t("workspace_preview_invalid")}>
              {error ? (
                <PreviewNotice message={error} />
              ) : preview ? (
                <PreviewContent file={preview} />
              ) : (
                <PreviewNotice message={t("loading")} />
              )}
            </PreviewBoundary>
          </div>
        </>
      )}
      {popup}
    </section>
  );
}
