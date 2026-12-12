import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { GatewayInvocationContext, StudioQuota, StudioQuotaWindow } from "@socrates/core";
import { z } from "zod";
import { subprocessEnv } from "./programs";

const hour = 60,
  week = 7 * 24 * hour;
const label = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[^\p{Cc}\p{Cf}]+$/u);
const percent = z.number().min(0).max(100);
const fraction = z.number().min(0).max(1);
const windowSchema = z.object({
  usedPercent: percent,
  windowDurationMins: z.int().positive().max(525600),
  resetsAt: z.number().nullish(),
});
const snapshotSchema = z.object({
  limitName: label.nullish(),
  normalModelSlug: label.nullish(),
  limitId: label.nullish(),
  planType: z
    .string()
    .regex(/^[a-z0-9_]{1,40}$/i)
    .nullish(),
  primary: z.unknown().optional(),
  secondary: z.unknown().optional(),
});
const reset = (ms: number) => (Number.isFinite(ms) && ms > 0 && ms < 8640000000000000 ? ms : undefined);
const rounded = (number: number) => Math.round(number * 100) / 100;
export function unavailable(source: StudioQuota["source"], reason: StudioQuota["unavailable"]): StudioQuota {
  return { source, checkedAt: Date.now(), windows: [], unavailable: reason };
}

// Codex app-server v2. Prefer its multi-bucket view over the legacy duplicate.
// Project only named, validated fields. The raw payload can contain account details.
export function codexQuota(result: unknown, accountPlan?: unknown): StudioQuota {
  const parsed = z
    .object({
      rateLimits: z.unknown().optional(),
      rateLimitsByLimitId: z.record(z.string(), z.unknown()).nullish(),
    })
    .safeParse(result);
  if (!parsed.success) return unavailable("codex", "failed");
  const { rateLimits, rateLimitsByLimitId } = parsed.data;
  const buckets = Object.entries(rateLimitsByLimitId ?? {}).slice(0, 32);
  if (!buckets.length) buckets.push(["codex", rateLimits]);
  const windows: StudioQuotaWindow[] = [];
  let plan = typeof accountPlan === "string" && /^[a-z0-9_]{1,40}$/i.test(accountPlan) ? accountPlan : undefined;
  for (const [key, obj] of buckets) {
    const snapshot = snapshotSchema.safeParse(obj);
    if (!snapshot.success) continue;
    const { limitName, limitId, normalModelSlug, primary, secondary, planType } = snapshot.data;
    plan ??= planType ?? undefined;
    const group = limitName ?? (key === "codex" ? "Codex" : (limitId ?? label.safeParse(key).data ?? "Codex"));
    for (const field of [primary, secondary]) {
      const window = windowSchema.safeParse(field);
      if (!window.success) continue;
      const { windowDurationMins, usedPercent, resetsAt } = window.data;
      windows.push({
        group,
        model: normalModelSlug ?? undefined,
        minutes: windowDurationMins,
        remaining: rounded(100 - usedPercent),
        resetsAt: reset((resetsAt ?? 0) * 1000),
      });
    }
  }
  return windows.length ? { source: "codex", plan, checkedAt: Date.now(), windows } : unavailable("codex", "failed");
}

// "agy usage --json" ≥ 1.5.22. Keep grouped allowances separate, especially
// Gemini and the shared Claude/GPT bucket. Never inspect an OAuth token file.
export function agyQuota(value: unknown, legacyZeros = false): StudioQuota {
  const bucket = z.object({
    window: z.enum(["weekly", "5h"]),
    remaining_fraction: fraction,
    reset_time: z.string().nullish(),
  });
  const groupSchema = z.object({ name: label.nullish(), buckets: z.array(z.unknown()).max(64).nullish() });
  const parsed = z
    .object({
      status: z.literal("SUCCESS"),
      command: z.object({
        name: z.literal("usage"),
        data: z.object({
          groups: z.array(z.unknown()).max(32),
        }),
      }),
    })
    .safeParse(value);
  if (!parsed.success) return unavailable("agy", "failed");
  const windows: StudioQuotaWindow[] = [];
  for (const candidate of parsed.data.command.data.groups) {
    const group = groupSchema.safeParse(candidate);
    if (!group.success) continue;
    for (const untrusted of group.data.buckets ?? []) {
      const item = bucket.safeParse(untrusted);
      if (!item.success) continue;
      const { window, remaining_fraction, reset_time } = item.data;
      // Before 1.5.28 an unknown bucket could be serialized as a zero.
      if (legacyZeros && remaining_fraction === 0) continue;
      windows.push({
        group: group.data.name ?? "Antigravity",
        minutes: window === "5h" ? 5 * hour : week,
        remaining: rounded(remaining_fraction * 100),
        resetsAt: reset(Date.parse(reset_time ?? "")),
      });
    }
  }
  return windows.length
    ? { source: "agy", checkedAt: Date.now(), windows }
    : unavailable("agy", legacyZeros ? "update" : "failed");
}

const execute = promisify(execFile);
export async function readAgyQuota(
  file: string,
  cwd: string,
  run = async (args: string[]) => {
    const process = execute(file, args, {
      cwd,
      env: subprocessEnv(),
      windowsHide: true,
      shell: false,
      timeout: 8000,
      killSignal: "SIGKILL",
      maxBuffer: 128 * 1024,
      encoding: "utf8",
    });
    process.child.stdin?.end();
    return (await process).stdout;
  },
): Promise<StudioQuota> {
  // Older versions may treat an unknown subcommand as a prompt.
  const version = (await run(["--version"]))
    .trim()
    .match(/^(?:(?:agy|antigravity(?: cli)?)\s+(?:version\s+)?)?v?(\d+)\.(\d+)\.(\d+)(?:\s|$)/i);
  if (!version) return unavailable("agy", "update");
  const major = Number(version[1]),
    minor = Number(version[2]),
    patch = Number(version[3]);
  if (
    ![major, minor, patch].every(Number.isSafeInteger) ||
    major < 1 ||
    (major === 1 && (minor < 5 || (minor === 5 && patch < 22)))
  )
    return unavailable("agy", "update");
  return agyQuota(JSON.parse(await run(["usage", "--json"])), major === 1 && minor === 5 && patch < 28);
}

// Native APIs don't guarantee subscription windows. Cache only explicit
// windowed response headers, scoped to the frozen room/member/model binding.
type Scope = Pick<GatewayInvocationContext, "roomId" | "agentId" | "providerConnectionId" | "runProfileVersion">;
const scopeKey = (scope: Scope, model: string) =>
  JSON.stringify([scope.roomId, scope.agentId, scope.providerConnectionId, scope.runProfileVersion, model]);
const snapshots = new Map<string, StudioQuota>();
export function recordQuotaHeaders(scope: Scope, model: string, headers?: Record<string, string>) {
  const windows: StudioQuotaWindow[] = [];
  for (const [suffix, minutes] of [
    ["5h", 5 * hour],
    ["7d", week],
  ] as const) {
    const prefix = "anthropic-ratelimit-unified-" + suffix + "-";
    const raw = headers?.[prefix + "utilization"];
    if (typeof raw !== "string" || !/^(?:0|1)(?:\.\d+)?$/.test(raw.trim())) continue;
    const parsed = fraction.safeParse(Number(raw));
    if (!parsed.success) continue;
    windows.push({
      group: model,
      model,
      minutes,
      remaining: rounded((1 - parsed.data) * 100),
      resetsAt: reset(Number(headers?.[prefix + "reset"]) * 1000),
    });
  }
  const key = scopeKey(scope, model);
  snapshots.delete(key);
  if (!windows.length) return;
  if (snapshots.size >= 128) snapshots.delete(snapshots.keys().next().value!);
  snapshots.set(key, { source: "headers", checkedAt: Date.now(), windows });
}
export function nativeQuota(scope: Scope, model: string) {
  return snapshots.get(scopeKey(scope, model));
}
