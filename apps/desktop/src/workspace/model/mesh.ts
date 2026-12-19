// Only geometry crosses the worker boundary. No URLs, scripts, materials,
// animations, secondary files, or untrusted allocation sizes reach Three.
export const MAX_VERTICES = 300_000;
export const MAX_FACES = 200_000;
export const MAX_POLYGON = 4096;

export function valid(condition: unknown): asserts condition {
  if (!condition) throw Error("workspace_model_invalid");
}
export function within(condition: unknown): asserts condition {
  if (!condition) throw Error("workspace_model_complex");
}
export function* lines(text: string) {
  let start = 0;
  while (start < text.length) {
    let end = text.indexOf("\n", start);
    if (end < 0) end = text.length;
    within(end - start < 64 * 1024);
    yield text.slice(start, end).trim();
    start = end + 1;
  }
}

export interface PreviewMesh {
  positions: Float32Array;
  indices: Uint32Array;
}

export class MeshBuilder {
  private positions = new Float32Array(MAX_VERTICES * 3);
  private indices = new Uint32Array(MAX_FACES * 3);
  count = 0;
  faces = 0;

  vertex(x: number, y: number, z: number) {
    within(this.count < MAX_VERTICES);
    valid(Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) < 1e15);
    this.positions[this.count * 3] = x;
    this.positions[this.count * 3 + 1] = y;
    this.positions[this.count * 3 + 2] = z;
    return this.count++;
  }

  face(a: number, b: number, c: number) {
    within(this.faces < MAX_FACES);
    for (const n of [a, b, c]) valid(Number.isInteger(n) && n >= 0 && n < this.count);
    this.indices[this.faces * 3] = a;
    this.indices[this.faces * 3 + 1] = b;
    this.indices[this.faces * 3 + 2] = c;
    this.faces++;
  }

  polygon(vertices: number[]) {
    valid(vertices.length >= 3);
    within(vertices.length <= MAX_POLYGON);
    for (let i = 2; i < vertices.length; i++) this.face(vertices[0], vertices[i - 1], vertices[i]);
  }

  build(): PreviewMesh {
    valid(this.count > 0);
    return {
      positions: this.positions.slice(0, this.count * 3),
      indices: this.indices.slice(0, this.faces * 3),
    };
  }
}
