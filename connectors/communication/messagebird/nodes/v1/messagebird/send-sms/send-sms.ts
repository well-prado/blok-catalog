// messagebird/send-sms@1: Sends an SMS.
// MessageBird takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx } from "../lib/client.ts";

type Input = { to: string; from: string; text: string; reference?: string; statusUrl?: string; sendAt?: string };
type Output = { status: "sent" | "maybe_sent"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const { data } = await call(ctx, "POST", "/messages", {
    json: { recipients: [input.to.replace(/^\+/, "")], originator: input.from, body: input.text, reference: input.reference, reportUrl: input.statusUrl, scheduledDatetime: input.sendAt, datacoding: "auto" },
    write: true,
  });
  return { status: "sent", id: data.id };
}
