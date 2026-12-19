import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import { MAX_POLYGON, type MeshBuilder, valid, within } from "./mesh";

type Model = Map<string, number[]>;
type Geometry = { id: string; points: ArrayLike<number>; corners: ArrayLike<number> };
const properties = new Set([
  "Lcl Translation",
  "Lcl Rotation",
  "Lcl Scaling",
  "RotationOrder",
  "PreRotation",
  "PostRotation",
  "GeometricTranslation",
  "GeometricRotation",
  "GeometricScaling",
]);
// FBX stores extrinsic rotation orders. Three uses the reversed intrinsic order.
const orders = ["ZYX", "YZX", "XZY", "ZXY", "YXZ", "XYZ"] as const;

function transform(model: Model, geometric: boolean) {
  function rotation(name: string, index = 0) {
    const [x, y, z] = model.get(name) ?? [0, 0, 0];
    const rad = Math.PI / 180;
    return new Quaternion().setFromEuler(new Euler(x * rad, y * rad, z * rad, orders[index] ?? orders[0]));
  }
  const prefix = geometric ? "Geometric" : "Lcl ";
  const turn = rotation(prefix + "Rotation", model.get("RotationOrder")?.[0]);
  if (!geometric) turn.premultiply(rotation("PreRotation")).multiply(rotation("PostRotation").invert());
  return new Matrix4().compose(
    new Vector3().fromArray(model.get(prefix + "Translation") ?? [0, 0, 0]),
    turn,
    new Vector3().fromArray(model.get(prefix + "Scaling") ?? [1, 1, 1]),
  );
}

function append(mesh: MeshBuilder, { points, corners }: Geometry, matrix: Matrix4) {
  valid(points.length > 0 && points.length % 3 === 0);
  const base = mesh.count;
  const v = new Vector3();
  for (let i = 0; i < points.length; i += 3) {
    v.set(points[i], points[i + 1], points[i + 2]).applyMatrix4(matrix);
    mesh.vertex(v.x, v.y, v.z);
  }
  const polygon: number[] = [];
  for (let i = 0; i < corners.length; i++) {
    const index = corners[i];
    const vertex = index < 0 ? -index - 1 : index;
    valid(Number.isInteger(vertex) && vertex < points.length / 3);
    polygon.push(base + vertex);
    within(polygon.length <= MAX_POLYGON);
    if (index < 0) {
      mesh.polygon(polygon);
      polygon.length = 0;
    }
  }
  valid(!polygon.length);
}

// Only retain bounded static transforms and object-to-object links. Geometry can
// be shared by multiple models. MeshBuilder applies its cap across all instances.
export class FbxScene {
  private models = new Map<string, Model>();
  private shapes: Geometry[] = [];
  private parents = new Map<string, string[]>();
  private edges = 0;
  private axes = new Map<string, number>();
  private shapeIds = new Set<string>();

  model(id: string) {
    within(this.models.size < 4096);
    valid(!this.models.has(id));
    this.models.set(id, new Map());
  }

  property(id: string, name: string, values: number[]) {
    if (!id) {
      if (/^(Up|Coord|Front)Axis$/.test(name) && [0, 1, 2].includes(values[0])) this.axes.set(name, values[0]);
      if (/^(Up|Coord|Front)AxisSign$/.test(name) && Math.abs(values[0]) === 1) this.axes.set(name, values[0]);
      return;
    }
    if (!properties.has(name)) return;
    valid(values.length === (name === "RotationOrder" ? 1 : 3) && values.every(Number.isFinite));
    this.models.get(id)?.set(name, values);
  }

  connect(child: string, parent: string) {
    if (parent === "0") return;
    within(++this.edges <= 16384);
    const list = this.parents.get(child) ?? [];
    list.push(parent);
    this.parents.set(child, list);
  }

  shape(id: string, points: ArrayLike<number>, corners: ArrayLike<number>) {
    within(this.shapes.length < 4096);
    valid(!id || !this.shapeIds.has(id));
    this.shapeIds.add(id);
    this.shapes.push({ id, points, corners });
  }

  private basis() {
    const axes = new Matrix4();
    const up = this.axes.get("UpAxis") ?? 1;
    const sign = this.axes.get("UpAxisSign") ?? 1;
    const right = this.axes.get("CoordAxis"),
      front = this.axes.get("FrontAxis");
    if (right !== undefined && front !== undefined && new Set([right, up, front]).size === 3) {
      // Dot the point with each signed source axis. Accounting for the forward
      // and right directions avoids a backwards view in Z-up exports.
      return axes
        .makeBasis(
          new Vector3().setComponent(right, this.axes.get("CoordAxisSign") ?? 1),
          new Vector3().setComponent(up, sign),
          new Vector3().setComponent(front, this.axes.get("FrontAxisSign") ?? 1),
        )
        .transpose();
    }
    if (up === 2) return axes.makeRotationX((-sign * Math.PI) / 2);
    if (up === 0) return axes.makeRotationZ((sign * Math.PI) / 2);
    return sign < 0 ? axes.makeRotationX(Math.PI) : axes;
  }

  build(mesh: MeshBuilder) {
    const axes = this.basis();
    const cache = new Map<string, Matrix4>();
    const active = new Set<string>();
    const world = (id: string): Matrix4 => {
      const cached = cache.get(id);
      if (cached) return cached;
      within(active.size < 64);
      valid(!active.has(id));
      active.add(id);
      const matrix = transform(this.models.get(id)!, false);
      const parent = this.parents.get(id)?.find((p) => this.models.has(p));
      if (parent) matrix.premultiply(world(parent));
      cache.set(id, matrix);
      active.delete(id);
      return matrix;
    };
    let instances = 0;
    for (const shape of this.shapes) {
      const models = this.parents.get(shape.id)?.filter((id) => this.models.has(id)) ?? [];
      if (!models.length) append(mesh, shape, axes);
      for (const id of models) {
        within(++instances <= 4096);
        const geometric = transform(this.models.get(id)!, true);
        append(mesh, shape, geometric.premultiply(world(id)).premultiply(axes));
      }
    }
  }
}
