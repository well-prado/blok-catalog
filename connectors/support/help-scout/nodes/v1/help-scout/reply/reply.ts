// help-scout/reply@1: Answers a conversation: the customer gets the e-mail, unless it is a draft.
// Help Scout takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  conversationId: string;
  text: string;
  customerId?: number;
  email?: string;
  draft?: boolean;
  status?: "active" | "pending" | "closed";
  cc?: string[];
  bcc?: string[];
};
type Output = { status: "sent" | "maybe_sent"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  if ((input.customerId === undefined) === (input.email === undefined)) throw fail("invalid_input", "give either customerId or email");
  const { headers } = await call(ctx, "POST", `/v2/conversations/${encodeURIComponent(input.conversationId)}/reply`, {
    json: { customer: { id: input.customerId, email: input.email }, text: input.text, draft: input.draft, status: input.status, cc: input.cc, bcc: input.bcc }, write: true,
  });
  return { status: "sent", id: headers.get("resource-id") ?? "" };
}
