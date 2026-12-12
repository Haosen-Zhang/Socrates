import type { WorkspaceRecord } from "@socrates/core";
import type { WorkContext } from "./workNavigation";

export type WorkSurface = "studio" | WorkContext;
export type Project = Pick<WorkspaceRecord, "id" | "archived">;

// Keep the scene selection separate from the room's execution workspace.
export function studioProject(
  projects: readonly Project[],
  selection: string | null,
  roomProject: string | null,
  active: string | null,
) {
  const available = projects.filter((project) => !project.archived);
  for (const id of [selection, roomProject, active]) {
    if (available.some((project) => project.id === id)) return id;
  }
  return available[0]?.id ?? null;
}

export function recall(key: string) {
  try {
    return localStorage.getItem(key) ?? sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable in a webview. Navigation still works in memory.
  }
}

export function restoredScene(rows: readonly { id: string }[], saved: string | null) {
  return rows.find((row) => row.id === saved)?.id ?? rows[0]?.id ?? "";
}
