// zendesk/get-ticket@1: Reads a ticket.
import { call, type Ctx, ticketOf, ticketPath } from "../lib/client.ts";

type Input = { ticketId: number };
type Output = {
  ticketId: number;
  subject: string;
  description: string;
  status: string;
  priority: string | null;
  type: string | null;
  requesterId: number;
  assigneeId: number | null;
  groupId: number | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  url: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `${ticketPath(input.ticketId)}.json`);
  return ticketOf(ctx, data.ticket);
}
