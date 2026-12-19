import type { StudioToolStep } from "@socrates/core";
import { create } from "zustand";
import type { Draft } from "./model";

export type StudioToolPolicy = "off" | "ask" | "auto_read" | "auto";

const TOOL_POLICY_KEY = "socrates.studio.toolPolicy.v1";
const CONFIRM_SEND_KEY = "socrates.studio.confirmBeforeSend.v1";
const VALID_POLICIES: readonly StudioToolPolicy[] = ["off", "ask", "auto_read", "auto"];

export function isReadOnlyStudioTool(tool: StudioToolStep["tool"]): boolean {
  return tool === "read" || tool === "list" || tool === "search";
}

export function isToolsEnabled(policy: StudioToolPolicy): boolean {
  return policy !== "off";
}

export function shouldAutoApproveStudioTool(
  policy: StudioToolPolicy,
  step: Pick<StudioToolStep, "tool" | "status">,
): boolean {
  if (step.status !== "pending") return false;
  if (policy === "auto") return true;
  if (policy === "auto_read") return isReadOnlyStudioTool(step.tool);
  return false;
}

export function stepApprovalKey(taskId: string, epoch: number, stepId: string): string {
  return `${taskId}:${epoch}:${stepId}`;
}

export function resolveDraftToolPolicy(draft: Pick<Draft, "workspaceTools" | "toolPolicy">): StudioToolPolicy {
  if (draft.toolPolicy && VALID_POLICIES.includes(draft.toolPolicy)) return draft.toolPolicy;
  return draft.workspaceTools ? "ask" : "off";
}

function readStoredPolicy(): StudioToolPolicy {
  try {
    const raw = localStorage.getItem(TOOL_POLICY_KEY);
    if (raw && (VALID_POLICIES as readonly string[]).includes(raw)) return raw as StudioToolPolicy;
  } catch {
    // Ignore storage failures in restricted contexts.
  }
  return "off";
}

function readConfirmBeforeSend(): boolean {
  try {
    return localStorage.getItem(CONFIRM_SEND_KEY) === "true";
  } catch {
    return false;
  }
}

export const useStudioPreferences = create<{
  defaultToolPolicy: StudioToolPolicy;
  confirmBeforeSend: boolean;
  setDefaultToolPolicy: (policy: StudioToolPolicy) => void;
  setConfirmBeforeSend: (enabled: boolean) => void;
}>((set) => ({
  defaultToolPolicy: readStoredPolicy(),
  confirmBeforeSend: readConfirmBeforeSend(),
  setDefaultToolPolicy: (policy) => {
    try {
      localStorage.setItem(TOOL_POLICY_KEY, policy);
    } catch {
      // Ignore storage failures.
    }
    set({ defaultToolPolicy: policy });
  },
  setConfirmBeforeSend: (enabled) => {
    try {
      localStorage.setItem(CONFIRM_SEND_KEY, enabled ? "true" : "false");
    } catch {
      // Ignore storage failures.
    }
    set({ confirmBeforeSend: enabled });
  },
}));
