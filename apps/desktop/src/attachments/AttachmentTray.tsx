import { open } from "@tauri-apps/plugin-dialog";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useCallback, useEffect, useState } from "react";
import { useStore, useT, type RoomOperationTarget } from "../store";
import { ATTACHMENT_TRAY_KEYS, useStorePick } from "../selectors";
import { Paperclip } from "lucide-react";

export function AttachmentImage({ id, alt, className = "h-12 w-12" }: { id: string; alt: string; className?: string }) {
  const handshake = useStore((state) => state.handshake);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!handshake) return;
    let active = true;
    let objectUrl: string | null = null;
    void fetch(`http://127.0.0.1:${handshake.port}/content/attachments/${id}`, { headers: { Authorization: `Bearer ${handshake.token}` } })
      .then((response) => response.ok ? response.blob() : Promise.reject(new Error("preview_failed")))
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        if (active) setUrl(objectUrl);
      }).catch(() => {});
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [handshake, id]);
  return url ? <img src={url} alt={alt} className={`${className} object-cover [image-rendering:auto]`} /> : <span className={`${className} animate-pulse bg-neutral-200`} />;
}

export default function AttachmentTray() {
  const { activeWorkspace, workspaces, sessions, currentSessionId, draftAttachments, draftWorkspaceRefs, importWorkspaceAttachment, importClipboardAttachment, removeDraftAttachment, removeDraftWorkspaceRef, captureRoomTarget, attachmentError, attachmentImports } = useStorePick(...ATTACHMENT_TRAY_KEYS);
  const boundId = sessions.find((session) => session.id === currentSessionId)?.workspaceId;
  const workspace = (boundId ? workspaces.find((item) => item.id === boundId) : null) ?? activeWorkspace;
  const t = useT();

  const addPaths = useCallback(async (paths: string[], target: RoomOperationTarget) => {
    for (const path of paths.slice(0, 10)) {
      try { await importWorkspaceAttachment(path, target); }
      catch { /* The owning room retains the import error. */ }
    }
  }, [importWorkspaceAttachment]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void getCurrentWebview().onDragDropEvent((event) => {
      if (event.payload.type === "drop") void addPaths(event.payload.paths, captureRoomTarget());
    }).then((dispose) => { if (disposed) dispose(); else unlisten = dispose; }).catch(() => {});
    return () => { disposed = true; unlisten?.(); };
  }, [addPaths, captureRoomTarget]);

  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      const files = [...(event.clipboardData?.files ?? [])].slice(0, 10);
      if (!files.length) return;
      event.preventDefault();
      const target = captureRoomTarget();
      void (async () => {
        for (const file of files) {
          try { await importClipboardAttachment(file, target); }
          catch { /* The owning room retains the import error. */ }
        }
      })();
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, [importClipboardAttachment, captureRoomTarget]);

  const choose = async () => {
    const target = captureRoomTarget();
    const selected = await open({ multiple: true, directory: false });
    if (selected) await addPaths(Array.isArray(selected) ? selected : [selected], target);
  };

  return (
    <div className="wb-attachments">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" title={t("attach_file")} aria-label={t("attach_file")} className="wb-control" disabled={!workspace} onClick={() => void choose()}>
          <Paperclip size={17} />
        </button>
        {draftWorkspaceRefs.map((reference) => (
          <button key={reference.id} type="button" className="pixel-chip" onClick={() => removeDraftWorkspaceRef(reference.id)}>@{reference.relativePath} ×</button>
        ))}
        {draftAttachments.map((attachment) => (
          <div key={attachment.id} className="pixel-attachment-chip flex items-center gap-2 p-1.5 text-xs">
            {attachment.mediaType.startsWith("image/") && <AttachmentImage id={attachment.id} alt={attachment.filename} />}
            <span className="max-w-40 truncate">{attachment.filename}</span>
            <button type="button" aria-label={`Remove ${attachment.filename}`} onClick={() => removeDraftAttachment(attachment.id)}>×</button>
          </div>
        ))}
      </div>
      {attachmentImports > 0 && <div role="status" className="mb-2 text-xs text-neutral-500">{t("attachment_importing")}</div>}
      {attachmentError && <div role="alert" className="mb-2 text-xs text-red-700">{t(attachmentError)}</div>}
    </div>
  );
}
