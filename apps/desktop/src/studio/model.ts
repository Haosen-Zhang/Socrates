import type { SceneVersion, StudioConnection, StudioBindings, StudioSession, StudioMode } from "@socrates/core";
import { sidecarFetch, requireOk, type Handshake } from "../transport";
export type Lang = (zh: string, en: string) => string;
export type Level = "global" | "project" | "session";
export interface View {
  session: StudioSession;
  settings: Record<Level, StudioBindings>;
  versions: SceneVersion[];
  native: StudioConnection;
  blender: boolean;
}
export type Request = <T>(endpoint: string, body?: unknown, method?: string) => Promise<T>;
export const api =
  (hs: Handshake): Request =>
  async <T>(path: string, body?: unknown, method = body ? "POST" : "GET") =>
    requireOk<T>(
      await sidecarFetch(hs, "/studio/" + path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
export interface Draft {
  text: string;
  mode: StudioMode;
  refs: { id: string; name: string }[];
  objects: string[];
  region?: { base: string; camera: string; box: number[] };
}
export function sameCamera(a: SceneVersion, b: SceneVersion) {
  const key = ({ report: r }: SceneVersion) => JSON.stringify([r.camera, r.matrix, r.lens, r.frame, r.resolution]);
  return key(a) === key(b);
}
export function box(x: number, y: number, u: number, v: number) {
  return [Math.min(x, u), Math.min(y, v), Math.abs(x - u), Math.abs(y - v)].map((n) => Math.max(0, Math.min(1, n)));
}
export function draftFor(id: string): Draft {
  return (
    JSON.parse(sessionStorage.getItem("studio." + id) ?? "null") ?? {
      text: "",
      mode: "orchestrator",
      refs: [],
      objects: [],
    }
  );
}
