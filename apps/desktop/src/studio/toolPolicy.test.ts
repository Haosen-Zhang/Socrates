import { describe, expect, test } from "bun:test";
import {
  isReadOnlyStudioTool,
  isToolsEnabled,
  resolveDraftToolPolicy,
  shouldAutoApproveStudioTool,
  stepApprovalKey,
  WindowToolGrants,
} from "./toolPolicy";

describe("Studio tool approval policy", () => {
  test("classifies read-only tools strictly and keeps write/run mutating", () => {
    expect(isReadOnlyStudioTool("read")).toBe(true);
    expect(isReadOnlyStudioTool("list")).toBe(true);
    expect(isReadOnlyStudioTool("search")).toBe(true);
    expect(isReadOnlyStudioTool("write")).toBe(false);
    expect(isReadOnlyStudioTool("run")).toBe(false);
  });

  test("auto_read only approves pending read/list/search steps and never write/run", () => {
    expect(shouldAutoApproveStudioTool("auto_read", { tool: "read", status: "pending" })).toBe(true);
    expect(shouldAutoApproveStudioTool("auto_read", { tool: "list", status: "pending" })).toBe(true);
    expect(shouldAutoApproveStudioTool("auto_read", { tool: "search", status: "pending" })).toBe(true);
    expect(shouldAutoApproveStudioTool("auto_read", { tool: "write", status: "pending" })).toBe(false);
    expect(shouldAutoApproveStudioTool("auto_read", { tool: "run", status: "pending" })).toBe(false);
    expect(shouldAutoApproveStudioTool("auto_read", { tool: "read", status: "running" })).toBe(false);
    expect(shouldAutoApproveStudioTool("auto_read", { tool: "read", status: "done" })).toBe(false);
  });

  test("auto approves all pending steps, while ask and off never auto-approve", () => {
    for (const tool of ["read", "list", "search", "write", "run"] as const) {
      expect(shouldAutoApproveStudioTool("auto", { tool, status: "pending" })).toBe(true);
      expect(shouldAutoApproveStudioTool("ask", { tool, status: "pending" })).toBe(false);
      expect(shouldAutoApproveStudioTool("off", { tool, status: "pending" })).toBe(false);
    }
    expect(shouldAutoApproveStudioTool("auto", { tool: "write", status: "denied" })).toBe(false);
  });

  test("resolves legacy boolean workspaceTools drafts without losing explicit policy", () => {
    expect(resolveDraftToolPolicy({ workspaceTools: false })).toBe("off");
    expect(resolveDraftToolPolicy({ workspaceTools: true })).toBe("ask");
    expect(resolveDraftToolPolicy({ workspaceTools: true, toolPolicy: "auto_read" })).toBe("auto_read");
    expect(resolveDraftToolPolicy({ workspaceTools: true, toolPolicy: "auto" })).toBe("auto");
    expect(isToolsEnabled("off")).toBe(false);
    expect(isToolsEnabled("ask")).toBe(true);
    expect(isToolsEnabled("auto_read")).toBe(true);
    expect(isToolsEnabled("auto")).toBe(true);
    expect(stepApprovalKey("t1", 2, "s3")).toBe("t1:2:s3");
  });
});

test("opening a second window, session or new task cannot inherit tool approvals", () => {
  const a = new WindowToolGrants();
  const b = new WindowToolGrants();
  const first = { session: "project-chat", id: "first" };
  const second = { ...first, id: "next" };
  a.set(first, "auto");
  expect(a.policy(first)).toBe("auto");
  expect(b.policy(first)).toBe("ask");
  expect(a.policy({ ...first, session: "other" })).toBe("ask");
  expect(a.policy(second)).toBe("ask");
  a.set(second, "auto_read");
  expect(a.policy(first)).toBe("ask");
  expect(shouldAutoApproveStudioTool(a.policy(second), { tool: "write", status: "pending" })).toBeFalse();
  a.set(second, "off");
  expect(a.policy(second)).toBe("ask");
});
