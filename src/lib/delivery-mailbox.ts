import { createHash } from "node:crypto";
import { activeChatStatuses } from "./delivery-chat";

type Assignment = {
  id: string;
  studentId: string | null;
  matchedAt: Date | null;
};

type ChatOrder = Assignment & {
  status: string;
  isRelay: boolean;
  privacyScrubbedAt: Date | null;
  legs: (Assignment & { legNumber: number; status: string })[];
};

// Scope both the conversation and its unread count to the current handoff.
export function deliveryMailbox(order: ChatOrder) {
  if (order.privacyScrubbedAt || !activeChatStatuses.includes(order.status)) return null;
  const assignment = order.isRelay
    ? order.legs
        .filter((leg) => leg.studentId && activeChatStatuses.includes(leg.status))
        .sort((a, b) => b.legNumber - a.legNumber)[0]
    : order;
  if (!assignment?.studentId) return null;
  const courier = assignment.studentId;
  const thread = createHash("sha256")
    .update(JSON.stringify([order.id, assignment.id, courier, assignment.matchedAt]))
    .digest("hex");
  const scope = { userId: courier, orderId: order.id, id: { startsWith: thread + "-" } };
  return { thread, courier, scope };
}
