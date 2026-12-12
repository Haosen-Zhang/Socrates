import { Popover } from "@base-ui/react/popover";
import { Gauge, RefreshCw, X } from "lucide-react";
import { useEffect, useState, useMemo } from "react";
import { create } from "zustand";
import type { ExternalKind, StudioBinding, StudioConnection, StudioQuota } from "@socrates/core";
import type { Handshake } from "../transport";
import { api, type Lang, type Request } from "./model";
import { compactQuota, isCurrent, labelFor, windowsFor } from "./quotaModel";
import "./quota.css";

type Entry = { pending?: boolean; quota?: StudioQuota };
const useLimits = create<Partial<Record<ExternalKind, Entry>>>(() => ({}));

async function refresh(runtime: ExternalKind, id: string, request: Request) {
  if (useLimits.getState()[runtime]?.pending) return;
  useLimits.setState({ [runtime]: { pending: true } });
  try {
    const quota = await request<StudioQuota>(id + "/quota", { runtime });
    useLimits.setState({ [runtime]: { quota } });
  } catch {
    useLimits.setState({
      [runtime]: {
        quota: {
          windows: [],
          source: runtime === "codex" ? "codex" : "agy",
          unavailable: "failed",
          checkedAt: Date.now(),
        },
      },
    });
  }
}

function useNow() {
  const [, set] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => set(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  return Date.now();
}

function QuotaRows({ quota: q, t }: { quota: StudioQuota; t: Lang }) {
  const now = useNow();
  if (q.unavailable)
    return (
      <small role="status">
        {
          {
            missing: t("未找到客户端", "Client not found"),
            update: t(
              "请升级 agy，建议使用 1.5.28 或更新版本。",
              "Update agy. Version 1.5.28 or newer is recommended.",
            ),
            account: t(
              "Codex 需要 ChatGPT 登录才能读取订阅额度。",
              "Sign into Codex with ChatGPT to read subscription limits.",
            ),
            failed: t("未获取到额度，请检查客户端登录状态。", "No quota reported. Check the client sign-in."),
          }[q.unavailable]
        }
      </small>
    );
  const rows = windowsFor(q);
  const date = (value: number) =>
    new Date(value).toLocaleString(t("zh-CN", "en"), {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  return (
    <>
      {rows.map((w, index) => {
        const current = isCurrent(q, w, now);
        return (
          <div key={index} className="st-quota-window">
            {rows[index - 1]?.group !== w.group && <b>{w.group}</b>}
            <div>
              <span>{labelFor(w.minutes, t)}</span>
              <strong>{current ? t("剩余 ", "") + w.remaining + "%" + t("", " left") : t("已过期", "Stale")}</strong>
            </div>
            {current && (
              <progress aria-label={w.group + " · " + labelFor(w.minutes, t)} value={w.remaining} max={100} />
            )}
            {current && w.resetsAt && (
              <small>
                {t("重置于 ", "Resets ")}
                {date(w.resetsAt)}
              </small>
            )}
          </div>
        );
      })}
      <small>
        {q.plan && q.plan + " · "}
        {t("更新于 ", "Updated ")}
        {date(q.checkedAt)}
      </small>
    </>
  );
}

export function QuotaPanel({
  t,
  id,
  request,
  runtime,
}: {
  t: Lang;
  id: string;
  request: Request;
  runtime: ExternalKind;
}) {
  const entry = useLimits((s) => s[runtime]);
  return (
    <div className="st-quota-card">
      <div className="st-quota-heading">
        <span>{runtime === "codex" ? "Codex" : "Antigravity"} CLI</span>
        <button type="button" disabled={entry?.pending} onClick={() => void refresh(runtime, id, request)}>
          <RefreshCw size={13} />
          {entry?.pending ? t("读取中…", "Checking…") : t("刷新额度", "Refresh limits")}
        </button>
      </div>
      {entry?.quota && <QuotaRows quota={entry.quota} t={t} />}
      <small>
        {runtime === "codex"
          ? t("读取当前 CLI 登录账户，不发起推理。", "Reads the CLI account without inference.")
          : t("读取 agy CLI 账户，可能与 ACP 账户不同。", "The agy CLI account may differ from ACP.")}
      </small>
    </div>
  );
}

export function Quota({
  t,
  id,
  hs,
  lead,
  running,
}: {
  t: Lang;
  id: string;
  hs: Handshake;
  lead?: StudioBinding;
  running: boolean;
}) {
  const runtime = lead?.runtime;
  const [native, setNative] = useState<StudioConnection>();
  const request = useMemo(() => api(hs), [hs]);
  const now = useNow();
  const external = useLimits((s) => (runtime && runtime !== "native_ai_sdk" ? s[runtime]?.quota : undefined));
  useEffect(() => {
    if (!id || runtime !== "native_ai_sdk" || running) return;
    let active = true;
    void request<{ native: StudioConnection }>(id)
      .then((result) => {
        if (active) setNative(result.native);
      })
      .catch(() => {
        if (active) setNative(undefined);
      });
    return () => {
      active = false;
    };
  }, [id, runtime, running, request]);
  if (!id || !runtime || !lead) return null;
  const local = native?.models.find((m) => m.agentId === lead.agentId && m.id === lead.model)?.quota;
  const quota = runtime === "native_ai_sdk" ? local : external;
  const compact = quota ? compactQuota(quota, lead.model, t, now) : "";
  const title = t("剩余额度", "Remaining allowance");
  return (
    <Popover.Root>
      <Popover.Trigger className="st-quota-btn" title={title} aria-label={title}>
        <Gauge size={15} />
        {compact && <span>{compact}</span>}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" sideOffset={10} className="st-quota-position">
          <Popover.Popup className="st-quota-popup">
            <div className="st-quota-heading">
              <Popover.Title>{title}</Popover.Title>
              <Popover.Close aria-label={t("关闭", "Close")}>
                <X size={16} />
              </Popover.Close>
            </div>
            {runtime === "native_ai_sdk" ? (
              <div className="st-quota-card">
                {local ? (
                  <QuotaRows quota={local} t={t} />
                ) : (
                  <small>
                    {t(
                      "当前 API 未报告订阅额度。若供应商返回额度，完成回复后会自动更新。",
                      "No subscription limits reported. Updates after a reply when provided by the API.",
                    )}
                  </small>
                )}
              </div>
            ) : (
              <QuotaPanel {...{ t, id, runtime, request }} />
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
