import { officeText } from "./office";
self.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
  try {
    self.postMessage({ result: officeText(data) });
  } catch {
    self.postMessage({ error: "workspace_preview_invalid" });
  }
};
