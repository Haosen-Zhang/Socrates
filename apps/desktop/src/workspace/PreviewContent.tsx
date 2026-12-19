import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { CodeXml, Eye } from "lucide-react";
import { useT } from "../store";
import type { Preview } from "./workspaceInspectionClient";
import { highlightLanguage, type HighlightToken } from "./textFormats";
import { workerJob } from "./workerJob";
import { staticSvg, tablePreview } from "./staticDocuments";

const ModelPreview = lazy(() => import("./model/ModelPreview"));
const PdfPreview = lazy(() => import("./PdfPreview"));

export function PreviewNotice({ message }: { message: string }) {
  return (
    <div className="fx-notice" role="status">
      {message}
    </div>
  );
}
function Source({ path, text }: { path: string; text: string }) {
  const t = useT();
  const language = highlightLanguage(path);
  const markdown = language === "markdown" && text.length <= 48000;
  const table = useMemo(() => tablePreview(path, text), [path, text]);
  const svg = useMemo(() => staticSvg(path, text), [path, text]);
  const formatted = markdown || !!svg || !!table;
  const [rendered, render] = useState(formatted);
  const [tokens, setTokens] = useState<HighlightToken[]>([]);
  const numbers = useMemo(() => {
    if (!language || language === "plaintext" || text.length > 128000) return "";
    const count = text.split("\n").length;
    return count > 6000 ? "" : Array.from({ length: count }, (_, i) => i + 1).join("\n");
  }, [language, text]);
  useEffect(() => {
    if (rendered || !numbers) return;
    const job = new AbortController();
    void workerJob<HighlightToken[]>(
      () => new Worker(new URL("./highlight.worker.ts", import.meta.url), { type: "module" }),
      { language, text },
      job.signal,
      3500,
    )
      .then((items) => {
        if (!job.signal.aborted) setTokens(items);
      })
      .catch(() => {
        /* The complete plain text remains usable even if a grammar times out. */
      });
    return () => job.abort();
  }, [language, text, rendered, numbers]);
  return (
    <>
      {formatted && (
        <button
          type="button"
          className="fx-source-toggle"
          title={t(rendered ? "preview_source" : "preview_rendered")}
          aria-label={t(rendered ? "preview_source" : "preview_rendered")}
          onClick={() => render(!rendered)}
        >
          {rendered ? <CodeXml size={15} /> : <Eye size={15} />}
        </button>
      )}
      {rendered && svg ? (
        <div className="fx-media fx-image">
          <img src={svg} alt={path} decoding="async" draggable={false} onError={() => render(false)} />
        </div>
      ) : rendered && table ? (
        <>
          {table.truncated && <div className="fx-caption">{t("workspace_truncated")}</div>}
          <div className="fx-table" data-quote-from={path}>
            <table>
              <tbody>
                {table.rows.map((row, n) => (
                  <tr key={n}>
                    {row.map((cell, i) => (
                      <td key={i}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : rendered ? (
        <article className="fx-prose md-body" data-quote-from={path}>
          <Markdown
            skipHtml
            remarkPlugins={[remarkGfm]}
            components={{
              a: ({ children }) => <span>{children}</span>,
              img: ({ alt }) => <em>{alt}</em>,
              input: ({ checked }) => <span>{checked ? "☑" : "☐"}</span>,
            }}
          >
            {text}
          </Markdown>
        </article>
      ) : (
        <div className={"fx-code" + (numbers ? "" : " fx-wrap")}>
          {numbers && (
            <div className="fx-lines" aria-hidden>
              {numbers}
            </div>
          )}
          <pre data-quote-from={path}>
            <code>
              {tokens.length
                ? tokens.map(({ value, style }, i) =>
                    style ? (
                      <span key={i} className={style}>
                        {value}
                      </span>
                    ) : (
                      value
                    ),
                  )
                : text}
            </code>
          </pre>
        </div>
      )}
    </>
  );
}

function Media({ file }: { file: Exclude<Preview, { kind: "text" }> }) {
  const t = useT();
  const [url, setUrl] = useState("");
  const [error, fail] = useState(false);
  useEffect(() => {
    const next = URL.createObjectURL(new Blob([file.bytes], { type: file.mime }));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  if (error) return <PreviewNotice message={t("workspace_preview_invalid")} />;
  if (!url) return null;
  return (
    <div className={"fx-media fx-" + file.kind}>
      {file.kind === "image" ? (
        <img src={url} alt={file.relativePath} decoding="async" draggable={false} onError={() => fail(true)} />
      ) : file.kind === "audio" ? (
        <audio src={url} controls preload="metadata" onError={() => fail(true)} />
      ) : (
        <video src={url} controls preload="metadata" playsInline disablePictureInPicture onError={() => fail(true)} />
      )}
    </div>
  );
}

function Office({ bytes, path }: { path: string; bytes: ArrayBuffer }) {
  const t = useT();
  const [content, setContent] = useState<{ text: string; truncated: boolean }>();
  const [status, show] = useState("loading");
  useEffect(() => {
    const job = new AbortController();
    void workerJob<{ text: string; truncated: boolean }>(
      () => new Worker(new URL("./office.worker.ts", import.meta.url), { type: "module" }),
      bytes,
      job.signal,
    )
      .then((result) => {
        if (!job.signal.aborted) setContent(result);
      })
      .catch((e) => {
        if (!job.signal.aborted) show(e.message);
      });
    return () => job.abort();
  }, [bytes]);
  if (!content) return <PreviewNotice message={t(status)} />;
  return (
    <>
      <div className="fx-caption">
        {t("preview_plain")}
        {content.truncated && " · " + t("workspace_truncated")}
      </div>
      <div className="fx-code fx-wrap">
        <pre data-quote-from={path}>{content.text}</pre>
      </div>
    </>
  );
}

export function PreviewContent({ file }: { file: Preview }) {
  const t = useT();
  const path = file.relativePath;
  if (!file.byteSize) return <PreviewNotice message={t("preview_empty")} />;
  if (file.kind === "text")
    return (
      <>
        {file.truncated && <div className="fx-caption">{t("workspace_truncated")}</div>}
        <Source path={path} text={file.text} />
      </>
    );
  if (file.kind === "office") return <Office bytes={file.bytes} path={path} />;
  if (file.kind === "pdf" || file.kind === "model")
    return (
      <Suspense fallback={<PreviewNotice message={t("loading")} />}>
        {file.kind === "pdf" ? <PdfPreview bytes={file.bytes} /> : <ModelPreview bytes={file.bytes} path={path} />}
      </Suspense>
    );
  return <Media file={file} />;
}
