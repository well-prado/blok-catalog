// zammad/update-ticket@1: Changes a ticket's state, priority, group, owner or title. Repeating it writes the same
// values again.
import { call, type Ctx, ticketOf } from "../lib/client.ts";

type Input = {
  ticketId: number;
  title?: string;
  group?: string;
  state?: string;
  priority?: string;
  owner?: string;
  pendingUntil?: string;
};
type Output = {
  id: number;
  number: string;
  title: string;
  stateId: number;
  priorityId: number;
  customerId: number;
  ownerId: number;
  updatedAt: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { ticketId, pendingUntil, ...rest } = input;
  const { data } = await call(ctx, "PUT", `/api/v1/tickets/${ticketId}`, { json: { ...rest, pending_time: pendingUntil } });
  return ticketOf(data);
}
