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
export type StudioTurnMode = StudioMode | "direct";
export function studioParticipants(mode: StudioTurnMode, pool: readonly StudioWorker[]): StudioRole[] {
  if (mode === "swarm") return ["coordinator", ...pool, "verifier"];
  return mode === "direct" ? ["orchestrator"] : ["orchestrator", "executor"];
}
export type StudioRuntime = "codex" | "antigravity" | "native_ai_sdk";
export type ExternalKind = Exclude<StudioRuntime, "native_ai_sdk">;
export type Funding = "subscription" | "api" | "unknown";
/** Informational snapshots only. Never use these as billing or execution authority. */
export interface StudioQuotaWindow {
  group: string;
  model?: string;
  minutes: number;
  remaining: number;
  resetsAt?: number;
}
export interface StudioQuota {
  source: "codex" | "agy" | "headers";
  checkedAt: number;
  plan?: string;
  windows: StudioQuotaWindow[];
  unavailable?: "update" | "account" | "missing" | "failed";
}
export interface StudioModel {
  id: string;
  label: string;
  efforts: string[];
  vision: boolean;
  agentId?: string;
  quota?: StudioQuota;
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
  purpose?: "conversation";
};

export function freezeStudioRole(
  role: StudioRole,
  binding: StudioBinding,
  connection: StudioConnection,
  purpose?: "conversation",
): FrozenRole {
  if (connection.runtime !== binding.runtime || connection.status !== "ready")
    throw Error("studio_runtime_" + connection.status);
  if (binding.subscriptionOnly && connection.funding !== "subscription") throw Error("studio_subscription_unconfirmed");
  const model = connection.models.find((m) => m.id === binding.model && m.agentId === binding.agentId);
  if (!model) throw Error("studio_model_unavailable");
  if (binding.effort && !model.efforts.includes(binding.effort)) throw Error("studio_effort_unavailable");
  if (!purpose && (role === "coordinator" || role === "orchestrator") && !model.vision)
    throw Error("studio_vision_required");
  return Object.freeze({
    ...binding,
    purpose,
    role,
    funding: connection.funding,
    vision: model.vision,
    version: connection.version,
    promptVersion: 1,
  });
}
export interface SceneObject {
  parent?: string | null;
  collections?: string[];
  bounds?: number[][];
  dimensions?: number[];
  modifiers?: string[];
  instances?: number;
  data?: string;
  materials?: { name: string; users: number; linked: boolean }[];
  name: string;
  type: string;
  selected: boolean;
  location: number[];
  energy: number | null;
  geometry?: string;
  transform?: number[][];
  lightType?: string;
  emission?: number | null;
  pairedLight?: string | null;
  writable?: boolean;
}
export interface SceneReport {
  units?: string;
  metersPerUnit?: number;
  dependencies?: { name: string; packed: boolean }[];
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
export interface StudioConversation {
  id: string;
  title: string;
  roomId: string | null;
  pinned: boolean;
  unread: boolean;
  archived: boolean;
  section: string | null;
}
export interface DialogueTurn {
  user: string;
  assistant: string;
  /** A tool turn may be displayed but must not become follow-up model context. */
  context: boolean;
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
  changes?: LightingEdit[];
  checks?: string[];
  recovery?: string;
}

export type LightingEdit = { light: string; factor: number };
export type StudioJobStatus =
  | "running"
  | "approval"
  | "paused"
  | "quota"
  | "interrupted"
  | "cancelled"
  | "failed"
  | "ready"
  | "needs_review";
/** Pending work can resume and must keep its project and approvals. */
export const isStudioTaskActive = (task?: Pick<StudioTask, "status">) =>
  !!task && ["running", "approval", "interrupted", "paused", "quota"].includes(task.status);

export type Speaker = StudioRole | "user" | "host";
export interface BoardEvent {
  runId: string;
  seq: number;
  workId: string;
  author: Speaker;
  recipients: Speaker[];
  kind: string;
  baseRevision: string | null;
  artifactRefs: string[];
  replyTo?: string;
  eventKey: string;
  text: string;
  at: string;
  usage?: { total?: number; cost?: number; currency?: string };
  private?: boolean;
}
export interface StudioToolStep {
  id: string;
  role: StudioRole;
  label: string;
  tool: "list" | "read" | "search" | "write" | "run";
  input: Record<string, unknown>;
  status: "pending" | "running" | "done" | "denied" | "failed" | "interrupted";
  output?: string;
  approvedAt?: string;
  error?: string;
  at: string;
  finished?: string;
}

export interface StudioTask {
  workspaceTools?: boolean;
  toolSteps?: StudioToolStep[];
  concurrency?: number;
  pool?: StudioWorker[];
  lines?: WorkLine[];
  budget?: number;
  calls?: number;
  retired?: StudioRole[];
  id: string;
  session: string;
  mode: StudioTurnMode;
  goal: string;
  /** Null only for conversational turns. Scene changes always require a verified revision. */
  base: string | null;
  refs?: string[];
  documents?: { name: string; text: string }[];
  status: StudioJobStatus;
  phase: string;
  roles: Partial<Record<StudioRole, FrozenRole>>;
  revisions: number;
  limit: number;
  candidate?: string;
  plan?: string;
  edits?: LightingEdit[];
  review?: string;
  error?: string;
  epoch: number;
}

export const studioWorkers = ["lookdev", "technical_artist", "modeler", "engine_integrator"] as const;
export type StudioWorker = (typeof studioWorkers)[number];
export interface WorkLine {
  role: StudioWorker;
  assignment: string;
  state: "assigned" | "running" | "handoff" | "verified" | "returned" | "retired";
  cycle: number;
  evidence?: string;
  edits?: LightingEdit[];
  feedback?: string;
  message?: string;
}

export interface LanternRecipe {
  height: number;
  width: number;
  emission: number;
  stone: [number, number, number];
}
export interface MeshAudit {
  name: string;
  vertices: number;
  faces: number;
  dimensions: number[];
  origin: number[];
  bounds: number[][];
  units: string;
  up: string;
  manifold: boolean;
  normals: boolean;
  uv: boolean;
  materials: string[];
  missingTextures: string[];
}
export interface LanternAsset {
  id: string;
  session: string;
  parent?: string;
  base: string;
  recipe: LanternRecipe;
  created: string;
  hashes: Record<string, string>;
  views: Record<string, string>;
  report: {
    recipe: LanternRecipe;
    blender: string;
    original: MeshAudit;
    reopened: MeshAudit;
    exchange: MeshAudit;
    linked: boolean;
    collision: boolean;
    rebuild: string[];
    forward: string;
  };
}
export interface EditorStatus {
  mode: "background" | "editor" | "stale";
  dirty?: boolean;
  scene?: string;
  version?: string;
  selected?: string[];
  instance?: number;
}

export interface EngineReport {
  center: number[];
  upVector: number[];
  engine: string;
  asset: string;
  actor: string;
  dimensions: number[];
  origin: number[];
  materials: string[];
  textures: string[];
  collision: number;
  visible: boolean;
  up: string;
  meshCount: number;
  camera: number[];
  screenshot: boolean;
  digest: string;
}
export type EngineState =
  | "starting"
  | "importing"
  | "capturing"
  | "complete"
  | "partial"
  | "failed"
  | "interrupted"
  | "cleaned"
  | "missing";
export interface EngineCheck {
  id: string;
  session: string;
  assetId: string;
  base: string;
  digest: string;
  request: string;
  created: string;
  state: EngineState;
  report?: EngineReport;
  issues: string[];
  screenshot?: string;
  log: string[];
  attempt: number;
}
