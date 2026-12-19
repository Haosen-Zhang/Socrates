import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  AnnotationMode,
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
  type RenderTask,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import worker from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { useT } from "../store";

GlobalWorkerOptions.workerSrc = worker;

// Render one bounded canvas at a time. No embedded browser, forms, actions or JS.
export default function PdfPreview({ bytes }: { bytes: ArrayBuffer }) {
  const t = useT();
  const ref = useRef<HTMLCanvasElement>(null);
  const [file, setFile] = useState<PDFDocumentProxy>();
  const [page, go] = useState(1);
  const [state, setState] = useState("loading");
  useEffect(() => {
    let active = true;
    const load = getDocument({
      data: bytes.slice(0),
      useWasm: false,
      disableFontFace: true,
      useSystemFonts: true,
      useWorkerFetch: false,
      disableAutoFetch: true,
      disableStream: true,
      disableRange: true,
      maxImageSize: 8000000,
      canvasMaxAreaInBytes: 16000000,
    });
    const timer = setTimeout(() => {
      setState("workspace_preview_timeout");
      void load.destroy();
    }, 10000);
    void load.promise
      .then((doc) => {
        if (active) setFile(doc);
      })
      .catch(() => {
        if (active) setState("workspace_preview_invalid");
      })
      .finally(() => clearTimeout(timer));
    return () => {
      active = false;
      clearTimeout(timer);
      void load.destroy();
    };
  }, [bytes]);

  useEffect(() => {
    const canvas = ref.current;
    if (!file || !canvas) return;
    let task: RenderTask | undefined;
    let active = true;
    setState("loading");
    const timer = setTimeout(() => {
      active = false;
      task?.cancel();
      setState("workspace_preview_timeout");
    }, 10000);
    void file
      .getPage(page)
      .then(async (item) => {
        if (!active) return;
        const view = item.getViewport({ scale: 1 });
        const viewport = item.getViewport({ scale: Math.min(2, 1500 / Math.max(view.width, view.height)) });
        if (!(viewport.width > 0 && viewport.height > 0 && Math.max(viewport.width, viewport.height) <= 1501))
          throw Error();
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        task = item.render({ canvas, viewport, annotationMode: AnnotationMode.DISABLE });
        await task.promise;
        if (active) setState("");
        item.cleanup();
      })
      .catch(() => {
        if (active) setState("workspace_preview_invalid");
      })
      .finally(() => clearTimeout(timer));
    return () => {
      active = false;
      clearTimeout(timer);
      task?.cancel();
    };
  }, [file, page]);

  return (
    <div className="fx-document">
      {file && (
        <div className="fx-page">
          <button type="button" aria-label={t("preview_prev")} disabled={page <= 1} onClick={() => go(page - 1)}>
            <ChevronLeft size={14} />
          </button>
          <span>
            {page} / {file.numPages}
          </span>
          <button
            type="button"
            aria-label={t("preview_next")}
            disabled={page >= file.numPages}
            onClick={() => go(page + 1)}
          >
            <ChevronRight size={14} />
          </button>
        </div>
      )}
      {state && (
        <p className="fx-notice" role="status">
          {t(state)}
        </p>
      )}
      <canvas hidden={!!state} ref={ref} />
    </div>
  );
}
