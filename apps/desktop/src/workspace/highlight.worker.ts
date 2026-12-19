import { all, createLowlight } from "lowlight";
import type { HighlightToken } from "./textFormats";

self.onmessage = ({ data }: MessageEvent<{ language: string; text: string }>) => {
  const engine = createLowlight(all);
  const result: HighlightToken[] = [];
  try {
    if (engine.registered(data.language)) {
      const root = engine.highlight(data.language, data.text);
      function append(nodes: typeof root.children, inherited = "") {
        for (const node of nodes) {
          if (result.length > 14000) throw Error();
          if (node.type === "text") result.push({ value: node.value, style: inherited });
          if (node.type === "element") {
            const names = node.properties.className;
            append(node.children, Array.isArray(names) ? names.join(" ") : inherited);
          }
        }
      }
      append(root.children);
    }
    self.postMessage({ result });
  } catch {
    self.postMessage({ result: [] });
  }
};
