// freshdesk/create-ticket@1: Opens a ticket for a requester's address.
// Freshdesk takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, STATUS, PRIORITY, ticketOf } from "../lib/client.ts";

type Input = {
  email: string;
  subject: string;
  html: string;
  status?: "open" | "pending" | "resolved" | "closed";
  priority?: "low" | "medium" | "high" | "urgent";
  tags?: string[];
  type?: string;
  ccEmails?: string[];
  customFields?: Record<string, unknown>;
};
type Output = {
  status: "created" | "maybe_created";
  ticket?: { id: string; subject: string; status: "open" | "pending" | "resolved" | "closed" | "other"; priority: "low" | "medium" | "high" | "urgent"; requesterId: string; updatedAt: string };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/api/v2/tickets", {
    json: {
      email: input.email, subject: input.subject, description: input.html, status: STATUS[input.status ?? "open"], priority: PRIORITY[input.priority ?? "low"],
      tags: input.tags, type: input.type, cc_emails: input.ccEmails, custom_fields: input.customFields,
    },
    write: true,
  });
  return { status: "created", ticket: ticketOf(data) };
}
