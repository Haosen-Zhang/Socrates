import { parseModel } from "./parse";

self.onmessage = ({ data }: MessageEvent<{ path: string; bytes: ArrayBuffer }>) => {
  try {
    const result = parseModel(data.path, data.bytes);
    self.postMessage({ result }, { transfer: [result.indices.buffer, result.positions.buffer] });
  } catch (e) {
    self.postMessage({
      error: e instanceof Error && /^workspace_(model|blend)_/.test(e.message) ? e.message : "workspace_model_invalid",
    });
  }
};
