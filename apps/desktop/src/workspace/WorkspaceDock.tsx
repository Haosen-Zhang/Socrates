import { PatchView } from "./PatchView";
import type { WorkspaceGitDiff, WorkspaceGitStatus } from "@socrates/core";
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { useT } from "../store";
import { workspaceInspectionClient } from "./workspaceInspectionClient";
import type { Handshake } from "../transport";
import type { WorkspaceDockMode } from "./workspaceDockState";
import WorkspaceDockTabs from "./WorkspaceDockTabs";
import PanelResizeHandle from "../layout/PanelResizeHandle";

// Document codecs and the file icon set are only needed when the tree opens.
const FileExplorer = lazy(() => import("./FileExplorer"));

function workspaceError(cause: unknown) {
  return cause instanceof Error ? cause.message : String(cause);
}

export default function WorkspaceDock({
  handshake,
  workspaceId,
  mode,
  overview,
  onSelect,
  onClose,
  resize,
}: {
  handshake: Handshake | null;
  workspaceId: string | null;
  mode: Exclude<WorkspaceDockMode, "closed">;
  overview: ReactNode;
  onSelect: (mode: Exclude<WorkspaceDockMode, "closed">) => void;
  onClose: () => void;
  resize?: {
    size: number;
    min: number;
    max: number;
    label: string;
    onResize: (size: number) => void;
    onCommit: (size: number) => void;
  };
}) {
  const t = useT();
  const [status, setStatus] = useState<WorkspaceGitStatus | null>(null);
  const [diff, setDiff] = useState<WorkspaceGitDiff | null>(null);
  const [selectedDiff, setSelectedDiff] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const request = useRef(0);
  const diffRequest = useRef(0);

  useEffect(() => {
    const id = ++request.current;
    setError("");
    setLoading(true);
    setDiff(null);
    setStatus(null);
    setSelectedDiff("");
    if (mode !== "diff") {
      setLoading(false);
      return () => {
        request.current += 1;
      };
    }
    if (!handshake || !workspaceId) {
      setError("workspace_required_for_tools");
      setLoading(false);
      return () => {
        request.current += 1;
      };
    }
    void workspaceInspectionClient
      .status(handshake, workspaceId)
      .then((result) => {
        if (id !== request.current) return;
        setStatus(result);
        setSelectedDiff(result.files[0]?.relativePath ?? "");
      })
      .catch((cause) => {
        if (id === request.current) setError(workspaceError(cause));
      })
      .finally(() => {
        if (id === request.current) setLoading(false);
      });
    return () => {
      request.current += 1;
    };
  }, [handshake, workspaceId, mode]);

  useEffect(() => {
    if (mode !== "diff" || !selectedDiff || !handshake || !workspaceId) {
      setDiff(null);
      return;
    }
    const id = ++diffRequest.current;
    setLoading(true);
    setDiff(null);
    setError("");
    void workspaceInspectionClient
      .diff(handshake, workspaceId, selectedDiff)
      .then((result) => {
        if (id === diffRequest.current) setDiff(result);
      })
      .catch((cause) => {
        if (id === diffRequest.current) setError(workspaceError(cause));
      })
      .finally(() => {
        if (id === diffRequest.current) setLoading(false);
      });
    return () => {
      diffRequest.current += 1;
    };
  }, [handshake, workspaceId, mode, selectedDiff]);

  const label =
    mode === "overview" ? t("workspace_overview") : mode === "files" ? t("workspace_files") : t("workspace_changes");
  return (
    <aside className="pixel-workspace-dock" aria-label={label}>
      {resize && <PanelResizeHandle edge="start" {...resize} />}
      <header className="pixel-workspace-dock__header">
        <WorkspaceDockTabs mode={mode} hasWorkspace={!!handshake && !!workspaceId} onSelect={onSelect} />
        <button type="button" className="pixel-workspace-dock__close" aria-label={t("close")} onClick={onClose}>
          ×
        </button>
      </header>
      {error && (
        <div role="alert" className="pixel-workspace-dock__error">
          {error.startsWith("workspace_") ? t(error) : error}
        </div>
      )}
      {mode === "diff" && loading && <div className="pixel-workspace-dock__empty">{t("loading")}</div>}
      {mode === "overview" ? (
        <div className="pixel-workspace-dock__overview">{overview}</div>
      ) : mode === "files" ? (
        handshake && workspaceId ? (
          <Suspense fallback={<div className="pixel-workspace-dock__empty">{t("loading")}</div>}>
            <FileExplorer key={workspaceId} hs={handshake} workspace={workspaceId} />
          </Suspense>
        ) : (
          <div className="pixel-workspace-dock__empty">{t("workspace_required_for_tools")}</div>
        )
      ) : (
        <>
          {status?.state === "not_git" ? (
            <div className="pixel-workspace-dock__empty">{t("workspace_not_git")}</div>
          ) : (
            <div className="pixel-workspace-diff-list">
              {status?.files.map((file) => (
                <button
                  key={file.relativePath}
                  type="button"
                  className={selectedDiff === file.relativePath ? "is-selected" : ""}
                  onClick={() => setSelectedDiff(file.relativePath)}
                >
                  <span>{file.status[0]?.toUpperCase()}</span>
                  {file.relativePath}
                </button>
              ))}
            </div>
          )}
          {status?.state === "ready" && status.files.length === 0 && !loading && (
            <div className="pixel-workspace-dock__empty">{t("workspace_no_changes")}</div>
          )}
          {status?.truncated && <p className="pixel-workspace-dock__notice">{t("workspace_truncated")}</p>}
          <div className="pixel-workspace-diff-view">
            {diff?.binary ? (
              <div className="pixel-workspace-dock__empty">{t("workspace_binary_diff")}</div>
            ) : diff ? (
              <PatchView
                path={diff.relativePath}
                patch={diff.patch}
                fallback={<div className="pixel-workspace-dock__empty">{t("loading")}</div>}
              />
            ) : null}
            {diff?.truncated && <p>{t("workspace_truncated")}</p>}
          </div>
        </>
      )}
    </aside>
  );
}
