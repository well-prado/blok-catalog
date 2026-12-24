// zammad/get-ticket@1: Reads a ticket and its messages.
import { call, type Ctx, ticketOf } from "../lib/client.ts";

type Input = { ticketId: number };
type Output = {
  ticket: { id: number; number: string; title: string; stateId: number; priorityId: number; customerId: number; ownerId: number; updatedAt: string };
  messages: { id: number; from: string; sender: string; kind: string; body: string; contentType: string; internal: boolean; createdAt: string }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/api/v1/tickets/${input.ticketId}`);
  const { data: articles } = await call(ctx, "GET", `/api/v1/ticket_articles/by_ticket/${input.ticketId}`);
  const messages = articles.map((x: any) => ({
    id: x.id, from: x.from ?? "", sender: x.sender ?? "", kind: x.type ?? "", body: x.body ?? "", contentType: x.content_type ?? "text/plain", internal: x.internal === true, createdAt: x.created_at,
  }));
  return { ticket: ticketOf(data), messages };
}
