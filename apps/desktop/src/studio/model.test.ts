import { expect, test } from "bun:test";
import { box, sameCamera } from "./model";
import type { SceneVersion } from "@socrates/core";
test("region coordinates normalize reverse drags and camera comparisons reject a reframed view", () => {
  expect(box(1, 0.75, 0.5, 0)).toEqual([0.5, 0, 0.5, 0.75]);
  const a = { report: { camera: "View", matrix: [[1]], resolution: [900, 460], frame: 2, lens: 35 } } as SceneVersion;
  expect(sameCamera(a, structuredClone(a))).toBe(true);
  expect(sameCamera(a, { ...a, report: { ...a.report, lens: 55 } })).toBe(false);
});
