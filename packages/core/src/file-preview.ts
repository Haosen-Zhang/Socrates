/** The inspector never runs an application associated with the extension. */
const MiB = 1024 * 1024;
export const previewByteLimits = {
  text: 512 * 1024,
  image: 12 * MiB,
  model: 12 * MiB,
  audio: 24 * MiB,
  video: 24 * MiB,
  pdf: 12 * MiB,
  office: 8 * MiB,
} as const;
export type PreviewKind = keyof typeof previewByteLimits;

const media = {
  png: "image/png",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  jfif: "image/jpeg",
  webp: "image/webp",
  bmp: "image/bmp",
  gif: "image/gif",
  avif: "image/avif",
  ico: "image/x-icon",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  flac: "audio/flac",
  aac: "audio/aac",
  m4a: "audio/mp4",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  ogv: "video/ogg",
} as const;

export function fileExtension(path: string) {
  const name = path.split(/[\\/]/).pop() ?? "";
  return name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
}
export const modelExtensions = ["obj", "glb", "gltf", "stl", "ply", "fbx", "blend"] as const;

// Recognize opaque DCC/engine formats before any text fallback.
const unsupportedAssets = new Set([
  "usd",
  "usdc",
  "usdz",
  "3mf",
  "3ds",
  "abc",
  "uasset",
  "umap",
  "max",
  "mb",
  "c4d",
  "hip",
  "hiplc",
  "hda",
  "ztl",
  "spp",
  "sbsar",
  "blend1",
  "dwg",
  "vdb",
]);
export function isUnsupportedAsset(path: string) {
  return unsupportedAssets.has(fileExtension(path));
}

export function previewFormat(path: string): { kind: PreviewKind; mime: string } {
  const ext = fileExtension(path);
  const mime = Object.prototype.hasOwnProperty.call(media, ext) ? media[ext as keyof typeof media] : "";
  if (mime) return { kind: mime.split("/")[0] as "image" | "video" | "audio", mime };
  if (modelExtensions.some((x) => x === ext) || unsupportedAssets.has(ext))
    return { kind: "model", mime: "application/octet-stream" };
  if (ext === "pdf") return { kind: "pdf", mime: "application/pdf" };
  if (["docx", "xlsx", "pptx", "odt", "ods", "odp"].includes(ext)) return { kind: "office", mime: "application/zip" };
  // SVG, HTML, XML and other documents are text, never loaded as active content.
  return { kind: "text", mime: "text/plain" };
}
