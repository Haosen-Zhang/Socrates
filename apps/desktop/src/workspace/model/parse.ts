import { fileExtension, previewByteLimits } from "@socrates/core";
import { MeshBuilder, within } from "./mesh";
import { obj, ply, stl } from "./formats";
import { gltf } from "./gltf";
import { fbx } from "./fbx";
import { blend } from "./blend";

export function parseModel(path: string, buffer: ArrayBuffer) {
  within(buffer.byteLength <= previewByteLimits.model);
  const mesh = new MeshBuilder();
  switch (fileExtension(path)) {
    case "obj":
      obj(buffer, mesh);
      break;
    case "stl":
      stl(buffer, mesh);
      break;
    case "ply":
      ply(buffer, mesh);
      break;
    case "glb":
    case "gltf":
      gltf(buffer, mesh);
      break;
    case "fbx":
      fbx(buffer, mesh);
      break;
    case "blend":
      blend(buffer, mesh);
      break;
    default:
      throw Error("workspace_model_invalid");
  }
  return mesh.build();
}
