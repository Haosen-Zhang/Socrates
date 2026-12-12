import type { ConversationSession, RoomMention } from "@socrates/core";

type RoomPolicy = Pick<ConversationSession, "kind" | "collaboration">;

// Old jobs retain the snapshot under which they were authorized. Never silently
// convert a paused team, a discussion, or an adaptive run into a direct call.
export function isDirectPolicy(policy: RoomPolicy["collaboration"]) {
  return policy.strategy === "single" && !policy.discussion.enabled;
}

export function isLegacyWorkRoom(room: RoomPolicy) {
  return room.kind === "cowork" && !isDirectPolicy(room.collaboration);
}

export function canRunVariant(variant: { squadId?: string } & Pick<RoomPolicy,"collaboration">) {
  return !variant.squadId && isDirectPolicy(variant.collaboration);
}

export function canAddressRoom(room: RoomPolicy, mentions: RoomMention[]) {
  if (room.kind === "chat") return true;
  if (isLegacyWorkRoom(room)) return false;
  const members = new Set<string>();
  for (const mention of mentions) {
    if (mention.type === "agent") members.add(mention.agentId);
    else if (mention.type !== "file") return false;
  }
  return members.size <= 1;
}
