import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  Euler,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Points,
  PointsMaterial,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import type { PreviewMesh } from "./mesh";

interface View {
  pitch: number;
  yaw: number;
  zoom: number;
}
type Draw = (width: number, height: number, view: View) => void;

// Orthographic, untextured, no postprocessing or background animation.
function webgl(canvas: HTMLCanvasElement, context: WebGL2RenderingContext, geometry: BufferGeometry) {
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true, powerPreference: "low-power" });
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 32);
  camera.position.z = 12;
  const object = geometry.index
    ? new Mesh(
        geometry,
        new MeshStandardMaterial({ color: 0xbfc7ff, roughness: 0.76, flatShading: true, side: DoubleSide }),
      )
    : new Points(geometry, new PointsMaterial({ color: 0x8495f8, size: 2, sizeAttenuation: false }));
  const key = new DirectionalLight(0xfffafa, 2.35);
  key.position.set(-4, 6, 4);
  const rim = new DirectionalLight(0xb9d4ff, 2.4);
  rim.position.set(3, 3, -4);
  scene.add(object, new HemisphereLight(0xf7faff, 0x68618c, 1.4), key, rim);
  const draw: Draw = (width, height, view) => {
    if (canvas.width !== width || canvas.height !== height) renderer.setSize(width, height, false);
    const edge = Math.min(width, height) * 0.86;
    camera.left = -(camera.right = width / edge);
    camera.bottom = -(camera.top = height / edge);
    camera.updateProjectionMatrix();
    object.rotation.set(view.pitch, view.yaw, 0, "YXZ");
    object.scale.setScalar(view.zoom);
    renderer.render(scene, camera);
  };
  return {
    draw,
    dispose: () => {
      object.material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

// Some WebViews disable WebGL. Limit the software preview's per-frame work
// even on a dense mesh, and draw only on direct manipulation or resize.
function software(canvas: HTMLCanvasElement, geometry: BufferGeometry) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("workspace_preview_invalid");
  const positions = geometry.getAttribute("position");
  const indices = geometry.index;
  const color = new Color(0x94a1eb);
  const draw: Draw = (width, height, view) => {
    canvas.width = width;
    canvas.height = height;
    const scale = Math.min(width, height) * 0.43 * view.zoom;
    ctx.translate(width / 2, height / 2);
    const rot = new Euler(view.pitch, view.yaw, 0, "YXZ");
    const point = (i: number) => new Vector3().fromBufferAttribute(positions, i).applyEuler(rot).multiplyScalar(scale);
    if (!indices || indices.count > 30000) {
      ctx.fillStyle = color.getStyle();
      for (let i = 0; i < positions.count; i += Math.ceil(positions.count / 24000)) {
        const v = point(i);
        ctx.fillRect(v.x, -v.y, 2, 2);
      }
      return;
    }
    const faces = [];
    const light = new Vector3(-4, 6, 4).normalize();
    for (let i = 0; i < indices.count; i += 3) {
      const a = point(indices.getX(i)),
        b = point(indices.getX(i + 1)),
        c = point(indices.getX(i + 2));
      const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
      const shade = Math.max(0, normal.dot(light) * (normal.z < 0 ? -1 : 1));
      faces.push({ a, b, c, z: a.z + b.z + c.z, shade });
    }
    faces.sort((a, b) => a.z - b.z);
    for (const { a, b, c, shade } of faces) {
      ctx.fillStyle = ctx.strokeStyle = color
        .clone()
        .multiplyScalar(0.38 + shade)
        .getStyle();
      ctx.beginPath();
      ctx.moveTo(a.x, -a.y);
      ctx.lineTo(b.x, -b.y);
      ctx.lineTo(c.x, -c.y);
      ctx.closePath();
      ctx.lineWidth = 0.7;
      ctx.fill();
      ctx.stroke();
    }
  };
  return {
    draw,
    dispose: () => {
      canvas.width = canvas.height = 1;
    },
  };
}

export function mountModel(host: HTMLDivElement, mesh: PreviewMesh) {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(mesh.positions, 3));
  if (mesh.indices.length) geometry.setIndex(new BufferAttribute(mesh.indices, 1));
  geometry.center();
  geometry.computeBoundingSphere();
  const radius = geometry.boundingSphere?.radius || 1;
  geometry.scale(1 / radius, 1 / radius, 1 / radius);
  const context = canvas.getContext("webgl2", { alpha: true, antialias: true, powerPreference: "low-power" });
  const renderer = context ? webgl(canvas, context, geometry) : software(canvas, geometry);
  host.appendChild(canvas);
  const initial = { pitch: 0.21, yaw: -0.28, zoom: 1 };
  const view = { ...initial };
  let frame = 0;
  function draw() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const width = host.clientWidth,
        height = host.clientHeight;
      if (!width || !height) return;
      const ratio = Math.min(1.5, devicePixelRatio, 800 / Math.max(width, height));
      renderer.draw(Math.max(1, Math.round(width * ratio)), Math.max(1, Math.round(height * ratio)), view);
    });
  }
  let pointer: { id: number; x: number; y: number } | null = null;
  const rotate = (dx: number, dy: number) => {
    view.yaw += dx;
    view.pitch = Math.max(-Math.PI, Math.min(Math.PI, view.pitch + dy));
    draw();
  };
  const zoom = (amount: number) => {
    view.zoom = Math.min(6, Math.max(0.25, view.zoom * Math.exp(amount)));
    draw();
  };
  const reset = () => {
    Object.assign(view, initial);
    draw();
  };
  canvas.onpointerdown = (e) => {
    if (e.button !== 0 || pointer) return;
    canvas.setPointerCapture(e.pointerId);
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  canvas.onpointermove = (e) => {
    if (!pointer || e.pointerId !== pointer.id) return;
    rotate((e.clientX - pointer.x) * 0.011, (e.clientY - pointer.y) * 0.011);
    pointer.x = e.clientX;
    pointer.y = e.clientY;
  };
  canvas.onlostpointercapture = () => {
    pointer = null;
  };
  canvas.onwheel = (e) => {
    e.preventDefault();
    zoom(-Math.sign(e.deltaY) * Math.min(0.24, Math.abs(e.deltaY) * (e.deltaMode ? 0.05 : 0.002)));
  };
  host.onkeydown = (e) => {
    switch (e.key) {
      case "ArrowLeft":
        rotate(-0.12, 0);
        break;
      case "ArrowRight":
        rotate(0.12, 0);
        break;
      case "ArrowUp":
        rotate(0, -0.12);
        break;
      case "ArrowDown":
        rotate(0, 0.12);
        break;
      case "+":
      case "=":
        zoom(0.1);
        break;
      case "-":
        zoom(-0.1);
        break;
      case "0":
        reset();
        break;
      default:
        return;
    }
    e.preventDefault();
  };
  const observer = new ResizeObserver(draw);
  observer.observe(host);
  draw();
  return {
    reset,
    dispose() {
      observer.disconnect();
      cancelAnimationFrame(frame);
      host.onkeydown = null;
      geometry.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
