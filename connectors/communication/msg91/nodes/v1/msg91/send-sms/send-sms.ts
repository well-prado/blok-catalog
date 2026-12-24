// msg91/send-sms@1: Sends an approved SMS template to one or many numbers.
// MSG91 takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  templateId: string;
  recipients: { to: string; variables?: Record<string, unknown> }[];
  shortenLinks?: boolean;
};
type Output = { status: "sent" | "maybe_sent"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const { data } = await call(ctx, "POST", "/flow", {
    json: { template_id: input.templateId, short_url: input.shortenLinks ? "1" : "0", recipients: input.recipients.map((x) => ({ ...x.variables, mobiles: x.to })) }, write: true,
  });
  return { status: "sent", id: String(data.request_id ?? data.message ?? "") };
}
