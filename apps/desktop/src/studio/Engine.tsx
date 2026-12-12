import { useEffect, useState, useCallback } from "react";
import type { EngineCheck, LanternAsset } from "@socrates/core";
import { Picture } from "./Art";
import type { Handshake } from "../transport";
import type { Request, Lang } from "./model";
interface Probe {
  status: string;
  checks: EngineCheck[];
}
export function Engine({
  asset,
  t,
  request,
  hs,
  id,
}: {
  asset: LanternAsset;
  t: Lang;
  request: Request;
  hs: Handshake;
  id: string;
}) {
  const [result, set] = useState<Probe>(),
    [busy, work] = useState(false),
    [error, fail] = useState("");
  const path = id + "/engine";
  const refresh = useCallback(async () => {
    set(await request<Probe>(path));
  }, [request, path]);
  const job = result?.checks.find((c) => c.digest === asset.hashes["lantern.fbx"] && c.state !== "cleaned");
  const active = job && ["starting", "importing", "capturing"].includes(job.state);
  useEffect(() => {
    void refresh().catch((e) => fail(String(e)));
  }, [refresh]);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => void refresh().catch((e) => fail(String(e))), 1400);
    return () => clearInterval(timer);
  }, [active, refresh]);
  async function command(action?: "retry" | "clean") {
    const label =
      action === "clean"
        ? t("清理本次独立测试工程？资产源文件保留。", "Remove this isolated project and keep the original asset?")
        : t(
            "在一次性工程中启动 UE 5.5？重试会先清理上一次暂存工程。",
            "Start UE 5.5 in a disposable project? Retrying removes the previous staged project.",
          );
    if (!window.confirm(label)) return;
    work(true);
    fail("");
    try {
      await request(action ? path + "/" + job!.id : path, {
        request: crypto.randomUUID(),
        confirm: true,
        ...(action ? { action } : { asset: asset.id }),
      });
      await refresh();
    } catch (e) {
      fail(String(e));
    } finally {
      work(false);
    }
  }
  const r = job?.report;
  return (
    <section className="st-engine">
      <div className="st-row">
        <strong>Unreal Engine 5.5</strong>
        <small>
          {result?.status ?? "…"} {job?.state}{" "}
        </small>
        <button onClick={() => void refresh().catch((e) => fail(String(e)))}>{t("重新检测", "Refresh")}</button>
      </div>
      {result?.status !== "available" && (
        <p>
          {t(
            "需安装 UE 5.5 编辑器和内置 Python 插件。可设置 SOCRATES_UNREALEDITOR_BIN 后重新启动。",
            "UE 5.5 and PythonScriptPlugin required. Set SOCRATES_UNREALEDITOR_BIN and restart.",
          )}
        </p>
      )}
      <small>
        FBX · {asset.hashes["lantern.fbx"]?.slice(0, 14)} · {t("材质需在引擎重建", "Rebuild in engine")} ·{" "}
        {asset.report.rebuild.join(", ")}
      </small>
      {job && (
        <>
          <p>
            #{job.attempt} · {job.assetId.slice(0, 7)} · {job.log.join(" → ")}
          </p>
          {job.issues.map((s) => (
            <p key={s} role="alert">
              {s}
            </p>
          ))}
          {r && (
            <>
              <p>
                {r.engine} · {r.asset}
              </p>
              <small>
                {r.dimensions.map((n) => n.toFixed(1)).join(" × ")} cm · {r.up} · {r.materials.join(" / ")} · UCX{" "}
                {r.collision}
              </small>
            </>
          )}
          {job.screenshot && (
            <Picture hs={hs} path={id + "/images/" + job.screenshot} alt={t("测试相机", "Validation camera")} />
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="st-row">
        {!job && (
          <button className="primary" disabled={busy || result?.status !== "available"} onClick={() => void command()}>
            {t("导入测试关卡", "Import to test level")}
          </button>
        )}
        {job && !active && (
          <>
            {job.state !== "complete" && (
              <button disabled={busy} onClick={() => void command("retry")}>
                {t("重试", "Retry")}
              </button>
            )}
            <button disabled={busy} onClick={() => void command("clean")}>
              {t("清理暂存", "Clean stage")}
            </button>
          </>
        )}
      </div>
    </section>
  );
}
