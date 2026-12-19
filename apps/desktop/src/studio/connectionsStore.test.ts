import { beforeEach, describe, expect, test } from "bun:test";
import { useStudioConnections } from "./connectionsStore";
import type { Request } from "./model";

describe("useStudioConnections", () => {
  beforeEach(() => {
    useStudioConnections.getState().reset();
  });

  test("caches probed connections across consumers and deduplicates concurrent probes", async () => {
    let calls = 0;
    const request: Request = async <T>(_path: string, body?: unknown) => {
      calls += 1;
      const runtime = (body as { runtime: "codex" | "antigravity" }).runtime;
      return { runtime, status: "ready", funding: "subscription", models: [{ id: runtime + "-1", efforts: [] }] } as T;
    };

    const [a, b] = await Promise.all([
      useStudioConnections.getState().probeAll("s1", request),
      useStudioConnections.getState().probeAll("s1", request),
    ]);
    expect(calls).toBe(2);
    expect(a).toHaveLength(2);
    expect(b).toEqual(a);

    // Subsequent non-forced probe reuses cached connections without hitting sidecar again.
    const cached = await useStudioConnections.getState().probeAll("s1", request);
    expect(calls).toBe(2);
    expect(cached).toEqual(a);

    // Forced refresh re-probes cleanly.
    await useStudioConnections.getState().probeAll("s1", request, true);
    expect(calls).toBe(4);
  });
});
