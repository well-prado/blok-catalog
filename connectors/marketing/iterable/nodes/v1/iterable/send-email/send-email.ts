// iterable/send-email@1: Sends a triggered campaign to one person.
// Iterable takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  campaignId: number;
  email: string;
  fields?: Record<string, unknown>;
  sendAt?: string;
  onlyOnce?: boolean;
};
type Output = { status: "sent" | "maybe_sent" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  await call(ctx, "POST", "/api/email/target", {
    json: { campaignId: input.campaignId, recipientEmail: input.email, dataFields: input.fields, sendAt: input.sendAt, allowRepeatMarketingSends: input.onlyOnce ? false : undefined }, write: true,
  });
  return { status: "sent" };
}
