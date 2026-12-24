// zammad/create-ticket@1: Opens a ticket with its first message.
// Zammad takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  title: string;
  group: string;
  customer: string;
  body: string;
  html?: boolean;
  internal?: boolean;
  fromCustomer?: boolean;
  priority?: string;
  state?: string;
  tags?: string[];
};
type Output = { status: "created" | "maybe_created"; id?: number; number?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/api/v1/tickets", {
    json: {
      title: input.title, group: input.group, customer: input.customer, priority: input.priority, state: input.state, tags: input.tags?.join(","),
      article: {
        subject: input.title, body: input.body, type: "note", content_type: input.html ? "text/html" : "text/plain", internal: input.internal ?? false,
        sender: input.fromCustomer ? "Customer" : undefined,
      },
    },
    write: true,
  });
  return { status: "created", id: data.id, number: data.number };
}
