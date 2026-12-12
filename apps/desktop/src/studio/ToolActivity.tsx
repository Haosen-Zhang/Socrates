import { PatchView } from "../workspace/PatchView";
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
  Terminal,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { StudioTask, StudioToolStep } from "@socrates/core";
import { modelName, notice, type Request, type Lang } from "./model";
import "./tool-activity.css";

export interface ToolProps {
  request: Request;
  refresh: (id?: string) => Promise<void>;
  project: string;
  t: Lang;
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
}: ToolProps & { turn: StudioTask; step: StudioToolStep }) {
  const pending = step.status === "pending" && turn.status === "running";
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string>();
  const [error, fail] = useState("");
  const path = turn.session + "/tasks/" + turn.id + "/tools";
  const binding = turn.roles[step.role];
  const Icon = { read: FileText, write: FilePenLine, search: Search, list: FolderTree, run: Terminal }[step.tool];
  const labels = {
    read: t("读取文件", "Read file"),
    write: t("写入文件", "Write file"),
    list: t("列出目录", "List folder"),
    search: t("查找文件", "Find files"),
    run: t("运行验证命令", "Run verification"),
  };
  const target = step.tool === "run" ? step.label : String(step.input.path ?? step.input.query);
  const status = {
    pending: t("等待批准", "Needs approval"),
    running: t("执行中", "Running"),
    done: t("已完成", "Done"),
    denied: t("已拒绝", "Declined"),
    failed: t("失败", "Failed"),
    interrupted: t("已中断", "Interrupted"),
  }[step.status];
  useEffect(() => {
    if (!pending) return;
    let current = true;
    void request<{ preview: string }>(path + "/" + step.id)
      .then((info) => {
        if (current) setPreview(info.preview);
      })
      .catch((e) => {
        if (current) fail(String(e));
      });
    return () => {
      current = false;
    };
  }, [pending, path, step.id, request]);
  async function decide(decision: "allow" | "deny") {
    if (busy || !pending) return;
    setBusy(true);
    fail("");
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
    <Collapsible.Root
      key={step.status}
      defaultOpen={pending || step.status === "failed"}
      className="st-action"
      data-status={step.status}
    >
      <Collapsible.Trigger className="st-action-trigger">
        <Icon size={16} />
        <b>{labels[step.tool]}</b>
        <span title={target}>{target}</span>
        {step.status === "done" ? (
          <Check size={14} />
        ) : step.status === "running" ? (
          <LoaderCircle size={14} />
        ) : pending ? (
          <ShieldCheck size={15} />
        ) : (
          <X size={14} />
        )}
        <small>{status}</small>
        <ChevronRight className="st-action-arrow" size={15} />
      </Collapsible.Trigger>
      <Collapsible.Panel className="st-action-detail">
        <small>
          {turn.mode === "direct" ? t("对话", "Direct") : modelName(step.role, t)} · {binding?.runtime} /{" "}
          {binding?.model}
        </small>
        <code>{project}</code>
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
        <details open={pending && step.tool !== "write"}>
          <summary>{t("请求参数", "Input")}</summary>
          <pre>{JSON.stringify(step.input, null, 2)}</pre>
        </details>
        {step.output && (
          <>
            <small>{t("工具返回", "Output")}</small>
            <pre>{formatResult(step.output, t)}</pre>
          </>
        )}
        {(error || step.error) && <p role="alert">{notice(error || step.error!, t)}</p>}
        {pending && (
          <>
            <p>
              {step.tool === "run"
                ? t("验证命令可能执行项目代码并修改文件。", "Project code can run and modify files. ")
                : null}
              {t(
                "批准后将把结果发给此模型并继续本轮，可能产生费用。拒绝将结束本轮。",
                "Allow once to send the result to this model and continue. Charges may apply. Declining ends the turn.",
              )}
            </p>
            <div className="st-action-actions">
              <button disabled={busy} onClick={() => void decide("deny")}>
                {t("拒绝", "Decline")}
              </button>
              <button disabled={busy || preview === undefined} className="primary" onClick={() => void decide("allow")}>
                <ShieldCheck size={15} />
                {t("仅允许这一次", "Allow once")}
              </button>
            </div>
          </>
        )}
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}
