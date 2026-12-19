import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { strToU8, zipSync, zlibSync } from "fflate";
import { fileExtension, previewByteLimits, previewFormat } from "@socrates/core";
import { parseModel } from "../workspace/model/parse";
import { MAX_FACES, MAX_VERTICES, MeshBuilder } from "../workspace/model/mesh";
import { FileIcon } from "../workspace/FileIcon";
import { highlightLanguage } from "../workspace/textFormats";
import { workerJob } from "../workspace/workerJob";
import { staticSvg, tablePreview } from "../workspace/staticDocuments";
import { officeText } from "../workspace/office";
import { revealLabel } from "../sidebar/revealInFinder";
import { conversationLink, parseConversationLink } from "../window/conversationLinks";
import { copyText } from "../clipboard";
import { blockWebviewShortcuts } from "../foundation/TextActions";

const encode = (value: string) => new TextEncoder().encode(value).slice().buffer;
const triangle = [0, 0, 0, 1, 0, 0, 0, 1, 0];

test("file names, asset families, platform actions and source languages are distinct", () => {
  expect(fileExtension("C:\\Project.test\\Logo.GLB")).toBe("glb");
  expect(previewFormat("foo.constructor").kind).toBe("text");
  expect(previewFormat("x.HTML").kind).toBe("text");
  for (const [ext, kind] of [
    ["AVIF", "image"],
    ["flac", "audio"],
    ["webm", "video"],
    ["pptx", "office"],
    ["glb", "model"],
    ["blend", "model"],
  ] as const)
    expect(previewFormat("folder/test." + ext).kind).toBe(kind);
  for (const [name, lang] of [
    ["a.TSX", "typescript"],
    ["index.py", "python"],
    ["main.cpp", "cpp"],
    ["sky.usf", "glsl"],
    ["a.md", "markdown"],
    ["Dockerfile", "dockerfile"],
  ])
    expect(highlightLanguage(name)).toBe(lang);
  const icons = [
    "README.md",
    "file.txt",
    "file.ts",
    "file.py",
    "a.blend",
    "a.OBJ",
    "a.stl",
    "a.fbx",
    "a.ply",
    "file.glb",
    "game.uasset",
    "rig.ma",
    "pic.png",
    "book.pdf",
  ];
  expect(new Set(icons.map((path) => renderToStaticMarkup(<FileIcon path={path} />))).size).toBe(icons.length);
  expect(revealLabel("MacIntel")).toBe("reveal_in_finder");
  expect(revealLabel("Win32")).toBe("reveal_in_explorer");
  expect(revealLabel("Linux x86_64")).toBe("reveal_in_manager");
});

test("only local conversation links may drive navigation; developer shortcuts are intercepted but copy still works", () => {
  const id = crypto.randomUUID();
  for (const kind of ["work", "room", "session"] as const)
    expect(parseConversationLink(conversationLink(kind, id))).toEqual({ kind, id });
  for (const value of [
    "https://example.org/",
    "socrates://file/" + id,
    "socrates://work/../" + id,
    "socrates://room/" + id + "?run=1",
    "socrates://session/" + id + "#top",
    "socrates://session/%2e%2e/",
  ])
    expect(parseConversationLink(value)).toBeNull();
  function blocked(key: string, mods = {}) {
    let prevented = false;
    blockWebviewShortcuts({
      key,
      ...mods,
      preventDefault() {
        prevented = true;
      },
      stopPropagation() {},
    } as KeyboardEvent);
    return prevented;
  }
  expect(blocked("F12")).toBeTrue();
  expect(blocked("I", { metaKey: true, altKey: true })).toBeTrue();
  expect(blocked("i", { ctrlKey: true, shiftKey: true })).toBeTrue();
  expect(blocked("c", { metaKey: true })).toBeFalse();
});

test("OBJ, PLY, FBX and both STL encodings produce bounded triangle buffers", () => {
  const stl = new ArrayBuffer(134);
  new DataView(stl).setUint32(80, 1, true);
  new Float32Array(stl, 96, 9).set(triangle);
  const files: [string, ArrayBuffer][] = [
    ["mesh.obj", encode("v 0 0 0\nv 1 0 0\nv 0 1 0\nf -3/1 -2/2 -1/3 # triangle\n")],
    ["mesh.stl", encode("solid cube\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendsolid")],
    ["mesh.STL", stl],
    [
      "mesh.ply",
      encode(
        "ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar uint vertex_indices\nend_header\n0 0 0\n1 0 0\n0 1 0\n3 0 1 2",
      ),
    ],
    ["mesh.fbx", encode("Vertices: *9 { a: " + triangle.join(",") + " }\nPolygonVertexIndex: *3 { a: 0,1,-3 }")],
  ];
  for (const [path, data] of files) {
    const mesh = parseModel(path, data);
    expect(Array.from(mesh.positions)).toEqual(triangle);
    expect(Array.from(mesh.indices)).toEqual([0, 1, 2]);
  }
});

function binaryFbx(declared: number, positioned = false) {
  const buffer = new ArrayBuffer(1024);
  const view = new DataView(buffer);
  let pos = 0;
  const write = (bytes: Uint8Array) => {
    new Uint8Array(buffer, pos, bytes.length).set(bytes);
    pos += bytes.length;
  };
  write(strToU8("Kaydara FBX Binary  \0\x1a\0"));
  view.setUint32(23, 7400, true);
  pos = 27;
  function node(name: string, child: () => void, array = false, id?: bigint) {
    const start = pos;
    pos += 13;
    view.setUint8(start + 12, name.length);
    write(strToU8(name));
    const payload = pos;
    if (id !== undefined) {
      long(id);
      view.setUint32(start + 4, 1, true);
      view.setUint32(start + 8, pos - payload, true);
    }
    child();
    view.setUint32(start, pos, true);
    if (array) {
      view.setUint32(start + 4, 1, true);
      view.setUint32(start + 8, pos - payload, true);
    }
  }
  function compressed(type: string, data: ArrayBuffer, count: number) {
    const zipped = zlibSync(new Uint8Array(data));
    write(strToU8(type));
    for (const n of [count, 1, zipped.length]) {
      view.setUint32(pos, n, true);
      pos += 4;
    }
    write(zipped);
  }
  function long(value: bigint) {
    write(strToU8("L"));
    view.setBigInt64(pos, value, true);
    pos += 8;
  }
  function field(text: string) {
    write(strToU8("S"));
    view.setUint32(pos, text.length, true);
    pos += 4;
    write(strToU8(text));
  }
  const a = 2n ** 54n;
  node("Objects", () => {
    node(
      "Geometry",
      () => {
        node("Vertices", () => compressed("d", new Float64Array(triangle).buffer, declared), true);
        node("PolygonVertexIndex", () => compressed("i", new Int32Array([0, 1, -3]).buffer, 3), true);
      },
      false,
      positioned ? a : undefined,
    );
    if (!positioned) return;
    for (const id of [a + 1n, a + 2n]) {
      node(
        "Model",
        () =>
          node("Properties70", () =>
            node(
              "P",
              () => {
                for (const name of ["Lcl Translation", "Lcl Translation", "", "A"]) field(name);
                for (const value of [Number(id - a), 0, 0]) {
                  write(strToU8("D"));
                  view.setFloat64(pos, value, true);
                  pos += 8;
                }
              },
              true,
            ),
          ),
        false,
        id,
      );
    }
  });
  if (positioned)
    node("Connections", () => {
      for (const id of [a + 1n, a + 2n])
        node(
          "C",
          () => {
            field("OO");
            long(a);
            long(id);
          },
          true,
        );
    });
  return buffer.slice(0, pos);
}

test("binary FBX limits declared decompressed geometry before allocation", () => {
  expect(Array.from(parseModel("x.fbx", binaryFbx(9)).indices)).toEqual([0, 1, 2]);
  expect(() => parseModel("x.fbx", binaryFbx(0xfffffffe))).toThrow("workspace_model_complex");
});

test("binary FBX preserves 64-bit object links when instancing a mesh", () => {
  const saved = parseModel("linked.fbx", binaryFbx(9, true));
  expect(Array.from(saved.indices)).toEqual([0, 1, 2, 3, 4, 5]);
  expect(Array.from(saved.positions)).toEqual([1, 0, 0, 2, 0, 0, 1, 1, 0, 2, 0, 0, 3, 0, 0, 2, 1, 0]);
});

test("FBX composes parent rotation, scale and axes, refusing cyclic links or malformed transforms", () => {
  const data = [
    'Geometry: 1, "Geometry::Tri", "Mesh" {',
    "Vertices: *9 { a: " + triangle.join(",") + " }",
    "PolygonVertexIndex: *3 { a: 0,1,-3 }",
    "}",
    'Model: 2, "Model::Object", "Mesh" {',
    'P: "Lcl Translation", "Lcl Translation", "", "A",1,0,0',
    'P: "Lcl Scaling", "Lcl Scaling", "", "A",2,1,1',
    "}",
    'Model: 3, "Model::Parent", "Null" {',
    'P: "Lcl Translation", "Lcl Translation", "", "A",2,0,0',
    'P: "Lcl Rotation", "Lcl Rotation", "", "A",0,0,90',
    "}",
    'C: "OO",1,2',
    'C: "OO",2,3',
  ].join("\n");
  const read = (text: string) =>
    Array.from(parseModel("static.fbx", encode(text)).positions, (n) => Number(n.toFixed(4)) || 0);
  expect(read(data)).toEqual([2, 1, 0, 2, 3, 0, 1, 1, 0]);
  expect(read('P: "UpAxis","int","Integer","",2\n' + data)).toEqual([2, 0, -1, 2, 0, -3, 1, 0, -1]);
  const axes = [
    'P: "UpAxis","int","Integer","",2',
    'P: "CoordAxis","int","Integer","",0',
    'P: "CoordAxisSign","int","Integer","",-1',
    'P: "FrontAxis","int","Integer","",1',
  ].join("\n");
  expect(read(axes + "\n" + data)).toEqual([-2, 0, 1, -2, 0, 3, -1, 0, 1]);
  expect(() => read(data + '\nC: "OO",3,2')).toThrow("workspace_model_invalid");
  expect(() => read(data.replace('"A",0,0,90', '"A",0,0,NaN'))).toThrow("workspace_model_invalid");
  expect(() => read(data + "\n" + Array.from({ length: 4096 }, () => 'C: "OO",1,2').join("\n"))).toThrow(
    "workspace_model_complex",
  );
});

const positions = new Float32Array(triangle);
function doc() {
  return {
    asset: { version: "2.0" },
    buffers: [{ byteLength: positions.byteLength }],
    bufferViews: [{ buffer: 0, byteLength: positions.byteLength }],
    accessors: [{ type: "VEC3", componentType: 5126, bufferView: 0, count: 3 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    scenes: [{ nodes: [0] }],
    nodes: [{ translation: [2, 0, 0], mesh: 0 }],
  };
}
function glb(document: object) {
  const json = JSON.stringify(document);
  const padded = encode(json.padEnd(Math.ceil(json.length / 4) * 4, " "));
  const buffer = new ArrayBuffer(28 + padded.byteLength + positions.byteLength);
  new Uint32Array(buffer, 0, 5).set([0x46546c67, 2, buffer.byteLength, padded.byteLength, 0x4e4f534a]);
  new Uint8Array(buffer, 20, padded.byteLength).set(new Uint8Array(padded));
  new Uint32Array(buffer, 20 + padded.byteLength, 2).set([positions.byteLength, 0x004e4942]);
  new Float32Array(buffer, 28 + padded.byteLength).set(positions);
  return buffer;
}

test("GLB and embedded glTF transform geometry without resolving external assets", () => {
  const translated = [2, 0, 0, 3, 0, 0, 2, 1, 0];
  const file = doc();
  expect(Array.from(parseModel("file.glb", glb(file)).positions)).toEqual(translated);
  const gltf = (uri: string) => encode(JSON.stringify({ ...file, buffers: [{ ...file.buffers[0], uri }] }));
  const uri = "data:application/octet-stream;base64," + btoa(String.fromCharCode(...new Uint8Array(positions.buffer)));
  expect(Array.from(parseModel("file.gltf", gltf(uri)).positions)).toEqual(translated);
  for (const asset of ["https://example.org/data", "file:///private", "../data.bin", "data:text/html;base64,AA=="]) {
    expect(() => parseModel("file.gltf", gltf(asset))).toThrow("workspace_model_external");
  }
  expect(() => parseModel("x.glb", glb({ ...file, nodes: [{ children: [0] }] }))).toThrow("workspace_model_invalid");
  file.accessors[0]!.count = MAX_VERTICES + 1;
  expect(() => parseModel("x.glb", glb(file))).toThrow("workspace_model_complex");
});

test("bad geometry and oversize meshes are rejected, including small files claiming huge counts", () => {
  expect(() => parseModel("a.ply", encode("ply\nformat ascii 1.0\nelement vertex 999999999\nend_header\n"))).toThrow(
    "workspace_model_complex",
  );
  expect(() => parseModel("a.obj", encode("v 0 0 NaN"))).toThrow("workspace_model_invalid");
  expect(() => parseModel("a.obj", encode("v 0 1 1\nf 1 1 8"))).toThrow("workspace_model_invalid");
  expect(() => parseModel("a.blend", encode("unrecognized"))).toThrow("workspace_blend_unsupported");
  expect(() => parseModel("large.obj", new ArrayBuffer(previewByteLimits.model + 1))).toThrow(
    "workspace_model_complex",
  );
  const builder = new MeshBuilder();
  builder.vertex(1, 0, 0);
  builder.faces = MAX_FACES;
  expect(() => builder.face(0, 0, 0)).toThrow("workspace_model_complex");
});

test("refresh, cancellation and worker timeouts release parsing work", async () => {
  let stopped = 0;
  function start() {
    return {
      terminate() {
        stopped++;
      },
      postMessage() {},
    } as unknown as Worker;
  }
  const abort = new AbortController();
  const active = workerJob(start, "one", abort.signal);
  abort.abort();
  await expect(active).rejects.toThrow("workspace_preview_aborted");
  await expect(workerJob(start, "two", new AbortController().signal, 5)).rejects.toThrow("workspace_preview_timeout");
  expect(stopped).toBe(2);
});

test("document previews read body text, never relationships, formulas or scripts", () => {
  const file = zipSync({
    "word/document.xml": strToU8("<w:p><w:t>Draft &amp; review</w:t></w:p>"),
    "word/_rels/document.xml.rels": strToU8("remote"),
    "xl/sharedStrings.xml": strToU8("<si><t>Price</t></si>"),
    "xl/worksheets/sheet1.xml": strToU8('<row><c t="s"><v>0</v></c><c><f>secret()</f><v>42</v></c></row>'),
    "ppt/slides/slide1.xml": strToU8("<a:p>Slide one</a:p>"),
    "ppt/vbaProject.bin": strToU8("macro"),
  });
  const { text } = officeText(file.slice().buffer);
  expect(text).toContain("Draft & review");
  expect(text).toContain("Slide one");
  expect(text).toContain("Price\t42");
  expect(text).not.toMatch(/remote|macro|secret/);
  const large = zipSync({ "content.xml": new Uint8Array(8 * 1024 * 1024 + 1) });
  expect(() => officeText(large.slice().buffer)).toThrow();
});

test("tables keep leading zeros, quoted text and multiline cells without evaluating formulae", () => {
  expect(tablePreview("data.csv", 'id,name,example\n0001,"one, two","=SUM(1,2)"')?.rows[1]).toEqual([
    "0001",
    "one, two",
    "=SUM(1,2)",
  ]);
  expect(tablePreview("data.TSV", 'field\t"multi\nline"')?.rows[0]).toEqual(["field", "multi\nline"]);
  expect(tablePreview("data.csv", "a,b\n".repeat(240))?.truncated).toBe(true);
  expect(tablePreview("data.csv", "a,".repeat(70000))).toBeNull();
  expect(staticSvg("pic.svg", "<!DOCTYPE svg><svg/>")).toBeNull();
  expect(staticSvg("pic.svg", '<?xml-stylesheet href="external"?><svg/>')).toBeNull();
});

test("deferred path and Markdown copies start during the click and never copy a failed lookup", async () => {
  const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  const item = Object.getOwnPropertyDescriptor(globalThis, "ClipboardItem");
  const writes: string[] = [];
  let invoked = false;
  class Item {
    constructor(public data: Record<string, Promise<Blob>>) {}
  }
  try {
    Object.defineProperty(globalThis, "ClipboardItem", { value: Item, configurable: true });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        async write(items: Item[]) {
          invoked = true;
          const text = await items[0]!.data["text/plain"]!;
          writes.push(await text.text());
        },
        async writeText(text: string) {
          writes.push(text);
        },
      },
    });
    let verified = false;
    const copy = copyText(
      Promise.resolve().then(() => {
        verified = true;
        return "/项目/场景 A.blend";
      }),
    );
    expect(invoked).toBeTrue();
    expect(verified).toBeFalse();
    expect(await copy).toBeTrue();
    await expect(copyText(Promise.reject(Error("workspace_preview_denied")))).rejects.toThrow(
      "workspace_preview_denied",
    );
    Object.defineProperty(globalThis, "ClipboardItem", { value: undefined, configurable: true });
    expect(await copyText(Promise.resolve("## Text"))).toBeTrue();
    expect(writes).toEqual(["/项目/场景 A.blend", "## Text"]);
  } finally {
    if (original) Object.defineProperty(navigator, "clipboard", original);
    else Reflect.deleteProperty(navigator, "clipboard");
    if (item) Object.defineProperty(globalThis, "ClipboardItem", item);
    else Reflect.deleteProperty(globalThis, "ClipboardItem");
  }
});
