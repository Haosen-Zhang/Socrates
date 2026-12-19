import type { StudioConnection } from "@socrates/core";
import { create } from "zustand";
import type { Request } from "./model";

type ConnectionsState = {
  connections: StudioConnection[];
  probed: boolean;
  probing: boolean;
  error: string;
  probeAll: (sessionId: string, request: Request, force?: boolean) => Promise<StudioConnection[]>;
  reset: () => void;
};

let inflight: Promise<StudioConnection[]> | null = null;

export const useStudioConnections = create<ConnectionsState>((set, get) => ({
  connections: [],
  probed: false,
  probing: false,
  error: "",
  probeAll: async (sessionId, request, force = false) => {
    const state = get();
    if (!force && state.probed && state.connections.length > 0) return state.connections;
    if (inflight) return inflight;
    set({ probing: true, error: "" });
    inflight = Promise.all(
      (["codex", "antigravity"] as const).map((runtime) => request<StudioConnection>(sessionId + "/probe", { runtime })),
    )
      .then((rows) => {
        set({ connections: rows, probed: true, probing: false, error: "" });
        return rows;
      })
      .catch((cause) => {
        const message = cause instanceof Error ? cause.message : String(cause);
        set({ probing: false, error: message });
        throw cause;
      })
      .finally(() => {
        inflight = null;
      });
    return inflight;
  },
  reset: () => {
    inflight = null;
    set({ connections: [], probed: false, probing: false, error: "" });
  },
}));
