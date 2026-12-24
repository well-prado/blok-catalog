// zammad/add-article@1: Adds a note to a ticket, or answers the customer by e-mail.
// Zammad takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  ticketId: number;
  body: string;
  subject?: string;
  html?: boolean;
  emailTo?: string;
  internal?: boolean;
};
type Output = { status: "created" | "maybe_created"; id?: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/api/v1/ticket_articles", {
    json: {
      ticket_id: input.ticketId, subject: input.subject, body: input.body, content_type: input.html ? "text/html" : "text/plain",
      type: input.emailTo ? "email" : "note", to: input.emailTo, internal: input.internal ?? !input.emailTo,
    },
    write: true,
  });
  return { status: "created", id: data.id };
}
