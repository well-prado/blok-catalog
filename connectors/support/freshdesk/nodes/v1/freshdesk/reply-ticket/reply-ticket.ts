// freshdesk/reply-ticket@1: Answers a ticket: the requester gets the e-mail.
// Freshdesk takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx } from "../lib/client.ts";

type Input = { ticketId: string; html: string; ccEmails?: string[] };
type Output = { status: "sent" | "maybe_sent"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const { data } = await call(ctx, "POST", `/api/v2/tickets/${encodeURIComponent(input.ticketId)}/reply`, { json: { body: input.html, cc_emails: input.ccEmails }, write: true });
  return { status: "sent", id: String(data.id) };
}
