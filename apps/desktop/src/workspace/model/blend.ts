import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import { MAX_FACES, MAX_POLYGON, MAX_VERTICES, type MeshBuilder, valid, within } from "./mesh";

// Read the saved mesh, not the evaluated scene. Resolve old pointers only
// against blocks in this buffer. No Blender invocation, linked files or Python.
type Block = { code: string; data: DataView; count: number };
const decoder = new TextDecoder();
function name(data: DataView, start: number, limit = 128) {
  let end = start;
  while (end < data.byteLength && data.getUint8(end)) {
    within(end - start < limit);
    end++;
  }
  valid(end < data.byteLength);
  return decoder.decode(new Uint8Array(data.buffer, data.byteOffset + start, end - start));
}

// SDNA describes the actual member names, sizes and padding of this file.
// Retain offsets for just the four records needed to find the mesh layers.
function schema(data: DataView) {
  let pos = 0;
  function tag(value: string) {
    pos = (pos + 3) & ~3;
    valid(decoder.decode(new Uint8Array(data.buffer, data.byteOffset + pos, value.length)) === value);
    pos += value.length;
  }
  function count() {
    const n = data.getUint32(pos, true);
    pos += 4;
    within(n <= 32768);
    return n;
  }
  function short() {
    pos += 2;
    return data.getUint16(pos - 2, true);
  }
  function strings() {
    return Array.from({ length: count() }, () => {
      const s = name(data, pos, 512);
      valid(/^[\x20-\x7e]+$/.test(s));
      pos += s.length + 1;
      return s;
    });
  }
  tag("SDNANAME");
  const names = strings();
  tag("TYPE");
  const types = strings();
  tag("TLEN");
  const sizes = types.map(() => short());
  tag("STRC");
  const tables = new Map<string, Map<string, number>>();
  const n = count();
  for (let i = 0; i < n; i++) {
    const id = short(),
      type = types[id],
      fields = short();
    if (!["CustomData", "CustomDataLayer", "Mesh", "Object"].includes(type)) {
      pos += fields * 4;
      continue;
    }
    within(fields < 1024 && !tables.has(type));
    const table = new Map<string, number>();
    tables.set(type, table);
    let offset = 0;
    for (let j = 0; j < fields; j++) {
      const size = sizes[short()],
        field = names[short()];
      table.set(field.replace(/^\*+/, "").split("[")[0], offset);
      let len = field.startsWith("*") ? 8 : size;
      for (const dim of field.matchAll(/\[(\d+)\]/g)) len *= Number(dim[1]);
      offset += len;
    }
    valid(offset === sizes[id]);
    table.set("$size", offset);
  }
  return (type: string, ...keys: string[]) => {
    const table = tables.get(type);
    for (const key of keys) {
      const offset = table?.get(key);
      if (offset !== undefined) return offset;
    }
    throw Error("workspace_blend_unsupported");
  };
}

export function blend(buffer: ArrayBuffer, mesh: MeshBuilder) {
  if (!/^BLENDER-v4\d\d$/.test(decoder.decode(buffer.slice(0, 12)))) throw Error("workspace_blend_unsupported");
  const blocks = new Map<bigint, Block>();
  const view = new DataView(buffer);
  let dna: DataView | undefined;
  for (let pos = 12; pos + 24 <= buffer.byteLength; ) {
    const code = decoder.decode(new Uint8Array(buffer, pos, 4)).replace(/\0+$/, "");
    const size = view.getUint32(pos + 4, true);
    const address = view.getBigUint64(pos + 8, true);
    const count = view.getUint32(pos + 20, true);
    const data = new DataView(buffer, pos + 24, size);
    pos += 24 + size;
    if (code === "ENDB") break;
    if (code === "DNA1") dna = data;
    if (address !== 0n) blocks.set(address, { code, data, count });
    within(blocks.size < 64000);
  }
  valid(dna);
  const field = schema(dna);
  const objects = new Map<bigint, Matrix4[]>();
  for (const { code, data } of blocks.values()) {
    if (code !== "OB") continue;
    const offset = (key: string) => field("Object", key);
    const key = data.getBigUint64(offset("data"), true);
    if (blocks.get(key)?.code !== "ME") continue;
    const vec = (pos: number) =>
      new Vector3(data.getFloat32(pos, true), data.getFloat32(pos + 4, true), data.getFloat32(pos + 8, true));
    const q = new Quaternion();
    if (data.getInt16(offset("rotmode"), true) === 0) {
      const at = offset("quat");
      const { x, y, z } = vec(at + 4);
      q.set(x, y, z, data.getFloat32(at, true));
    } else q.setFromEuler(new Euler().setFromVector3(vec(offset("rot")), "ZYX"));
    const list = objects.get(key) ?? [];
    list.push(new Matrix4().compose(vec(offset("loc")), q, vec(field("Object", "size", "scale"))));
    objects.set(key, list);
  }
  let scans = 0;
  for (const [key, { code, data }] of blocks) {
    if (code !== "ME" || (objects.size && !objects.has(key))) continue;
    const offset = (...keys: string[]) => field("Mesh", ...keys);
    const vertices = data.getUint32(offset("totvert", "verts_num"), true);
    const faces = data.getUint32(offset("totpoly", "faces_num"), true);
    if (!vertices) continue;
    within(vertices <= MAX_VERTICES && faces <= MAX_FACES);
    function layer(attr: string, ...keys: string[]) {
      const layers = blocks.get(data.getBigUint64(offset(...keys) + field("CustomData", "layers"), true));
      valid(layers && layers.code === "DATA");
      const size = field("CustomDataLayer", "$size");
      for (let i = 0; i < layers.count; i++) {
        within(++scans <= 65536);
        const start = i * size;
        if (name(layers.data, start + field("CustomDataLayer", "name")) !== attr) continue;
        const result = blocks.get(layers.data.getBigUint64(start + field("CustomDataLayer", "data"), true));
        valid(result?.code === "DATA");
        return result.data;
      }
      throw Error("workspace_blend_unsupported");
    }
    const positions = layer("position", "vdata", "vert_data");
    const corners = faces ? layer(".corner_vert", "ldata", "corner_data") : undefined;
    const ranges = faces
      ? blocks.get(data.getBigUint64(offset("poly_offset_indices", "face_offset_indices"), true))?.data
      : undefined;
    for (const transform of objects.get(key) ?? [new Matrix4()]) {
      const base = mesh.count;
      const v = new Vector3();
      for (let i = 0; i < vertices * 12; i += 12) {
        v.set(
          positions.getFloat32(i, true),
          positions.getFloat32(i + 4, true),
          positions.getFloat32(i + 8, true),
        ).applyMatrix4(transform);
        mesh.vertex(v.x, v.z, -v.y);
      }
      if (!faces) continue;
      valid(ranges && corners);
      for (let i = 0; i < faces; i++) {
        const start = ranges.getUint32(i * 4, true);
        const end = ranges.getUint32((i + 1) * 4, true);
        within(end > start && end - start <= MAX_POLYGON);
        const polygon: number[] = [];
        for (let j = start; j < end; j++) polygon.push(base + corners.getUint32(j * 4, true));
        mesh.polygon(polygon);
      }
    }
  }
}
