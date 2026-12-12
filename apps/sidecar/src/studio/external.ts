import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  UNKNOWN_MODEL_CAPABILITIES,
  freezeStudioRole,
  type AgentRuntime,
  type RuntimeEvent,
  type StudioConnection,
  type StudioQuota,
  type ExternalKind,
  type FrozenRole,
} from "@socrates/core";
import type { RuntimeManager } from "../runtime/runtime-manager";
import { program } from "./programs";
import { codexQuota, readAgyQuota, unavailable } from "./quota";
import { Rpc, failure, type Packet, type Launch } from "./rpc";

type ImageInput = { mediaType: string; bytes: Buffer };
export interface ExternalTurn {
  binding: FrozenRole;
  directory: string;
  images: ImageInput[];
  thread?: string;
  saveThread: (thread: string) => void;
  launch?: Launch;
}
const client = { name: "socrates", version: "1.0" };
export function cli(kind: ExternalKind, cwd: string): Launch {
  const file = program(kind === "codex" ? "codex" : "agy");
  if (!file) throw Error("studio_runtime_missing");
  return {
    file,
    cwd,
    args:
      kind === "codex"
        ? [
            "app-server",
            "--listen",
            "stdio://",
            "-c",
            "features.shell_tool=false",
            "-c",
            "features.multi_agent=false",
            "-c",
            "mcp_servers={}",
          ]
        : ["acp"],
  };
}
const options = (session: Packet, category: string) =>
  session.configOptions?.find((c: Packet) => c.category === category || c.id === category);
const choices = (option?: Packet): Packet[] => option?.options?.flatMap((o: Packet) => o.options ?? [o]) ?? [];

async function codexAccount(rpc: Rpc) {
  const init = await rpc.call("initialize", {
    clientInfo: { ...client, title: "Socrates" },
    capabilities: { experimentalApi: false },
  });
  rpc.send({ method: "initialized" });
  const { account } = await rpc.call("account/read", { refreshToken: false });
  return { account, version: init.userAgent?.split(" ")[0] };
}

// A separate opt-in read. Probing models and opening a conversation never poll usage.
export async function readExternalQuota(kind: ExternalKind, launch?: Launch): Promise<StudioQuota> {
  const cwd = mkdtempSync(join(tmpdir(), "socrates-limits-"));
  const source = kind === "codex" ? "codex" : "agy";
  let rpc: Rpc | undefined;
  try {
    const command = launch ?? cli(kind, cwd);
    if (kind === "antigravity") return await readAgyQuota(command.file, cwd);
    rpc = new Rpc({ ...command, timeout: command.timeout ?? 8000 });
    const { account } = await codexAccount(rpc);
    if (account?.type !== "chatgpt") return unavailable("codex", "account");
    const limits = await rpc.call("account/rateLimits/read");
    return codexQuota(limits, account.planType);
  } catch (error) {
    return unavailable(source, String(error).includes("studio_runtime_missing") ? "missing" : "failed");
  } finally {
    rpc?.close();
    rmSync(cwd, { recursive: true, force: true });
  }
}

async function connect(rpc: Rpc, kind: ExternalKind, binding?: FrozenRole, thread?: string) {
  const cwd = rpc.launch.cwd;
  const connection: StudioConnection = {
    runtime: kind,
    status: "ready",
    funding: "unknown",
    models: [],
    resume: false,
  };
  let id = "";
  if (kind === "codex") {
    const { account, version } = await codexAccount(rpc);
    connection.version = version;
    connection.funding =
      account?.type === "apiKey"
        ? "api"
        : account?.type === "chatgpt" && account.planType && !["free", "unknown"].includes(account.planType)
          ? "subscription"
          : "unknown";
    if (!account) connection.status = "signed_out";
    connection.resume = true;
    let cursor: string | undefined;
    do {
      const page = await rpc.call("model/list", { limit: 100, cursor });
      for (const m of page.data)
        if (!m.hidden)
          connection.models.push({
            id: m.model ?? m.id,
            label: m.displayName || m.id || m.model,
            vision: m.inputModalities?.includes("image") === true,
            efforts: m.supportedReasoningEfforts?.map((e: Packet) => e.reasoningEffort) ?? [],
          });
      cursor = page.nextCursor;
    } while (cursor && connection.models.length < 500);
    if (binding) {
      validate(binding, connection);
      const reply = await rpc.call(thread ? "thread/resume" : "thread/start", {
        ...(thread ? { threadId: thread } : {}),
        cwd,
        model: binding.model,
        sandbox: "read-only",
        approvalPolicy: "on-request",
        config: { "features.shell_tool": false, "features.multi_agent": false },
      });
      if (reply.model && reply.model !== binding.model) throw Error("studio_model_changed");
      id = reply.thread.id;
    }
  } else {
    const init = await rpc.call("initialize", {
      protocolVersion: 1,
      clientInfo: client,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    });
    if (init.protocolVersion !== 1) throw Error("studio_runtime_unsupported");
    connection.version = init.agentInfo?.version;
    const caps = init.agentCapabilities;
    connection.resume = !!(caps?.loadSession || caps?.sessionCapabilities?.resume);
    if (thread && !connection.resume) throw Error("studio_resume_unsupported");
    const session = await rpc.call(!thread ? "session/new" : caps.loadSession ? "session/load" : "session/resume", {
      cwd,
      mcpServers: [],
      sessionId: thread,
    });
    id = thread ?? session.sessionId;
    if (!id) throw Error("studio_runtime_unsupported");
    const model = options(session, "model");
    const thought = options(session, "thought_level") ?? options(session, "reasoning_effort");
    const list = choices(model);
    for (const m of list.length ? list : (session.models?.availableModels ?? [])) {
      connection.models.push({
        id: m.value ?? m.modelId,
        label: m.name ?? m.modelId,
        vision: caps?.promptCapabilities?.image === true && m.imageInput !== false,
        efforts: choices(thought).map((e) => e.value),
      });
    }
    if (!connection.models.length) connection.status = "unsupported";
    if (binding) {
      validate(binding, connection);
      const select = async (option: Packet, value: string) => {
        const r = await rpc.call("session/set_config_option", { sessionId: id, configId: option.id, value });
        if (r.configOptions && options(r, option.id)?.currentValue !== value) throw Error("studio_model_changed");
      };
      if (model) await select(model, binding.model);
      else await rpc.call("session/set_model", { sessionId: id, modelId: binding.model });
      if (binding.effort) await select(thought, binding.effort);
    }
  }
  return { connection, id };
}
function validate(binding: FrozenRole, connection: StudioConnection) {
  const actual = freezeStudioRole(binding.role, binding, connection, binding.purpose);
  if (actual.funding !== binding.funding || actual.vision !== binding.vision) throw Error("studio_binding_changed");
}
export async function probe(kind: ExternalKind, launch?: Launch): Promise<StudioConnection> {
  const cwd = mkdtempSync(join(tmpdir(), "socrates-probe-"));
  let rpc: Rpc | undefined;
  try {
    rpc = new Rpc(launch ?? cli(kind, cwd));
    return (await connect(rpc, kind)).connection;
  } catch (e) {
    const code = String(e).split("studio_runtime_")[1] ?? "unsupported";
    return {
      runtime: kind,
      status: ["missing", "timeout", "quota", "signed_out", "offline"].includes(code)
        ? (code as StudioConnection["status"])
        : "unsupported",
      funding: "unknown",
      models: [],
      resume: false,
    };
  } finally {
    rpc?.close();
    rmSync(cwd, { recursive: true, force: true });
  }
}

export class OfficialRuntime implements AgentRuntime {
  readonly capabilities;
  private rpc?: Rpc;
  private session = "";
  private turn = "";
  constructor(
    readonly kind: ExternalKind,
    private readonly options: ExternalTurn,
  ) {
    this.capabilities = {
      ...UNKNOWN_MODEL_CAPABILITIES,
      textInput: true,
      imageInput: options.binding.vision,
      streaming: true,
      toolCalling: false,
    };
  }
  async open() {
    const o = this.options;
    this.rpc = new Rpc(o.launch ?? cli(this.kind, o.directory));
    try {
      const { id, connection } = await connect(this.rpc, this.kind, o.binding, o.thread);
      if (!id || (o.thread && id !== o.thread)) throw Error("studio_session_mismatch");
      this.session = id;
      // Stateless ACP peers receive the full assignment and approved tool results on each call.
      if (connection.resume) o.saveThread(id);
    } catch (e) {
      this.rpc.close();
      throw e;
    }
  }
  async *start(input: { prompt: string; signal?: AbortSignal }): AsyncIterable<RuntimeEvent> {
    input.signal?.throwIfAborted();
    const rpc = this.rpc!,
      { binding, images } = this.options;
    if (images.length && !binding.vision) throw Error("studio_vision_required");
    const sessionId = this.session,
      timeout = rpc.launch.timeout ?? 180000;
    const queue: RuntimeEvent[] = [];
    let wake: () => void = () => {},
      done = false,
      problem: Error | undefined,
      size = 0;
    const finish = (error?: Error) => {
      if (!done) {
        problem = error;
        done = true;
        wake();
      }
    };
    const emit = (event: RuntimeEvent) => {
      queue.push(event);
      wake();
    };
    rpc.disconnect = finish;
    rpc.notify = (method, p) => {
      if (
        done ||
        (p.threadId && p.threadId !== sessionId) ||
        (p.sessionId && p.sessionId !== sessionId) ||
        (this.turn && p.turnId && p.turnId !== this.turn)
      )
        return;
      if (method === "host/denied") {
        emit({ type: "extension", name: "permission_denied", payload: p });
        return finish(Error("studio_external_permission_denied"));
      }
      if (method === "turn/completed") {
        if (p.turn.status === "completed") finish();
        else finish(failure(p.turn.error));
      }
      if (method === "error" && !p.willRetry) finish(failure(p.error));
      const u = p.update;
      const delta =
        method === "item/agentMessage/delta"
          ? p.delta
          : u?.sessionUpdate === "agent_message_chunk" && u.content?.type === "text"
            ? u.content.text
            : null;
      if (typeof delta === "string") {
        size += delta.length;
        if (size > 256000) return finish(Error("studio_response_too_large"));
        emit({ type: "text_delta", text: delta });
      }
      const total = p.tokenUsage?.last?.totalTokens ?? u?.usage?.totalTokens;
      if (typeof total === "number") emit({ type: "extension", name: "external_tokens", payload: { total } });
    };
    const abort = () => {
      void this.interrupt();
      finish(Error("studio_cancelled"));
    };
    input.signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(() => {
      finish(Error("studio_runtime_timeout"));
      void this.interrupt();
    }, timeout);
    if (this.kind === "codex") {
      void rpc
        .call(
          "turn/start",
          {
            threadId: sessionId,
            model: binding.model,
            effort: binding.effort,
            input: [
              { type: "text", text: input.prompt, text_elements: [] },
              ...images.map((i) => ({
                type: "image",
                url: "data:" + i.mediaType + ";base64," + i.bytes.toString("base64"),
              })),
            ],
          },
          timeout,
        )
        .then((r) => {
          this.turn = r.turn.id;
        })
        .catch(finish);
    } else {
      void rpc
        .call(
          "session/prompt",
          {
            sessionId,
            prompt: [
              { type: "text", text: input.prompt },
              ...images.map((i) => ({ type: "image", mimeType: i.mediaType, data: i.bytes.toString("base64") })),
            ],
          },
          timeout,
        )
        .then((r) => {
          if (r.usage?.totalTokens)
            emit({ type: "extension", name: "external_tokens", payload: { total: r.usage.totalTokens } });
          finish(r.stopReason === "end_turn" ? undefined : failure(r.stopReason));
        })
        .catch(finish);
    }
    try {
      while (!done || queue.length) {
        if (queue.length) yield queue.shift()!;
        else
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
      }
      if (problem) throw problem;
    } finally {
      clearTimeout(timer);
      input.signal?.removeEventListener("abort", abort);
    }
  }
  async answerApproval() {
    throw Error("studio_external_permission_denied");
  }
  async interrupt() {
    if (this.kind === "codex" && this.turn)
      void this.rpc?.call("turn/interrupt", { threadId: this.session, turnId: this.turn }, 1000).catch(() => {});
    else if (this.kind === "antigravity")
      this.rpc?.send({ method: "session/cancel", params: { sessionId: this.session } });
  }
  async close() {
    this.rpc?.close();
  }
}
export function registerOfficialRuntimes(manager: RuntimeManager) {
  for (const kind of ["codex", "antigravity"] as const)
    manager.register(kind, (input) => {
      const turn = input.runtimeOptions?.studio as ExternalTurn | undefined;
      if (!input.workspaceId || !turn || turn.binding.runtime !== kind) throw Error("studio_scope_required");
      return new OfficialRuntime(kind, turn);
    });
}
