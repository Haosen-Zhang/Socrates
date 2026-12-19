import { unzlibSync } from "fflate";
import { MAX_FACES, MAX_VERTICES, type MeshBuilder, valid, within } from "./mesh";
import { FbxScene } from "./fbxScene";

function ascii(text: string, scene: FbxScene) {
  // Match line headers, then advance over numeric arrays without splitting the
  // entire file or treating arbitrary FBX properties as executable expressions.
  const tags = /^[\t ]*(Geometry|Model|Vertices|PolygonVertexIndex|C|P):[\t ]*/gm;
  let id = "",
    model = "",
    points: number[] | undefined;
  let budget = 2_000_000;
  let nodes = 0;
  for (let tag = tags.exec(text); tag; tag = tags.exec(text)) {
    within(++nodes < 64000);
    const name = tag[1];
    const start = tags.lastIndex;
    if (name === "Vertices" || name === "PolygonVertexIndex") {
      const header = /^\*\d+\s*\{\s*a:\s*/.exec(text.slice(start, start + 1024));
      if (!header) continue;
      const end = text.indexOf("}", start);
      valid(end >= 0);
      const values: number[] = [];
      const limit = name === "Vertices" ? MAX_VERTICES * 3 : MAX_FACES * 4;
      for (const value of text.slice(start + header[0].length, end).matchAll(/[^,\s]+/g)) {
        within(--budget >= 0 && values.length < limit);
        values.push(+value[0]);
      }
      tags.lastIndex = end + 1;
      if (name === "Vertices") points = values;
      else if (points) {
        scene.shape(id, points, values);
        points = undefined;
      }
      continue;
    }
    const end = text.indexOf("\n", start);
    const line = text.slice(start, Math.min(start + 768, end < 0 ? text.length : end)).trim();
    if (name === "C") {
      const link = /^"OO"\s*,\s*(-?\d{1,20})\s*,\s*(-?\d{1,20})\s*$/.exec(line);
      if (link) scene.connect(link[1], link[2]);
    } else if (name === "P") {
      const fields = line.split(",", 8);
      scene.property(model, fields[0].trim().replace(/^"|"$/g, ""), fields.slice(4).map(Number));
    } else {
      id = /^(-?\d{1,20})\s*,/.exec(line)?.[1] ?? "";
      model = name === "Model" ? id : "";
      if (model) scene.model(model);
      points = undefined;
    }
  }
}

export function fbx(buffer: ArrayBuffer, mesh: MeshBuilder) {
  const decoder = new TextDecoder();
  const scene = new FbxScene();
  if (decoder.decode(buffer.slice(0, 18)) !== "Kaydara FBX Binary") {
    ascii(decoder.decode(buffer), scene);
    scene.build(mesh);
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

  interface RecordRange {
    name: string;
    start: number;
    children: number;
    end: number;
  }
  let nodes = 0;
  function* records(pos: number, limit: number): Generator<RecordRange> {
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
      yield { name, start, children: start + size, end };
      pos = end;
    }
  }

  // Object IDs are signed 64-bit integers. Preserve them as strings, including
  // in connections, so different objects above 2^53 cannot alias each other.
  function fields(node: RecordRange) {
    let pos = node.start;
    const result: (number | string)[] = [];
    while (pos < node.children && result.length < 7) {
      const type = String.fromCharCode(view.getUint8(pos++));
      if (type === "S") {
        const size = view.getUint32(pos, true);
        pos += 4;
        valid(pos + size <= node.children);
        if (size > 128) return [];
        result.push(decoder.decode(new Uint8Array(buffer, pos, size)));
        pos += size;
      } else if (type === "L") {
        result.push(String(view.getBigInt64(pos, true)));
        pos += 8;
      } else if (type === "I" || type === "F") {
        result.push(type === "I" ? view.getInt32(pos, true) : view.getFloat32(pos, true));
        pos += 4;
      } else if (type === "D") {
        result.push(view.getFloat64(pos, true));
        pos += 8;
      } else return [];
      valid(pos <= node.children);
    }
    return result;
  }

  function properties(node: RecordRange, id: string) {
    for (const props of records(node.children, node.end)) {
      if (props.name !== "Properties70") continue;
      for (const p of records(props.children, props.end)) {
        if (p.name !== "P") continue;
        const values = fields(p);
        if (typeof values[0] === "string") scene.property(id, values[0], values.slice(4).map(Number));
      }
    }
  }

  for (const section of records(27, buffer.byteLength)) {
    if (section.name === "GlobalSettings") properties(section, "");
    if (section.name === "Connections") {
      for (const child of records(section.children, section.end)) {
        if (child.name !== "C") continue;
        const [type, from, to] = fields(child);
        if (type === "OO" && from !== undefined && to !== undefined) scene.connect(String(from), String(to));
      }
    }
    if (section.name !== "Objects") continue;
    for (const obj of records(section.children, section.end)) {
      if (obj.name !== "Model" && obj.name !== "Geometry") continue;
      const id =
        obj.start + 9 <= obj.children && view.getUint8(obj.start) === 76
          ? String(view.getBigInt64(obj.start + 1, true))
          : "";
      if (obj.name === "Model") {
        if (!id) continue;
        scene.model(id);
        properties(obj, id);
      } else {
        let points: ReturnType<typeof array> | undefined;
        let corners: ReturnType<typeof array> | undefined;
        for (const child of records(obj.children, obj.end)) {
          if (child.name === "Vertices") points = array(child.start, child.children, false);
          if (child.name === "PolygonVertexIndex") corners = array(child.start, child.children, true);
        }
        if (points && corners) scene.shape(id, points, corners);
      }
    }
  }
  scene.build(mesh);
}
