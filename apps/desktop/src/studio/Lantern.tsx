import { Engine } from "./Engine";
import { useEffect, useState } from "react";
import type { EditorStatus, LanternAsset, LanternRecipe, SceneVersion, StudioMode } from "@socrates/core";
import { ConfirmationDialog } from "../foundation";
import { sidecarFetch, type Handshake } from "../transport";
import { Picture } from "./Art";
import type { Request, Lang } from "./model";

export function Editor({
  t,
  v,
  request,
  id,
  attach,
}: {
  t: Lang;
  v: SceneVersion;
  request: Request;
  id: string;
  attach: (names: string[]) => void;
}) {
  const [status, set] = useState<EditorStatus>();
  useEffect(() => {
    let active = true;
    const tick = () =>
      void request<EditorStatus>(id + "/editor/" + v.id)
        .then((s) => {
          if (active) set(s);
        })
        .catch(() => {
          if (active) set(undefined);
        });
    tick();
    const timer = setInterval(tick, 4000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [id, v.id, request]);
  const selected = status?.selected ?? v.report.objects.filter((o) => o.selected).map((o) => o.name);
  return (
    <section>
      <p>
        {v.report.units} · {v.report.metersPerUnit} m · {v.report.dependencies?.length ?? 0} {t("依赖", "dependencies")}
      </p>
      <small>
        {status?.mode === "editor"
          ? "Blender " +
            status.version +
            " · PID " +
            status.instance +
            " · " +
            status.scene +
            " · " +
            (status.dirty ? t("有未保存修改", "Unsaved changes") : t("已保存", "Saved"))
          : t("后台副本 · 编辑器状态未知", "Background copy · editor status unknown")}
      </small>
      <button disabled={!selected.length || status?.dirty} onClick={() => attach(selected.slice(0, 64))}>
        {t("附加选择集", "Attach selection")} · {selected.length}
      </button>
    </section>
  );
}
type Props = { t: Lang; id: string; base: string; request: Request; hs: Handshake; goal: string; mode: StudioMode };
const initial: LanternRecipe = { height: 1.75, width: 0.55, emission: 4, stone: [0.12, 0.16, 0.2] };
export function Lantern({ t, id, base, request, hs, goal, mode }: Props) {
  const [items, set] = useState<LanternAsset[]>([]),
    [selected, pick] = useState(""),
    [params, edit] = useState(initial);
  const [pending, work] = useState(""),
    [error, fail] = useState(""),
    [confirmSuggest, setConfirmSuggest] = useState(false);
  const asset = items.find((a) => a.id === selected);
  useEffect(() => {
    let active = true;
    void request<LanternAsset[]>(id + "/assets")
      .then((list) => {
        if (active) {
          set(list);
          const a = list[0];
          if (a) {
            pick(a.id);
            edit(a.recipe);
          }
        }
      })
      .catch((e) => fail(String(e)));
    return () => {
      active = false;
    };
  }, [id, request]);
  async function run(label: string, fn: () => Promise<void>) {
    work(label);
    fail("");
    try {
      await fn();
    } catch (e) {
      fail(String(e));
    } finally {
      work("");
    }
  }
  async function download(file: string) {
    const res = await sidecarFetch(hs, "/studio/" + id + "/assets/" + asset!.id + "/" + file);
    if (!res.ok) throw Error("studio_asset_changed");
    const url = URL.createObjectURL(await res.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = asset!.id.slice(0, 7) + "-" + file;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 20000);
  }
  const fields = ["height", "width", "emission"] as const;
  const titles = { height: t("高度 m", "Height m"), width: t("灯罩 m", "Shade m"), emission: t("发光", "Emission") };
  const m = asset?.report.exchange;
  return (
    <section className="st-asset">
      <div className="st-row">
        <h3>{t("石灯模块", "Stone lantern")}</h3>
        <select
          aria-label="Asset version"
          value={selected}
          onChange={(e) => {
            pick(e.target.value);
            edit(items.find((a) => a.id === e.target.value)?.recipe ?? initial);
          }}
        >
          <option value="">{t("新建", "New")}</option>
          {items.map((a, i) => (
            <option key={a.id} value={a.id}>
              V{items.length - i} · {a.recipe.height} m · {a.id.slice(0, 7)}
            </option>
          ))}
        </select>
      </div>
      {asset && (
        <div className="st-views">
          {["preview", "front", "side"].map((k) => (
            <Picture key={k} hs={hs} path={id + "/images/" + asset.views[k]} alt={k} />
          ))}
        </div>
      )}
      <fieldset disabled={!!pending}>
        {fields.map((f) => (
          <label key={f}>
            {titles[f]}
            <input
              type="number"
              step=".01"
              value={params[f]}
              onChange={(e) => edit({ ...params, [f]: Number(e.target.value) })}
            />
          </label>
        ))}
        <label>
          {t("石材", "Stone")}
          <input
            type="color"
            value={
              "#" +
              params.stone
                .map((n) =>
                  Math.round(255 * n)
                    .toString(16)
                    .padStart(2, "0"),
                )
                .join("")
            }
            onChange={(e) =>
              edit({
                ...params,
                stone: [1, 3, 5].map(
                  (i) => parseInt(e.target.value.slice(i, i + 2), 16) / 255,
                ) as LanternRecipe["stone"],
              })
            }
          />
        </label>
      </fieldset>
      <small>
        {t(
          "底面中心原点 · 灯罩宽为高度的 14% 至 65% · 仅生成独立资产",
          "Bottom centre · shade 14–65% of height · separate asset",
        )}
      </small>
      <div className="st-row">
        <button
          type="button"
          disabled={!goal.trim() || !!pending}
          onClick={() => setConfirmSuggest(true)}
        >
          {t("用输入框内容建议参数", "Suggest from composer")} · {mode === "swarm" ? "Modeler" : "Executor"}
        </button>
        <ConfirmationDialog
          open={confirmSuggest}
          onOpenChange={setConfirmSuggest}
          title={t("生成建模参数建议？", "Suggest modeling parameters?")}
          description={t(
            "将调用已配置的建模角色提出参数，可能消耗订阅或 API 额度。",
            "Requests parameters from the configured role. Subscription or API charges may apply.",
          )}
          confirmLabel={t("开始建议", "Request")}
          cancelLabel={t("取消", "Cancel")}
          pending={!!pending}
          onConfirm={() => {
            setConfirmSuggest(false);
            void run(t("生成参数…", "Proposing…"), async () => {
              const response = await request<{ recipe: LanternRecipe }>(id + "/suggest", {
                confirm: true,
                role: mode === "swarm" ? "modeler" : "executor",
                goal,
                base,
                recipe: params,
                request: crypto.randomUUID(),
              });
              edit(response.recipe);
            });
          }}
        />
        <button
          className="primary"
          disabled={!!pending}
          onClick={() =>
            void run(t("渲染三视图并验证 FBX…", "Rendering and checking FBX…"), async () => {
              const key = "asset." + id;
              const body = { base, recipe: params, parent: asset?.id, confirm: true };
              const old = JSON.parse(sessionStorage.getItem(key) ?? "null");
              const requestId = old?.body === JSON.stringify(body) ? old.request : crypto.randomUUID();
              sessionStorage.setItem(key, JSON.stringify({ body: JSON.stringify(body), request: requestId }));
              const made = await request<LanternAsset>(id + "/assets", { ...body, request: requestId });
              set([made, ...items.filter((a) => a.id !== made.id)]);
              pick(made.id);
              edit(made.recipe);
              sessionStorage.removeItem(key);
            })
          }
        >
          {t("生成并验证副本", "Build & verify copy")}
        </button>
      </div>
      <small role="status">{pending}</small>
      {error && <p role="alert">{error}</p>}
      {asset && m && (
        <>
          <p>
            Blender {asset.report.blender} · {m.dimensions.map((n) => n.toFixed(3)).join(" × ")} m · {m.vertices}{" "}
            {t("顶点", "vertices")} · {m.faces} {t("面", "faces")}
          </p>
          <small>
            {t("重开和 FBX 回读通过", "Reopened & FBX checked")} · {m.materials.join(" / ")} · UV · UCX · {m.up}
          </small>
          <div className="st-row">
            {["lantern.blend", "lantern.fbx", "report.json", "blockout.blend", "roundtrip.blend"].map((file) => (
              <button key={file} disabled={!!pending} onClick={() => void run(file, () => download(file))}>
                ↓ {file}
              </button>
            ))}
          </div>
          <Engine key={asset.id} {...{ asset, t, request, hs, id }} />
        </>
      )}
    </section>
  );
}
