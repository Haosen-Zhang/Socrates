import { previewFormat, previewByteLimits, type PreviewKind } from "@socrates/core";
import type {
  WorkspaceDirectoryListing,
  WorkspaceFilePreview,
  WorkspaceGitDiff,
  WorkspaceGitStatus,
} from "@socrates/core";
import { requireOk, sidecarFetch, type Handshake } from "../transport";

export type Preview =
  | (WorkspaceFilePreview & { kind: "text" })
  | { kind: Exclude<PreviewKind, "text">; relativePath: string; mime: string; bytes: ArrayBuffer; byteSize: number };

function query(path: string): string {
  return encodeURIComponent(path);
}

export const workspaceInspectionClient = {
  list(hs: Handshake, workspaceId: string, path = "", signal?: AbortSignal) {
    return sidecarFetch(hs, `/content/workspaces/${workspaceId}/tree?path=${query(path)}`, {
      signal,
      cache: "no-store",
    }).then(requireOk<WorkspaceDirectoryListing>);
  },
  location(hs: Handshake, workspaceId: string, path: string) {
    return sidecarFetch(hs, `/content/workspaces/${workspaceId}/location?path=${query(path)}`, {
      cache: "no-store",
    }).then(requireOk<{ path: string }>);
  },
  async preview(hs: Handshake, workspaceId: string, path: string, signal?: AbortSignal): Promise<Preview> {
    const res = await sidecarFetch(hs, `/content/workspaces/${workspaceId}/file?path=${query(path)}`, {
      signal,
      cache: "no-store",
    });
    const { kind, mime } = previewFormat(path);
    if (kind === "text" || !res.ok) return { ...(await requireOk<WorkspaceFilePreview>(res)), kind: "text" };
    if (!res.headers.get("Content-Type")?.startsWith("application/octet-stream"))
      throw Error("workspace_preview_invalid");
    const bytes = await res.arrayBuffer();
    if (bytes.byteLength > previewByteLimits[kind]) throw Error("workspace_preview_too_large");
    return { relativePath: path, kind, mime, bytes, byteSize: bytes.byteLength };
  },
  status(hs: Handshake, workspaceId: string) {
    return sidecarFetch(hs, `/content/workspaces/${workspaceId}/git/status`).then(requireOk<WorkspaceGitStatus>);
  },
  diff(hs: Handshake, workspaceId: string, path: string) {
    return sidecarFetch(hs, `/content/workspaces/${workspaceId}/git/diff?path=${query(path)}`).then(
      requireOk<WorkspaceGitDiff>,
    );
  },
};
