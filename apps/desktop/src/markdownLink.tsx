import { Check, Copy } from "lucide-react";
import { isValidElement, type ReactNode } from "react";
import type { Components } from "react-markdown";
import { copyText } from "./clipboard";
import { useTransientFlag } from "./useTransientFlag";

/**
 * Agent 输出里的 Markdown 链接不能劫持 webview 导航。
 *
 * 之前 `[test.md](test.md)` 渲染成裸 `<a href="test.md">`，点击后 WKWebView 会去加载那个
 * 相对 URL，把整个 SPA 冲走、重载到某个默认房间（就是那个归档的 Nature 房间）。
 * 现在一律 preventDefault：http(s) 交给系统浏览器，其余(工作区相对路径等)不做任何导航。
 */
export function isExternalHref(href: string | undefined): href is string {
  return !!href && /^https?:\/\//iu.test(href);
}

async function openExternal(href: string): Promise<void> {
  try {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(href);
  } catch {
    // 非 Tauri 环境(浏览器预览)忽略——反正也不该劫持导航
  }
}

function extractText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return extractText(node.props.children);
  return "";
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const [copied, markCopied] = useTransientFlag(1600);
  const codeChild = isValidElement<{ className?: string; children?: ReactNode }>(children) ? children : null;
  const langMatch = codeChild?.props.className?.match(/language-([\w-]+)/);
  const language = langMatch?.[1] ?? "";
  const raw = extractText(codeChild ? codeChild.props.children : children).replace(/\n$/, "");

  return (
    <div className="md-code-block">
      <div className="md-code-block__header">
        <span className="md-code-block__lang">{language || "code"}</span>
        <button
          type="button"
          className="md-code-block__copy"
          aria-label="Copy code"
          onClick={() => {
            void copyText(raw).then((ok) => {
              if (ok) markCopied();
            });
          }}
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre>{children}</pre>
    </div>
  );
}

export const MD_COMPONENTS: Components = {
  a({ href, children, ...props }) {
    return (
      <a
        {...props}
        href={href}
        onClick={(event) => {
          event.preventDefault();
          if (isExternalHref(href)) void openExternal(href);
        }}
      >
        {children}
      </a>
    );
  },
  pre({ children }) {
    return <CodeBlock>{children}</CodeBlock>;
  },
};
