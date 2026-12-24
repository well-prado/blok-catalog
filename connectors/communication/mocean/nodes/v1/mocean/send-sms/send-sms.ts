// mocean/send-sms@1: Sends an SMS.
// Mocean takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, connection, fail, type Ctx, checked } from "../lib/client.ts";

type Input = { to: string; text: string; sender?: string };
type Output = { status: "sent" | "maybe_sent"; id: string; provider: "mocean" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", id: "", provider: "mocean" };
  const sender = input.sender ?? connection(ctx).sender;
  if (!sender) throw fail("invalid_input", "give a sender, in the step or in the connection");
  const { data } = await call(ctx, "POST", "/sms", { form: { "mocean-from": sender, "mocean-to": input.to.replace(/^\+/, ""), "mocean-text": input.text, "mocean-resp-format": "json" }, write: true });
  return { status: "sent", id: checked(data.messages[0], "sms").msgid, provider: "mocean" };
}
