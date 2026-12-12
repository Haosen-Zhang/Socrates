import { Check, Columns2, Scan } from "lucide-react";
import { useState, useEffect, useRef, type PointerEvent } from "react";
import type { SceneVersion } from "@socrates/core";
import { sidecarFetch, type Handshake } from "../transport";
import { box, sameCamera, type Draft, type Lang } from "./model";
export function Picture({ hs, path, alt }: { hs: Handshake; path: string; alt: string }) {
  const [src, set] = useState(""),
    [error, fail] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let url = "";
    set("");
    fail(false);
    void sidecarFetch(hs, "/studio/" + path, { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const blob = await r.blob();
        if (!controller.signal.aborted) set((url = URL.createObjectURL(blob)));
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [hs, path]);
  return error ? (
    <span role="alert">⚠ {alt}</span>
  ) : src ? (
    <img draggable={false} src={src} alt={alt} onError={() => fail(true)} />
  ) : (
    <span aria-busy="true">…</span>
  );
}
export function Art({
  v,
  prev,
  session,
  hs,
  t,
  region,
  mark,
  adopt,
  isBase,
  busy,
}: {
  v: SceneVersion;
  prev?: SceneVersion;
  session: string;
  hs: Handshake;
  t: Lang;
  region?: Draft["region"];
  mark: (value: Draft["region"]) => void;
  adopt: () => void;
  isBase: boolean;
  busy: boolean;
}) {
  const [compare, toggle] = useState(false),
    [paint, draw] = useState(false),
    [split, slide] = useState(48);
  const start = useRef<number[] | null>(null);
  const point = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return [
      Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    ];
  };
  const side = compare && prev && !sameCamera(prev, v);
  const pic = (a: SceneVersion) => (
    <Picture hs={hs} path={session + "/images/" + a.image} alt={t("场景预览", "Preview") + " · " + a.report.camera} />
  );
  const rect = region?.base === v.id ? region.box : null;
  return (
    <div className="st-art">
      <div className="st-row st-label">
        <span>
          {v.report.camera} · {v.report.lens} mm · {v.report.resolution.join(" × ")}
        </span>
        <span>
          {isBase ? t("工作基线", "Baseline") : t("候选", "Candidate")} · {v.id.slice(0, 6)}
        </span>
      </div>
      {side && <p>{t("镜头或画幅不同，左侧为对照版本", "Different framing. Reference on the left.")}</p>}
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        {side && <div style={{ flex: 1, minWidth: 0 }}>{pic(prev!)}</div>}
        <div
          className={"st-frame" + (paint ? " marking" : "")}
          onPointerDown={(e) => {
            if (paint) {
              e.currentTarget.setPointerCapture(e.pointerId);
              start.current = point(e);
            }
          }}
          onPointerMove={(e) => {
            if (!start.current) return;
            const [u, vv] = point(e);
            mark({ base: v.id, camera: v.report.camera, box: box(start.current[0], start.current[1], u, vv) });
          }}
          onLostPointerCapture={() => {
            start.current = null;
          }}
        >
          {pic(v)}
          {compare && prev && !side && (
            <>
              <div className="st-overlay" style={{ clipPath: "inset(0 " + (100 - split) + "% 0 0)" }}>
                {pic(prev)}
              </div>
              <i style={{ left: split + "%" }} />
              <input
                aria-label="A/B"
                type="range"
                min={0}
                max={100}
                value={split}
                onChange={(e) => slide(+e.target.value)}
              />
            </>
          )}
          {rect && !compare && (
            <b
              className="st-box"
              style={{
                left: rect[0] * 100 + "%",
                top: rect[1] * 100 + "%",
                width: rect[2] * 100 + "%",
                height: rect[3] * 100 + "%",
              }}
            />
          )}
        </div>
      </div>
      <div className="st-row st-actions">
        <button
          disabled={!prev}
          aria-pressed={compare}
          onClick={() => {
            toggle(!compare);
            draw(false);
          }}
        >
          <Columns2 size={14} /> {t("对比", "Compare")}
        </button>
        <button
          aria-pressed={paint}
          onClick={() => {
            draw(!paint);
            toggle(false);
          }}
        >
          <Scan size={14} /> {t("改这里", "Mark area")}
        </button>
        {rect && <button onClick={() => mark(undefined)}>{t("清除标记", "Clear")}</button>}
        <button className={isBase ? "st-adopted" : "primary"} disabled={isBase || busy} onClick={adopt}>
          {isBase && <Check size={14} />}
          {isBase ? t("已采用", "Selected") : t("采用此版", "Adopt")}
        </button>
      </div>
      {paint && (
        <small>
          {t("拖动画框作为审稿标注。写入对象需在右栏另选。", "Drag a review area. Select write targets separately.")}
        </small>
      )}
    </div>
  );
}
