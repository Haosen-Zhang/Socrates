import { useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { useT } from "../../store";
import { workerJob } from "../workerJob";
import type { PreviewMesh } from "./mesh";
import { mountModel } from "./renderer";

export default function ModelPreview({ path, bytes }: { path: string; bytes: ArrayBuffer }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const scene = useRef<ReturnType<typeof mountModel> | null>(null);
  const [status, setStatus] = useState("loading");
  useEffect(() => {
    const job = new AbortController();
    setStatus("loading");
    void workerJob<PreviewMesh>(
      () => new Worker(new URL("./model.worker.ts", import.meta.url), { type: "module" }),
      { path, bytes },
      job.signal,
    )
      .then((mesh) => {
        if (!job.signal.aborted && ref.current) {
          scene.current = mountModel(ref.current, mesh);
          setStatus("");
        }
      })
      .catch((e) => {
        if (!job.signal.aborted) setStatus(/^workspace_/.test(e.message) ? e.message : "workspace_model_invalid");
      });
    return () => {
      job.abort();
      scene.current?.dispose();
      scene.current = null;
    };
  }, [bytes, path]);
  return (
    <div className="fx-model">
      <div className="fx-orbit" ref={ref} tabIndex={0} role="img" aria-label={path + " · " + t("preview_rotate")} />
      {status ? (
        <p role="status" className="fx-notice">
          {t(status)}
        </p>
      ) : (
        <div className="fx-orbit-bar">
          <span>{t("preview_rotate")}</span>
          <button
            type="button"
            title={t("preview_reset")}
            aria-label={t("preview_reset")}
            onClick={() => scene.current?.reset()}
          >
            <RotateCcw size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
