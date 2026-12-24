// help-scout/create-conversation@1: Opens a conversation with a customer's message.
// Help Scout takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  mailboxId: number;
  subject: string;
  email: string;
  text: string;
  firstName?: string;
  lastName?: string;
  type?: "email" | "phone" | "chat";
  status?: "active" | "pending" | "closed";
  tags?: string[];
  assignTo?: number;
  autoReply?: boolean;
};
type Output = { status: "created" | "maybe_created"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { headers } = await call(ctx, "POST", "/v2/conversations", {
    json: {
      subject: input.subject, mailboxId: input.mailboxId, type: input.type ?? "email", status: input.status ?? "active", tags: input.tags, assignTo: input.assignTo, autoReply: input.autoReply,
      customer: { email: input.email, firstName: input.firstName, lastName: input.lastName }, threads: [{ type: "customer", customer: { email: input.email }, text: input.text }],
    },
    write: true,
  });
  return { status: "created", id: headers.get("resource-id") ?? "" };
}
