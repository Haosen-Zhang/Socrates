import Papa from "papaparse";
import { fileExtension } from "@socrates/core";

/** Use a bounded table for small delimited documents. Raw source is always available. */
export function tablePreview(path: string, text: string) {
  const ext = fileExtension(path);
  if ((ext !== "csv" && ext !== "tsv") || text.length > 128000) return null;
  const { data, errors } = Papa.parse<string[]>(text, {
    delimiter: ext === "csv" ? "," : "\t",
    skipEmptyLines: true,
    preview: 201,
    dynamicTyping: false,
  });
  if (errors.length || !data.length) return null;
  const rows = data.slice(0, 200).map((row) => row.slice(0, 24));
  return { rows, truncated: data.length > rows.length || data.some((row) => row.length > 24) };
}

const svgNamespace = "http://www.w3.org/2000/svg";
const shapes = new Set([
  "svg",
  "g",
  "title",
  "desc",
  "path",
  "line",
  "polygon",
  "polyline",
  "circle",
  "ellipse",
  "rect",
  "defs",
  "linearGradient",
  "radialGradient",
  "stop",
  "text",
  "tspan",
]);
const drawingAttributes = new Set([
  "id",
  "width",
  "height",
  "viewBox",
  "preserveAspectRatio",
  "x",
  "x1",
  "x2",
  "y",
  "y1",
  "y2",
  "dx",
  "dy",
  "r",
  "rx",
  "ry",
  "cx",
  "cy",
  "d",
  "points",
  "transform",
  "fill",
  "fill-rule",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-miterlimit",
  "opacity",
  "color",
  "offset",
  "stop-color",
  "stop-opacity",
  "gradientUnits",
  "gradientTransform",
  "fx",
  "fy",
  "font-size",
  "font-weight",
  "text-anchor",
  "vector-effect",
]);

// Only static drawing primitives in an isolated <img>. Never insert workspace
// markup into the document. Unsupported content remains syntax-highlighted source.
export function staticSvg(path: string, text: string) {
  if (fileExtension(path) !== "svg" || text.length > 128000 || /<!(?:DOCTYPE|ENTITY)|<\?(?!xml\s)/i.test(text))
    return null;
  const svg = new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
  if (svg.localName !== "svg" || svg.namespaceURI !== svgNamespace) return null;
  const children = svg.getElementsByTagName("*");
  if (children.length > 2000) return null;
  for (const element of [svg, ...Array.from(children)]) {
    if (!shapes.has(element.localName) || element.namespaceURI !== svgNamespace || element.prefix) return null;
    for (const attribute of Array.from(element.attributes)) {
      if (attribute.name === "xmlns" && attribute.value === svgNamespace) continue;
      if (!drawingAttributes.has(attribute.name) || attribute.namespaceURI || /[\\;{}<>]|\/\*/.test(attribute.value))
        return null;
      if (/url/i.test(attribute.value) && !/^url\(#[\w.-]+\)$/.test(attribute.value)) return null;
    }
  }
  // Never preserve unbounded intrinsic image dimensions.
  const bounds = svg
    .getAttribute("viewBox")
    ?.trim()
    .split(/[,\s]+/)
    .map(Number);
  const width = bounds?.[2] ?? Number.parseFloat(svg.getAttribute("width") ?? "");
  const height = bounds?.[3] ?? Number.parseFloat(svg.getAttribute("height") ?? "");
  if (!(width > 0 && height > 0 && width <= 1e6 && height <= 1e6)) return null;
  if (!bounds) svg.setAttribute("viewBox", "0 0 " + width + " " + height);
  const scale = 1024 / Math.max(width, height);
  svg.setAttribute("width", String(Math.max(1, Math.round(width * scale))));
  svg.setAttribute("height", String(Math.max(1, Math.round(height * scale))));
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(svg));
}
