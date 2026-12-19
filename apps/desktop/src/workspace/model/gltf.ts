import { Matrix4, Quaternion, Vector3 } from "three";
import { MAX_FACES, MAX_VERTICES, type MeshBuilder, valid, within } from "./mesh";

// Read static positions and indices only. Loading an arbitrary glTF via a
// general-purpose scene loader would also fetch textures and external buffers.
interface Document {
  asset: { version: string };
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: {
    mesh?: number;
    children?: number[];
    matrix?: number[];
    translation?: number[];
    rotation?: number[];
    scale?: number[];
  }[];
  meshes: {
    primitives: { mode?: number; attributes: { POSITION?: number }; indices?: number; extensions?: unknown }[];
  }[];
  buffers: { byteLength: number; uri?: string }[];
  bufferViews: { buffer: number; byteLength: number; byteStride?: number; byteOffset?: number }[];
  accessors: {
    bufferView: number;
    componentType: number;
    count: number;
    type: string;
    byteOffset?: number;
    sparse?: unknown;
  }[];
}

function chunks(buffer: ArrayBuffer) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const data = new DataView(buffer);
  if (data.getUint32(0, true) !== 0x46546c67) return { json: decoder.decode(buffer) };
  valid(
    data.getUint32(4, true) === 2 &&
      data.getUint32(8, true) === buffer.byteLength &&
      data.getUint32(16, true) === 0x4e4f534a,
  );
  const size = data.getUint32(12, true);
  const offset = 20 + size;
  valid(data.getUint32(offset + 4, true) === 0x004e4942);
  return {
    json: decoder.decode(new Uint8Array(buffer, 20, size)),
    bin: new DataView(buffer, offset + 8, data.getUint32(offset, true)),
  };
}
function natural(n: number) {
  valid(Number.isSafeInteger(n) && n >= 0);
  return n;
}
function vector(v: number[] | undefined, fallback: number[]) {
  if (v === undefined) return fallback;
  valid(Array.isArray(v) && v.length === fallback.length && v.every(Number.isFinite));
  return v;
}

export function gltf(buffer: ArrayBuffer, mesh: MeshBuilder) {
  const { json, bin } = chunks(buffer);
  // Cap nesting and structured values before JSON.parse on adversarial input.
  let tokens = 0;
  for (let i = 0; i < json.length; i++) if ("[{,:".includes(json[i])) within(++tokens <= 120000);
  const doc: Document = JSON.parse(json);
  valid(doc.asset.version.startsWith("2.") && Array.isArray(doc.buffers) && Array.isArray(doc.meshes));
  within(doc.buffers.length <= 32 && doc.meshes.length <= 2048);
  const buffers = doc.buffers.map(({ uri, byteLength }, i) => {
    let bytes: DataView;
    if (uri === undefined) {
      valid(bin && i === 0);
      bytes = bin;
    } else {
      if (typeof uri !== "string" || !/^data:application\/(?:octet-stream|gltf-buffer);base64,/i.test(uri))
        throw Error("workspace_model_external");
      const decoded = atob(uri.slice(uri.indexOf(",") + 1));
      bytes = new DataView(Uint8Array.from(decoded, (c) => c.charCodeAt(0)).buffer);
    }
    valid(natural(byteLength) <= bytes.byteLength);
    return bytes;
  });
  function accessor(id: number, position: boolean) {
    const a = doc.accessors[natural(id)];
    valid(a && !a.sparse && a.type === (position ? "VEC3" : "SCALAR"));
    const view = doc.bufferViews[natural(a.bufferView)];
    const bytes = buffers[natural(view.buffer)];
    const t = a.componentType;
    valid(bytes && (position ? t === 5126 : [5121, 5123, 5125].includes(t)));
    const size = position ? 12 : t === 5121 ? 1 : t === 5123 ? 2 : 4;
    const step = natural(view.byteStride ?? size);
    const n = natural(a.count);
    within(n <= (position ? MAX_VERTICES : MAX_FACES * 3));
    const offset = natural(a.byteOffset ?? 0);
    const base = natural(view.byteOffset ?? 0);
    valid(
      n > 0 &&
        step >= size &&
        step <= 252 &&
        offset + (n - 1) * step + size <= natural(view.byteLength) &&
        base + view.byteLength <= bytes.byteLength,
    );
    return {
      n,
      read: (index: number, axis = 0) => {
        const p = base + offset + index * step + axis * 4;
        return position
          ? bytes.getFloat32(p, true)
          : t === 5121
            ? bytes.getUint8(p)
            : t === 5123
              ? bytes.getUint16(p, true)
              : bytes.getUint32(p, true);
      },
    };
  }
  function append(id: number, matrix: Matrix4) {
    const item = doc.meshes[natural(id)];
    valid(item && Array.isArray(item.primitives));
    for (const prim of item.primitives) {
      if (prim.attributes.POSITION === undefined || ![0, 4, 5, 6].includes(prim.mode ?? 4)) continue;
      const positions = accessor(prim.attributes.POSITION, true);
      const indices = prim.indices === undefined ? null : accessor(prim.indices, false);
      const base = mesh.count;
      const v = new Vector3();
      for (let i = 0; i < positions.n; i++) {
        v.set(positions.read(i), positions.read(i, 1), positions.read(i, 2)).applyMatrix4(matrix);
        mesh.vertex(v.x, v.y, v.z);
      }
      if (prim.mode === 0) continue;
      const index = (i: number) => base + (indices ? indices.read(i) : i);
      const count = indices?.n ?? positions.n;
      if (prim.mode === 5 || prim.mode === 6) {
        for (let i = 2; i < count; i++) {
          if (prim.mode === 6) mesh.face(index(0), index(i - 1), index(i));
          else mesh.face(index(i - 2 + (i % 2)), index(i - 1 - (i % 2)), index(i));
        }
      } else {
        valid(count % 3 === 0);
        for (let i = 0; i < count; i += 3) mesh.face(index(i), index(i + 1), index(i + 2));
      }
    }
  }
  const visited = new Set<number>();
  function visit(id: number, parent: Matrix4, depth: number) {
    within(depth <= 64 && visited.size < 4096);
    valid(!visited.has(id));
    visited.add(id);
    const node = doc.nodes?.[natural(id)];
    valid(node);
    const local = new Matrix4();
    if (node.matrix) local.fromArray(vector(node.matrix, local.elements));
    else
      local.compose(
        new Vector3().fromArray(vector(node.translation, [0, 0, 0])),
        new Quaternion().fromArray(vector(node.rotation, [0, 0, 0, 1])),
        new Vector3().fromArray(vector(node.scale, [1, 1, 1])),
      );
    local.premultiply(parent);
    if (node.mesh !== undefined) append(node.mesh, local);
    for (const child of node.children ?? []) visit(child, local, depth + 1);
  }
  const roots = doc.scenes?.[natural(doc.scene ?? 0)]?.nodes;
  if (roots) for (const id of roots) visit(id, new Matrix4(), 0);
  else doc.meshes.forEach((_, i) => append(i, new Matrix4()));
}
