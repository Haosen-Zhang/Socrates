import { unzlibSync } from "fflate";
import { MAX_FACES, MAX_POLYGON, MAX_VERTICES, type MeshBuilder, valid, within } from "./mesh";

function geometry(mesh: MeshBuilder, points: ArrayLike<number>, corners: ArrayLike<number>) {
  valid(points.length % 3 === 0);
  const base = mesh.count;
  for (let i = 0; i < points.length; i += 3) mesh.vertex(points[i], points[i + 1], points[i + 2]);
  const polygon: number[] = [];
  for (let i = 0; i < corners.length; i++) {
    const index = corners[i];
    polygon.push(base + (index < 0 ? -index - 1 : index));
    within(polygon.length <= MAX_POLYGON);
    if (index < 0) {
      mesh.polygon(polygon);
      polygon.length = 0;
    }
  }
  valid(!polygon.length);
}

// Geometry in mesh space. Ignore object graphs, textures, rigging and custom
// properties. Limit both the on-disk data and cumulative decoded array bytes.
export function fbx(buffer: ArrayBuffer, mesh: MeshBuilder) {
  const decoder = new TextDecoder();
  if (decoder.decode(buffer.slice(0, 18)) !== "Kaydara FBX Binary") {
    const text = decoder.decode(buffer);
    let points: number[] | undefined;
    for (const [, name, raw] of text.matchAll(
      /(?:^|\n)\s*(Vertices|PolygonVertexIndex):\s*\*\d+\s*\{\s*a:\s*([^}]+)\}/g,
    )) {
      within(raw.length <= 12 * 1024 * 1024);
      const values: number[] = [];
      for (const value of raw.matchAll(/[^,\s]+/g)) {
        within(values.length <= (name === "Vertices" ? MAX_VERTICES * 3 : MAX_FACES * 4));
        values.push(+value[0]);
      }
      if (name === "Vertices") points = values;
      else if (points) {
        geometry(mesh, points, values);
        points = undefined;
      }
    }
    return;
  }
  const view = new DataView(buffer);
  const word = view.getUint32(23, true) >= 7500 ? 8 : 4;
  const read = (pos: number) => (word === 8 ? Number(view.getBigUint64(pos, true)) : view.getUint32(pos, true));
  let budget = 16 * 1024 * 1024;
  function array(pos: number, end: number, indices: boolean) {
    const type = String.fromCharCode(view.getUint8(pos));
    valid(indices ? type === "i" : type === "d" || type === "f");
    const count = view.getUint32(pos + 1, true);
    const encoding = view.getUint32(pos + 5, true);
    const stored = view.getUint32(pos + 9, true);
    const length = count * (type === "d" ? 8 : 4);
    budget -= length;
    within(budget >= 0 && count <= (indices ? MAX_FACES * 4 : MAX_VERTICES * 3));
    valid(encoding <= 1 && pos + 13 + stored === end);
    const raw = new Uint8Array(buffer, pos + 13, stored);
    const data = encoding ? unzlibSync(raw, { out: new Uint8Array(length) }) : raw.slice();
    valid(data.byteLength === length);
    return type === "d"
      ? new Float64Array(data.buffer)
      : type === "f"
        ? new Float32Array(data.buffer)
        : new Int32Array(data.buffer);
  }

  let nodes = 0;
  function visit(pos: number, limit: number, depth: number) {
    let points: Float32Array | Float64Array | Int32Array | undefined;
    let corners: Float32Array | Float64Array | Int32Array | undefined;
    while (pos + word * 3 + 1 <= limit) {
      within(++nodes < 64000);
      const end = read(pos);
      if (end === 0) break;
      const size = read(pos + word * 2);
      const nameLen = view.getUint8(pos + word * 3);
      const header = pos + word * 3 + 1;
      const start = header + nameLen;
      valid(end <= limit && start + size <= end);
      const name = decoder.decode(new Uint8Array(buffer, header, nameLen));
      if ((depth === 0 && name === "Objects") || (depth === 1 && name === "Geometry"))
        visit(start + size, end, depth + 1);
      if (depth === 2 && name === "Vertices") points = array(start, start + size, false);
      if (depth === 2 && name === "PolygonVertexIndex") corners = array(start, start + size, true);
      pos = end;
    }
    if (points && corners) geometry(mesh, points, corners);
  }
  visit(27, buffer.byteLength, 0);
}
