// seven/send-sms@1: Sends an SMS.
// seven takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx } from "../lib/client.ts";

type Input = { to: string; text: string; sender?: string; label?: string };
type Output = { status: "sent" | "maybe_sent"; id?: string; price?: number; parts?: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const { data } = await call(ctx, "POST", "/sms", { form: { to: input.to, text: input.text, from: input.sender, label: input.label }, write: true });
  const message = data.messages[0];
  return { status: "sent", id: String(message.id), price: message.price ?? 0, parts: message.parts ?? 1 };
}
