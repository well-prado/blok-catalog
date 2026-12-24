// freshdesk/update-ticket@1: Changes a ticket's status, priority, tags or agent.
import { call, type Ctx, STATUS, PRIORITY, ticketOf } from "../lib/client.ts";

type Input = {
  ticketId: string;
  status?: "open" | "pending" | "resolved" | "closed";
  priority?: "low" | "medium" | "high" | "urgent";
  tags?: string[];
  agentId?: number;
  customFields?: Record<string, unknown>;
};
type Output = {
  ticket: { id: string; subject: string; status: "open" | "pending" | "resolved" | "closed" | "other"; priority: "low" | "medium" | "high" | "urgent"; requesterId: string; updatedAt: string };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PUT", `/api/v2/tickets/${encodeURIComponent(input.ticketId)}`, {
    json: { status: input.status && STATUS[input.status], priority: input.priority && PRIORITY[input.priority], tags: input.tags, responder_id: input.agentId, custom_fields: input.customFields },
  });
  return { ticket: ticketOf(data) };
}
