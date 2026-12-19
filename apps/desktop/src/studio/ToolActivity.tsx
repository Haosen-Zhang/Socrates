import { Collapsible } from "@base-ui/react/collapsible";
import {
  Check,
  ChevronRight,
  FilePenLine,
  FileText,
  FolderTree,
  LoaderCircle,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { StudioTask, StudioToolStep } from "@socrates/core";
import { PatchView } from "../workspace/PatchView";
import { modelName, notice, type Lang, type Request } from "./model";
import { isReadOnlyStudioTool, type StudioToolPolicy } from "./toolPolicy";
import "./tool-activity.css";

export interface ToolProps {
  request: Request;
  refresh: (id?: string) => Promise<void>;
  project: string;
  t: Lang;
  toolPolicy?: StudioToolPolicy;
  onChangeToolPolicy?: (policy: StudioToolPolicy) => void;
  autoApproving?: boolean;
}

function formatResult(raw: string, t: Lang) {
  try {
    const data = JSON.parse(raw);
    if ("exitCode" in data)
      return [
        t("退出码 ", "Exit code ") + data.exitCode,
        data.stdout,
        data.stderr && "stderr\n" + data.stderr,
        data.truncated && "…",
      ]
        .filter(Boolean)
        .join("\n");
    const entries = data.matches ?? data.entries;
    if (Array.isArray(entries))
      return (entries.join("\n") || t("没有条目", "No entries")) + (data.truncated ? "\n…" : "");
    return typeof data.text === "string"
      ? data.text + (data.truncated ? "\n…" : "")
      : typeof data.diff === "string"
        ? data.diff
        : JSON.stringify(data, null, 2);
  } catch {
    return raw;
  }
}

export function ToolActivity({
  step,
  turn,
  request,
  project,
  t,
  refresh,
  toolPolicy,
  onChangeToolPolicy,
  autoApproving = false,
}: ToolProps & { turn: StudioTask; step: StudioToolStep }) {
  const pending = step.status === "pending" && turn.status === "running";
  const readOnly = isReadOnlyStudioTool(step.tool);
  const [open, setOpen] = useState(() => (pending && !autoApproving) || step.status === "failed");
  const prevStatus = useRef(step.status);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string>();
  const [error, fail] = useState("");
  const path = turn.session + "/tasks/" + turn.id + "/tools";
  const binding = turn.roles[step.role];
  const Icon = { read: FileText, write: FilePenLine, search: Search, list: FolderTree, run: Terminal }[step.tool];
  const labels = {
    read: t("读取", "Read"),
    write: t("写入", "Write"),
    list: t("列目录", "List"),
    search: t("查找", "Search"),
    run: t("运行", "Run"),
  };
  const target = step.tool === "run" ? step.label : String(step.input.path ?? step.input.query);
  const statusLabel = autoApproving
    ? t("自动允许中", "Auto-allowing")
    : {
        pending: t("等待确认", "Needs approval"),
        running: t("执行中", "Running"),
        done: t("完成", "Done"),
        denied: t("已拒绝", "Declined"),
        failed: t("失败", "Failed"),
        interrupted: t("已中断", "Interrupted"),
      }[step.status];

  // Controlled collapse lifecycle without remounting DOM:
  // open on pending/failed; collapse cleanly when a completed step finishes.
  useEffect(() => {
    const previous = prevStatus.current;
    prevStatus.current = step.status;
    if (previous === step.status) return;
    if (step.status === "pending" && !autoApproving) setOpen(true);
    else if (step.status === "failed") setOpen(true);
    else if (step.status === "done") setOpen(false);
  }, [step.status, autoApproving]);

  useEffect(() => {
    if (!pending) {
      fail("");
      return;
    }
    if (autoApproving) return;
    let current = true;
    void request<{ preview: string }>(path + "/" + step.id)
      .then((info) => {
        if (current) setPreview(info.preview);
      })
      .catch((e) => {
        if (!current) return;
        const msg = String(e);
        if (msg.includes("studio_tool_expired")) return;
        fail(msg);
      });
    return () => {
      current = false;
    };
  }, [pending, autoApproving, path, step.id, request]);

  async function decide(decision: "allow" | "deny", nextPolicy?: StudioToolPolicy) {
    if (busy || !pending) return;
    setBusy(true);
    fail("");
    if (nextPolicy && onChangeToolPolicy) onChangeToolPolicy(nextPolicy);
    try {
      await request(path, { id: step.id, epoch: turn.epoch, decision });
    } catch (e) {
      fail(String(e));
    }
    try {
      await refresh(turn.id);
    } catch (e) {
      fail(String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Collapsible.Root open={open} onOpenChange={setOpen} className="st-action" data-status={step.status}>
      <Collapsible.Trigger className="st-action-trigger">
        <Icon size={15} />
        <b>{labels[step.tool]}</b>
        <span title={target}>{target}</span>
        <span className="st-action-status-badge">
          {step.status === "done" ? (
            <Check size={12} />
          ) : step.status === "running" || autoApproving ? (
            <LoaderCircle size={12} />
          ) : pending ? (
            <ShieldCheck size={12} />
          ) : (
            <X size={12} />
          )}
          {statusLabel}
        </span>
        <ChevronRight className="st-action-arrow" size={14} />
      </Collapsible.Trigger>
      <Collapsible.Panel className="st-action-detail">
        <div className="st-action-meta">
          <span>
            {turn.mode === "direct" ? t("对话", "Direct") : modelName(step.role, t)} · {binding?.runtime} /{" "}
            {binding?.model}
          </span>
          <code title={project}>{project}</code>
        </div>
        {pending && step.tool === "write" && preview !== undefined ? (
          preview ? (
            <div className="st-tool-patch">
              <PatchView path={target} patch={preview} fallback={<pre>{preview}</pre>} />
              <details>
                <summary>{t("原始差异", "Raw diff")}</summary>
                <pre>{preview}</pre>
              </details>
            </div>
          ) : (
            <p>{t("无内容差异", "No content changes")}</p>
          )
        ) : null}
        <details open={pending && step.tool === "run"}>
          <summary>{t("请求参数", "Parameters")}</summary>
          <pre>{JSON.stringify(step.input, null, 2)}</pre>
        </details>
        {step.output && (
          <>
            <small>{t("工具返回", "Output")}</small>
            <pre>{formatResult(step.output, t)}</pre>
          </>
        )}
        {(error || step.error) && <p role="alert">{notice(error || step.error!, t)}</p>}
        {pending && !autoApproving && (
          <div className="st-action-bar">
            <small>
              {step.tool === "run"
                ? t("验证命令可能执行项目代码并修改文件。", "Command may execute project code and modify files.")
                : step.tool === "write"
                  ? t("批准后将写入上述差异，拒绝将结束本轮。", "Approve to apply the diff above; decline ends the turn.")
                  : t("批准后将结果返回模型并继续。", "Allow to return result to the model and continue.")}
            </small>
            <div className="st-action-actions">
              <button type="button" disabled={busy} onClick={() => void decide("deny")}>
                {t("拒绝", "Decline")}
              </button>
              {readOnly && toolPolicy === "ask" && onChangeToolPolicy && (
                <button
                  type="button"
                  disabled={busy || preview === undefined}
                  title={t("批准此项并自动允许后续只读操作", "Allow and auto-approve future read-only tools")}
                  onClick={() => void decide("allow", "auto_read")}
                >
                  <Sparkles size={13} />
                  {t("自动允许只读", "Auto-allow reads")}
                </button>
              )}
              <button
                type="button"
                disabled={busy || preview === undefined}
                className="primary"
                onClick={() => void decide("allow")}
              >
                <ShieldCheck size={14} />
                {t("允许", "Allow")}
              </button>
            </div>
          </div>
        )}
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}
