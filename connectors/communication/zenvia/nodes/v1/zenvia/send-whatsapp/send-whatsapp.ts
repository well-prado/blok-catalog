// zenvia/send-whatsapp@1: sends an approved WhatsApp template through Zenvia API v2
// (POST /v2/channels/whatsapp/messages, content type "template" with templateId and fields).
// The token comes only from the step's `zenvia` connection. Zenvia takes no idempotency key, so a step that has started
// before (ctx.stepStarts > 1: a crash or timeout after it began) sends nothing and answers maybe_sent.
import { type Ctx, type Output, digits, maybeSent, prepare, send } from "../lib/client.ts";

type Input = { to: string; sender: string; templateId: string; fields?: Record<string, string> };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = prepare(ctx, input.to, input.sender);
  if ((ctx.stepStarts ?? 1) > 1) return maybeSent(ctx, input.to);
  const content = { type: "template", templateId: input.templateId, fields: input.fields ?? {} };
  return send(conn, "whatsapp", { from: digits(input.sender), to: digits(input.to), contents: [content] }, input.to);
}
