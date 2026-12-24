// plivo/send-sms@1: Sends an SMS.
// Plivo takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx } from "../lib/client.ts";

type Input = { to: string; from: string; text: string; statusUrl?: string };
type Output = { status: "sent" | "maybe_sent"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const { data } = await call(ctx, "POST", "/Message/", { json: { src: input.from, dst: input.to, text: input.text, url: input.statusUrl }, write: true });
  return { status: "sent", id: data.message_uuid[0] };
}
