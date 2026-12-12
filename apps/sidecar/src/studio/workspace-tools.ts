import { closeSync, constants, existsSync, fstatSync, lstatSync, openSync } from "node:fs";
import { join } from "node:path";
import type { StructuredCommandResult } from "../tools/workspace-command-runner";
import { homedir } from "node:os";
import { normalizeWorkspaceRelativePath, type ToolContext } from "@socrates/core";
import { z } from "zod";
import { containsCredentialMaterial } from "../security/redaction";
import { createCommandTools } from "../tools/command-tools";
import { createReadOnlyBuiltins } from "../tools/read-only-builtins";
import { assertToolExecutionQuiescent } from "../tools/tool-deadline";
import { boundedDiff, readStableDescriptor } from "../workspace/mutation-evidence";
import { nativeWorkspaceMutationSupported } from "../workspace/native-fs";
import { isSecretWorkspacePath, WorkspacePathPolicy } from "../workspace/path-policy";
import type { StudioStore } from "./store";

const path = z.string().min(1).max(512);
const sha = z.string().regex(/^[0-9a-f]{64}$/);
const limit = 16 * 1024;

export const studioToolSchema = z.discriminatedUnion("tool", [
  z.object({ tool: z.literal("list"), path }).strict(),
  z.object({ tool: z.literal("read"), path }).strict(),
  z
    .object({
      tool: z.literal("search"),
      query: z
        .string()
        .min(1)
        .max(240)
        .refine((q) => !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(q) && !containsCredentialMaterial(q)),
    })
    .strict(),
  z.object({ tool: z.literal("write"), path, content: z.string().max(limit), expectedSha256: sha.nullable() }).strict(),
  z
    .object({
      tool: z.literal("run"),
      executable: z.string().min(1).max(32),
      argv: z.array(z.string().max(1024)).max(32),
      cwd: path.optional(),
      timeoutMs: z.int().min(100).max(120000).optional(),
    })
    .strict(),
]);
export type StudioTool = z.infer<typeof studioToolSchema>;

export function describeTool(tool: StudioTool): string {
  if (tool.tool === "run")
    return [tool.executable, ...tool.argv.map((a) => JSON.stringify(a))].join(" ") + " · " + (tool.cwd ?? ".");
  return tool.tool + " · " + (tool.tool === "search" ? tool.query : tool.path);
}

// Reject ambiguous Windows device/stream aliases on every OS. The normalized
// spelling must remain the same when the tool is displayed and when it runs.
function checkedPath(raw: string) {
  let name: string;
  try {
    name = normalizeWorkspaceRelativePath(raw) || ".";
  } catch {
    throw Error("studio_tool_denied");
  }
  if (
    name !== raw ||
    /[:\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(raw) ||
    (raw !== "." && raw.split("/").some((p) => /[. ]$|~\d|^(?:nul|aux|con|prn|com\d|lpt\d)(?:\.|$)/i.test(p)))
  )
    throw Error("studio_tool_denied");
  if (isSecretWorkspacePath(name) || containsCredentialMaterial(name)) throw Error("studio_tool_sensitive");
  return name;
}

function safeContent(text: string) {
  // Handle quoted JSON assignments as well as the general credential rules.
  if (containsCredentialMaterial(text) || containsCredentialMaterial(text.replace(/["'](?=\s*:)/g, "")))
    throw Error("studio_tool_sensitive");
  return text;
}

function publicOutput(text: string, policy: WorkspacePathPolicy) {
  // Local workspace paths are not part of a remote model's namespace.
  return safeContent(text)
    .replaceAll(policy.canonicalRoot, ".")
    .replaceAll(homedir(), "~")
    .replace(/(^[+-]?|[\s"'=(\[])(?:[A-Za-z]:[\\/]|\\\\|\/(?![\/*>]))[^"'\s)]+/gm, "$1[local-path]");
}

function project(store: StudioStore, session: string) {
  const s = store.session(session);
  const { ws } = store.project(s.workspaceId);
  // Arena trials have their own execution host and protected evaluation files.
  if (
    store.db
      .query("SELECT 1 FROM arena_trials t JOIN sessions r ON r.id=t.room_id WHERE r.workspace_id=? LIMIT 1")
      .get(ws.id)
  )
    throw Error("studio_tool_denied");
  return { workspaceId: ws.id, policy: new WorkspacePathPolicy(ws.canonicalPath) };
}

function resolveEntry(policy: WorkspacePathPolicy, raw: string) {
  const { absolutePath } = policy.resolveExisting(checkedPath(raw));
  if (absolutePath !== join(policy.canonicalRoot, raw).normalize("NFC")) throw Error("studio_tool_changed");
  const stat = lstatSync(absolutePath, { bigint: true });
  if (!stat.isDirectory() && !(stat.isFile() && stat.nlink === 1n)) throw Error("studio_tool_denied");
  return { absolutePath, stat };
}

function read(policy: WorkspacePathPolicy, raw: string) {
  const { absolutePath, stat } = resolveEntry(policy, raw);
  if (!stat.isFile()) throw Error("studio_tool_denied");
  if (stat.size > 4n * 1024n * 1024n) throw Error("studio_tool_too_large");
  let result;
  if (nativeWorkspaceMutationSupported) result = policy.readText(raw, limit);
  else {
    // Portable, read-only path for Windows and Linux. Open just the checked
    // regular file and verify its identity against the path before and after
    // reading. No fallback to path-based writes or unsandboxed execution.
    const fd = openSync(absolutePath, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0));
    try {
      const verify = () => {
        const opened = fstatSync(fd, { bigint: true });
        const named = resolveEntry(policy, raw).stat;
        for (const f of [opened, named])
          if (
            !f.isFile() ||
            f.nlink !== 1n ||
            f.dev !== stat.dev ||
            f.ino !== stat.ino ||
            f.size !== stat.size ||
            f.ctimeNs !== stat.ctimeNs
          )
            throw Error("studio_tool_changed");
      };
      verify();
      const { bytes, byteSize, truncated, sha256 } = readStableDescriptor(fd, limit);
      verify();
      if (bytes.includes(0)) throw Error("studio_tool_denied");
      result = {
        path: raw,
        byteSize,
        truncated,
        sha256,
        text: new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: truncated }),
      };
    } finally {
      closeSync(fd);
    }
  }
  safeContent(result.text);
  return result;
}

function prepareWrite(policy: WorkspacePathPolicy, tool: Extract<StudioTool, { tool: "write" }>) {
  const resolved = policy.resolveMutationTarget(checkedPath(tool.path));
  if (!nativeWorkspaceMutationSupported) throw Error("studio_tool_platform");
  const old = existsSync(resolved.absolutePath) ? read(policy, tool.path) : null;
  if ((old?.sha256 ?? null) !== tool.expectedSha256) throw Error("studio_tool_changed");
  if (old?.truncated || Buffer.byteLength(tool.content) > limit) throw Error("studio_tool_too_large");
  if (tool.content.includes("\0") || (old && Buffer.byteLength(old.text) !== old.byteSize))
    throw Error("studio_tool_denied");
  if (old && publicOutput(old.text, policy) !== old.text) throw Error("studio_tool_denied");
  safeContent(tool.content);
  const { diff, diffTruncated } = boundedDiff(tool.path, old?.text ?? null, tool.content, false);
  if (diffTruncated) throw Error("studio_tool_too_large");
  safeContent(diff);
  return diff;
}

function prepareRun(policy: WorkspacePathPolicy, tool: Extract<StudioTool, { tool: "run" }>) {
  const { tool: _kind, ...input } = tool;
  checkedPath(input.cwd ?? ".");
  // Keep the host validator and sandbox. Limit this conversational surface
  // further to common project validation commands, never custom shell strings.
  const { executable, argv } = input;
  const checks = ["test", "check", "build", "lint", "typecheck", "type-check"];
  const [subcommand, name] = argv;
  const allowed = () => {
    switch (executable) {
      case "git":
        if (subcommand === "status")
          return argv.slice(1).every((a) => ["--short", "--branch", "--porcelain", "-s", "-b", "-sb"].includes(a));
        return (
          subcommand === "rev-parse" && ["HEAD", "--short HEAD", "--abbrev-ref HEAD"].includes(argv.slice(1).join(" "))
        );
      case "bun":
      case "npm":
        if (subcommand === "test") return argv.slice(1).every((a) => /^[a-zA-Z0-9_.][a-zA-Z0-9_./-]*$/.test(a));
        return subcommand === "run" && checks.includes(name) && argv.length === 2;
      case "cargo":
      case "go":
        return ["test", "check", "build"].includes(subcommand) && argv.length === 1;
      case "pytest":
      case "pwd":
      case "uname":
        return argv.length === 0;
      default:
        return false;
    }
  };
  if (!allowed()) throw Error("studio_tool_denied");
  const command = createCommandTools(policy)[0]!;
  if (command.validateInput?.(input).length) throw Error("studio_tool_denied");
  if (!nativeWorkspaceMutationSupported) throw Error("studio_tool_platform");
  return { command, input };
}

function failure(cause: unknown, signal?: AbortSignal): Error {
  const reason = cause instanceof Error ? cause.message : "";
  if (reason === "tool_execution_still_running") return Error("studio_tool_unresolved");
  if (signal?.aborted) return Error("studio_tool_cancelled");
  if (cause instanceof z.ZodError) return Error("studio_tool_invalid");
  if (/^studio_[a-z0-9_]+$/.test(reason)) return Error(reason);
  if (/timed_out/.test(reason)) return Error("studio_tool_timeout");
  if (/changed/i.test(reason)) return Error("studio_tool_changed");
  if (/symlink|denied|workspace_not_|workspace_path_|binary|non_utf8/.test(reason)) return Error("studio_tool_denied");
  if (/unavailable|ENOENT/.test(reason)) return Error("studio_tool_unavailable");
  return Error("studio_tool_failed");
}

/** Local user preview only. Never include an unapproved diff in the model prompt. */
export function previewStudioTool(store: StudioStore, session: string, tool: StudioTool): string {
  try {
    const parsed = studioToolSchema.parse(tool);
    const { policy } = project(store, session);
    if (parsed.tool === "write") return prepareWrite(policy, parsed);
    if (parsed.tool === "run") prepareRun(policy, parsed);
    if ("path" in parsed) checkedPath(parsed.path);
    return describeTool(parsed);
  } catch (e) {
    throw failure(e);
  }
}

async function names(
  policy: WorkspacePathPolicy,
  tool: Extract<StudioTool, { tool: "list" | "search" }>,
  ctx: ToolContext,
) {
  const search = tool.tool === "search";
  if (!search && !resolveEntry(policy, tool.path).stat.isDirectory()) throw Error("studio_tool_denied");
  const builtin = createReadOnlyBuiltins(policy).find((d) => d.name === (search ? "search_files" : "list_directory"))!;
  const output = (await builtin.execute!(tool, ctx)) as { entries?: string[]; matches?: string[]; truncated: boolean };
  let truncated = output.truncated;
  const paths: string[] = [];
  let bytes = 0;
  for (const name of output.matches ?? output.entries ?? []) {
    ctx.signal.throwIfAborted();
    try {
      resolveEntry(policy, name);
    } catch {
      truncated = true;
      continue;
    }
    bytes += Buffer.byteLength(name) + 3;
    if (bytes > limit || paths.length === 200) {
      truncated = true;
      break;
    }
    paths.push(name);
  }
  return { [search ? "matches" : "entries"]: paths, truncated };
}

/** Called only for the exact request the user confirmed. Rebind the workspace
 * after queuing and repeat all mutable preconditions before any side effect. */
export async function runStudioTool(
  store: StudioStore,
  session: string,
  tool: StudioTool,
  signal: AbortSignal,
  stepId: string = crypto.randomUUID(),
): Promise<string> {
  try {
    signal.throwIfAborted();
    const parsed = studioToolSchema.parse(tool);
    const { workspaceId } = project(store, session);
    const id = "studio:" + parsed.tool + ":" + stepId;
    const ctx: ToolContext = {
      workspaceId,
      sessionId: session,
      taskId: id,
      turnId: id,
      callId: id,
      agentId: "studio",
      mode: "single_agent",
      phase: "executing",
      signal,
    };
    const lease =
      parsed.tool === "write" || parsed.tool === "run"
        ? await store.leases.acquireQueued(workspaceId, id, {
            signal,
            onWaiting() {
              // A previous host may have left a command running. Never drop its lease on restart.
              if (store.leases.foreignWriter(workspaceId)?.taskId.startsWith("studio:run:"))
                throw Error("studio_tool_unresolved");
            },
          })
        : undefined;
    try {
      signal.throwIfAborted();
      assertToolExecutionQuiescent(ctx);
      const { policy, workspaceId: current } = project(store, session);
      if (current !== workspaceId) throw Error("studio_tool_changed");
      let output: unknown;
      switch (parsed.tool) {
        case "write": {
          prepareWrite(policy, parsed);
          const { existed, relativePath, ...result } = policy.writeText(parsed.path, parsed.content, {
            signal,
            expectedSha256: parsed.expectedSha256,
          });
          output = {
            action: existed ? "overwritten" : "created",
            path: relativePath,
            ...result,
            diff: publicOutput(result.diff, policy),
          };
          break;
        }
        case "run": {
          const { command, input } = prepareRun(policy, parsed);
          const result = (await command.execute!(input, ctx)) as StructuredCommandResult;
          output = {
            exitCode: result.exitCode,
            stdout: publicOutput(result.stdout, policy),
            stderr: publicOutput(result.stderr, policy),
            truncated: result.stdoutTruncated || result.stderrTruncated,
            durationMs: result.durationMs,
          };
          break;
        }
        case "read": {
          const result = read(policy, parsed.path);
          const text = publicOutput(result.text, policy);
          output = { ...result, text, redacted: text !== result.text };
          break;
        }
        default:
          output = await names(policy, parsed, ctx);
      }
      signal.throwIfAborted();
      store.session(session);
      return JSON.stringify(output);
    } finally {
      if (lease) store.leases.release(lease.id);
    }
  } catch (e) {
    throw failure(e, signal);
  }
}
