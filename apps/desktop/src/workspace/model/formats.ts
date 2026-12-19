import { MAX_FACES, MAX_POLYGON, MAX_VERTICES, MeshBuilder, lines, valid, within } from "./mesh";

export function obj(buffer: ArrayBuffer, mesh: MeshBuilder) {
  for (const line of lines(new TextDecoder().decode(buffer))) {
    if (!/^[vf]\s/.test(line)) continue;
    const parts = line.split("#", 1)[0].trim().split(/\s+/);
    if (parts[0] === "v") {
      mesh.vertex(+parts[1], +parts[2], +parts[3]);
    } else {
      mesh.polygon(
        parts.slice(1).map((s) => {
          const index = Number(s.split("/", 1)[0]);
          return index < 0 ? mesh.count + index : index - 1;
        }),
      );
    }
  }
}

export function stl(buffer: ArrayBuffer, mesh: MeshBuilder) {
  const view = new DataView(buffer);
  const faces = view.byteLength >= 84 ? view.getUint32(80, true) : -1;
  if (faces >= 0 && faces * 50 + 84 === buffer.byteLength) {
    within(faces <= MAX_FACES && faces * 3 <= MAX_VERTICES);
    for (let i = 0; i < faces; i++) {
      const first = mesh.count;
      for (let n = 0; n < 3; n++) {
        const pos = 84 + 50 * i + 12 + n * 12;
        mesh.vertex(view.getFloat32(pos, true), view.getFloat32(pos + 4, true), view.getFloat32(pos + 8, true));
      }
      mesh.face(first, first + 1, first + 2);
    }
    return;
  }
  const text = new TextDecoder("utf8", { fatal: true }).decode(buffer);
  valid(/^\s*solid\b/i.test(text));
  for (const line of lines(text)) {
    if (!/^vertex\s/i.test(line)) continue;
    const [, x, y, z] = line.split(/\s+/);
    mesh.vertex(+x, +y, +z);
    if (mesh.count % 3 === 0) mesh.face(mesh.count - 3, mesh.count - 2, mesh.count - 1);
  }
  valid(mesh.count % 3 === 0);
}

const plyFields: Record<string, [number, (data: DataView, offset: number, little: boolean) => number]> = {
  char: [1, (v, i) => v.getInt8(i)],
  uchar: [1, (v, i) => v.getUint8(i)],
  short: [2, (v, i, l) => v.getInt16(i, l)],
  ushort: [2, (v, i, l) => v.getUint16(i, l)],
  int: [4, (v, i, l) => v.getInt32(i, l)],
  uint: [4, (v, i, l) => v.getUint32(i, l)],
  float: [4, (v, i, l) => v.getFloat32(i, l)],
  double: [8, (v, i, l) => v.getFloat64(i, l)],
};
const aliases: Record<string, string> = {
  int8: "char",
  uint8: "uchar",
  int16: "short",
  uint16: "ushort",
  int32: "int",
  uint32: "uint",
  float32: "float",
  float64: "double",
};

export function ply(buffer: ArrayBuffer, mesh: MeshBuilder) {
  const decoder = new TextDecoder();
  const header = decoder.decode(buffer.slice(0, 32768)).match(/^ply\r?\n[\s\S]*?\nend_header\r?\n/);
  valid(header);
  const start = new TextEncoder().encode(header[0]).length;
  let format = "";
  const elements: { name: string; count: number; props: string[][] }[] = [];
  for (const line of lines(header[0])) {
    const [key, ...args] = line.split(/\s+/);
    if (key === "format") format = args[0];
    if (key === "element") {
      const count = Number(args[1]);
      valid(Number.isInteger(count) && count >= 0 && ["vertex", "face"].includes(args[0]));
      within(count <= (args[0] === "vertex" ? MAX_VERTICES : MAX_FACES) && elements.length < 2);
      elements.push({ name: args[0], count, props: [] });
    }
    if (key === "property") {
      const el = elements[elements.length - 1];
      valid(el && el.props.length < 48 && (args.length === 2 || (args[0] === "list" && args.length === 4)));
      el.props.push(args);
    }
  }
  valid(["ascii", "binary_little_endian", "binary_big_endian"].includes(format));
  const text = format === "ascii" ? lines(decoder.decode(new Uint8Array(buffer, start))) : null;
  const view = new DataView(buffer);
  let offset = start;
  for (const el of elements) {
    for (let i = 0; i < el.count; i++) {
      const row = text?.next().value?.split(/\s+/);
      if (text) valid(row);
      let column = 0;
      const read = (type: string) => {
        if (row) return Number(row[column++]);
        const field = plyFields[aliases[type] ?? type];
        valid(Array.isArray(field));
        const result = field[1](view, offset, format === "binary_little_endian");
        offset += field[0];
        return result;
      };
      let x = NaN,
        y = NaN,
        z = NaN;
      for (const [type, prop, element, name] of el.props) {
        if (type === "list") {
          const n = read(prop);
          valid(Number.isInteger(n) && n >= 0);
          within(n <= MAX_POLYGON);
          const vertices = Array.from({ length: n }, () => read(element));
          if (el.name === "face" && /^vertex_(indices|index)$/.test(name)) mesh.polygon(vertices);
        } else {
          const val = read(type);
          if (prop === "x") x = val;
          if (prop === "y") y = val;
          if (prop === "z") z = val;
        }
      }
      if (el.name === "vertex") mesh.vertex(x, y, z);
    }
  }
}
