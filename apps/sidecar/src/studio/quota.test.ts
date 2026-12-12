import { expect, test } from "bun:test";
import { join } from "node:path";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { readExternalQuota, probe } from "./external";
import { agyQuota, codexQuota, nativeQuota, readAgyQuota, recordQuotaHeaders } from "./quota";

test("the ordinary probe does not read limits and explicit Codex reads never create a thread or sample", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "studio-quota-"));
  try {
    const log = join(cwd, "calls");
    const launch = {
      cwd,
      file: process.execPath,
      args: [join(import.meta.dir, "fixtures/agent.mjs"), "codex", "ok", log],
    };
    expect((await probe("codex", launch)).status).toBe("ready");
    expect(readFileSync(log, "utf8")).not.toContain("rateLimits/read");
    const result = await readExternalQuota("codex", launch);
    expect(result.plan).toBe("plus");
    expect(result.windows.map((x) => x.remaining)).toEqual([74, 58]);
    expect(result.windows[0].resetsAt).toBeGreaterThan(Date.now());
    expect(JSON.stringify(result)).not.toContain("fixture-only");
    const calls = readFileSync(log, "utf8");
    expect(calls).toContain("account/rateLimits/read");
    expect(calls).not.toContain("thread/start");
    expect(calls).not.toContain("turn/start");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
test("Codex supports actual durations, model buckets and weekly-only accounts without duplicating the legacy view", () => {
  const weekly = { usedPercent: 80, windowDurationMins: 10080, resetsAt: 1900000000 };
  const rates = codexQuota({
    rateLimits: { primary: weekly },
    rateLimitsByLimitId: {
      codex: { planType: "pro", primary: weekly, secondary: null },
      special: {
        normalModelSlug: "small-model",
        primary: { usedPercent: 0, windowDurationMins: 120 },
        secondary: { usedPercent: -6, windowDurationMins: 300 },
      },
    },
  });
  expect(rates.plan).toBe("pro");
  expect(rates.windows).toHaveLength(2);
  expect(rates.windows[0]).toMatchObject({ remaining: 20, minutes: 10080, resetsAt: 1900000000000 });
  expect(rates.windows[1]).toMatchObject({ remaining: 100, minutes: 120, model: "small-model" });
  expect(codexQuota({ rateLimits: { secondary: weekly } }).windows[0]?.remaining).toBe(20);
  expect(codexQuota({ rateLimits: { primary: { ...weekly, windowDurationMins: null } } }).windows).toEqual([]);
});
const groups = [
  null,
  { name: "Shared pool", buckets: null },
  {
    name: "Gemini Models",
    buckets: [
      { window: "5h", remaining_fraction: 0, reset_time: "1970-01-01T00:00:00Z" },
      { window: "weekly", remaining_fraction: 0.496, reset_time: "2031-05-11T20:30:00Z" },
    ],
  },
  {
    name: "Claude and GPT models",
    buckets: [
      { window: "weekly", remaining_fraction: 1, reset_time: null },
      { window: "5h", remaining_fraction: 0.88 },
      { window: "weekly", remaining_amount: 0 },
      { window: "weekly", remaining_fraction: null },
      { window: "5h", remaining_fraction: -1 },
    ],
  },
];
const usage = { status: "SUCCESS", command: { name: "usage", data: { groups } } };
test("Antigravity keeps separate Gemini and Claude/GPT allowances, unknown values never become zero", async () => {
  const calls: string[][] = [];
  const result = await readAgyQuota("unused", ".", async (args) => {
    calls.push(args);
    return args[0] === "--version" ? "agy version 1.5.28" : JSON.stringify(usage);
  });
  expect(calls).toEqual([["--version"], ["usage", "--json"]]);
  expect(result.windows.map((w) => [w.minutes, w.remaining])).toEqual([
    [300, 0],
    [10080, 49.6],
    [10080, 100],
    [300, 88],
  ]);
  expect(result.windows[0].resetsAt).toBeUndefined();
  expect(result.windows[1].resetsAt).toBe(Date.parse("2031-05-11T20:30:00Z"));
  expect(result.windows[2].resetsAt).toBeUndefined();
  expect(result.windows[3].group).toBe("Claude and GPT models");
  expect(agyQuota({ ...usage, status: "FAILED" }).windows).toEqual([]);
  const legacy = await readAgyQuota("unused", ".", async ([command]) =>
    command === "--version" ? "agy 1.5.22" : JSON.stringify(usage),
  );
  expect(legacy.windows.map((w) => w.remaining)).toEqual([49.6, 100, 88]);
});
test("older and unrecognized agy versions cannot interpret usage as a user message", async () => {
  for (const version of ["1.5.21", "", "1.5.22-beta", "Error 1.5.28"]) {
    const calls: string[][] = [];
    const result = await readAgyQuota("unused", ".", async (args) => {
      calls.push(args);
      return version;
    });
    expect(result.unavailable).toBe("update");
    expect(calls).toEqual([["--version"]]);
  }
});
test("Native uses only provider utilization headers and scopes the cache to the same frozen member", () => {
  const scope = { roomId: "quota-room", agentId: "a", providerConnectionId: "p", runProfileVersion: "1" };
  recordQuotaHeaders(scope, "claude", {
    authorization: "not-for-the-renderer",
    "anthropic-ratelimit-unified-5h-utilization": "0.415",
    "anthropic-ratelimit-unified-7d-utilization": "0.03",
    "anthropic-ratelimit-unified-7d-reset": "1900000000",
  });
  const snapshot = nativeQuota(scope, "claude")!;
  expect(snapshot.windows.map((w) => w.remaining)).toEqual([58.5, 97]);
  expect(snapshot.windows[1].resetsAt).toBe(1900000000000);
  expect(JSON.stringify(snapshot)).not.toContain("not-for-the-renderer");
  for (const key of Object.keys(scope)) expect(nativeQuota({ ...scope, [key]: "other" }, "claude")).toBeUndefined();
  expect(nativeQuota(scope, "another")).toBeUndefined();
  recordQuotaHeaders(scope, "claude", {
    "anthropic-ratelimit-unified-5h-utilization": "",
    "x-ratelimit-remaining-requests": "0",
  });
  expect(nativeQuota(scope, "claude")).toBeUndefined();
});
