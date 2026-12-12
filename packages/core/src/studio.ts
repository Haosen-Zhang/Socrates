export const studioRoles = [
  "orchestrator",
  "executor",
  "coordinator",
  "lookdev",
  "technical_artist",
  "modeler",
  "engine_integrator",
  "verifier",
] as const;
export type StudioRole = (typeof studioRoles)[number];
export type StudioMode = "orchestrator" | "swarm";
export type StudioRuntime = "codex" | "antigravity" | "native_ai_sdk";
export type ExternalKind = Exclude<StudioRuntime, "native_ai_sdk">;
export type Funding = "subscription" | "api" | "unknown";
export interface StudioModel {
  id: string;
  label: string;
  efforts: string[];
  vision: boolean;
  agentId?: string;
}
export interface StudioConnection {
  runtime: StudioRuntime;
  status: "ready" | "missing" | "signed_out" | "unsupported" | "timeout" | "quota" | "offline";
  version?: string;
  funding: Funding;
  models: StudioModel[];
  resume: boolean;
}
export interface StudioBinding {
  runtime: StudioRuntime;
  model: string;
  effort?: string;
  agentId?: string;
  subscriptionOnly?: boolean;
}
export type StudioBindings = Partial<Record<StudioRole, StudioBinding>>;
export type FrozenRole = StudioBinding & {
  role: StudioRole;
  vision: boolean;
  funding: Funding;
  version?: string;
  promptVersion: number;
};

export function freezeStudioRole(role: StudioRole, binding: StudioBinding, connection: StudioConnection): FrozenRole {
  if (connection.runtime !== binding.runtime || connection.status !== "ready")
    throw Error("studio_runtime_" + connection.status);
  if (binding.subscriptionOnly && connection.funding !== "subscription") throw Error("studio_subscription_unconfirmed");
  const model = connection.models.find((m) => m.id === binding.model && m.agentId === binding.agentId);
  if (!model) throw Error("studio_model_unavailable");
  if (binding.effort && !model.efforts.includes(binding.effort)) throw Error("studio_effort_unavailable");
  if ((role === "coordinator" || role === "orchestrator") && !model.vision) throw Error("studio_vision_required");
  return Object.freeze({
    ...binding,
    role,
    funding: connection.funding,
    vision: model.vision,
    version: connection.version,
    promptVersion: 1,
  });
}
export interface SceneObject {
  name: string;
  type: string;
  selected: boolean;
  location: number[];
  energy: number | null;
}
export interface SceneReport {
  version: string;
  name: string;
  frame: number;
  camera: string;
  matrix: number[][];
  lens: number;
  exposure: number;
  view: string;
  resolution: number[];
  objects: SceneObject[];
}
export interface StudioSession {
  id: string;
  title: string;
  workspaceId: string;
  identity: string;
  roomId: string | null;
  baseline: string | null;
}
export interface SceneVersion {
  id: string;
  parent: string | null;
  source: string;
  hash: string;
  sourceHash: string;
  image: string;
  pixelHash: string;
  report: SceneReport;
  created: string;
  requestCamera?: string;
}
