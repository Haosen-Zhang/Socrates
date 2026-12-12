import { describe, expect, test } from "bun:test";
import { tr } from "../i18n";
import { initialRoomNavigation, navigateRoom, switchRoomMode } from "../roomNavigation";
import { roomStatusKey } from "../taskSurface";
import { restoredScene, studioProject } from "../work/workbench";

describe("Work landing page and scoped scene history", () => {
  const projects = [
    { id: "archived", archived: true },
    { id: "first", archived: false },
    { id: "second", archived: false },
  ];
  test("first launch opens Work without changing either mode's room ownership", () => {
    const initial = initialRoomNavigation();
    expect(initial.mode).toBe("cowork");
    const work = navigateRoom(initial, "cowork", "paused-room");
    const chat = navigateRoom(work, "chat", "discussion");
    expect(switchRoomMode(chat, "cowork").selected).toEqual({ chat: "discussion", cowork: "paused-room" });
    expect(initial.selected).toEqual({ chat: null, cowork: null });
  });
  test("a chosen scene project wins over an unrelated room and archived projects are unavailable", () => {
    expect(studioProject(projects, "second", "first", null)).toBe("second");
    expect(studioProject(projects, "gone", "second", "first")).toBe("second");
    expect(studioProject(projects, "archived", null, "second")).toBe("second");
    expect(studioProject(projects, null, null, null)).toBe("first");
    expect(studioProject(projects.slice(0, 1), null, "archived", "archived")).toBeNull();
  });
  test("restore only accepts a scene in the returned project list", () => {
    const rows = [{ id: "recent" }, { id: "chosen" }];
    expect(restoredScene(rows, "chosen")).toBe("chosen");
    expect(restoredScene(rows, "different-project")).toBe("recent");
    expect(restoredScene([], "chosen")).toBe("");
  });
});

describe("room and sidebar state", () => {
  const view = {
    adaptiveStatus: null,
    commandExecutionKind: null,
    agentRunning: false,
    agentError: null,
    multiRunning: false,
    multiError: null,
    pendingApprovals: [],
    currentMultiTask: { state: "paused" as const },
  };
  test("paused tasks do not fall through to running when collapsed, active or restored", () => {
    expect(roomStatusKey("paused", true)).toBe("task_status_paused");
    expect(roomStatusKey("executing", true, view)).toBe("task_status_paused");
    expect(roomStatusKey("executing", false, { ...view, commandExecutionKind: "team" })).toBe("task_status_paused");
    expect(roomStatusKey("executing", true, { ...view, commandExecutionKind: "direct", agentRunning: true })).toBe(
      "task_status_running",
    );
    expect(roomStatusKey("executing", true, { ...view, adaptiveStatus: "paused_budget" })).toBe(
      "route_status_paused_budget",
    );
  });
  test("approval, interruption and unknown phases are distinct", () => {
    expect(roomStatusKey("awaiting_plan_approval", true)).toBe("task_status_awaiting_confirmation");
    expect(roomStatusKey("awaiting_tool_approval", true)).toBe("task_status_awaiting_confirmation");
    expect(roomStatusKey("interrupted", false)).toBe("task_status_paused");
    expect(roomStatusKey("something-new", true)).toBe("work_state_unknown");
  });
  test("the file browser explains the platform requirement without exposing an internal code", () => {
    for (const lang of ["en", "zh-CN", "zh-TW"] as const) {
      expect(tr(lang, "workspace_mutation_platform_unsupported")).toContain("macOS");
    }
  });
  test("a blocked workspace removal explains paused work in each locale", () => {
    const code = "workspace_has_active_session";
    expect(tr("zh-CN", code)).toContain("已暂停");
    expect(tr("zh-TW", code)).toContain("已暫停");
    expect(tr("en", code)).toContain("paused");
  });
});
