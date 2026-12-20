// zenvia/send-sms@1: sends an SMS through Zenvia API v2 (POST /v2/channels/sms/messages). Implements sms/send@1.
// The token comes only from the step's `zenvia` connection. Zenvia takes no idempotency key, so a step that has started
// before (ctx.stepStarts > 1: a crash or timeout after it began) sends nothing and answers maybe_sent.
import { type Ctx, type Output, digits, maybeSent, prepare, send } from "../lib/client.ts";

type Input = { to: string; text: string; sender?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = prepare(ctx, input.to, input.sender);
  if ((ctx.stepStarts ?? 1) > 1) return maybeSent(ctx, input.to);
  const payload = { from: digits(input.sender!), to: digits(input.to), contents: [{ type: "text", text: input.text }] };
  return send(conn, "sms", payload, input.to);
}
