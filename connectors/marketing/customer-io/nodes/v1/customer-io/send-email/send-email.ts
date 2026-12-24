// customer-io/send-email@1: Sends a transactional e-mail from a template made in Customer.io.
// Customer.io takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, connection, type Ctx } from "../lib/client.ts";

type Input = { templateId: string; to: string; personId: string; data?: Record<string, unknown> };
type Output = { status: "sent" | "maybe_sent"; deliveryId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  if (!connection(ctx).appKey) throw new Error("the customer-io connection has no appKey field");
  const { data } = await call(ctx, "POST", "/v1/send/email", {
    json: { transactional_message_id: input.templateId, to: input.to, identifiers: { id: input.personId }, message_data: input.data }, write: true,
  });
  return { status: "sent", deliveryId: data.delivery_id };
}
