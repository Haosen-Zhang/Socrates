import type { ConversationSession } from "@socrates/core";
import { useStore } from "./store";
import { roomStatusKey } from "./taskSurface";

// Only subscribe to the label. Streaming tokens and unrelated rooms do not re-render the sidebar.
export function useRoomStatus(session?: ConversationSession) {
  return useStore((state) => {
    if (!session) return "task_status_idle";
    const view = state.currentSessionId === session.id ? state : state.roomProjections[session.id];
    return roomStatusKey(session.status, session.collaboration.strategy === "team", view);
  });
}
