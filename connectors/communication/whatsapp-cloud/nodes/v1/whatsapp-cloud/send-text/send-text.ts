// whatsapp-cloud/send-text@1: sends a text message through the WhatsApp Business Cloud API (POST /<phoneNumberId>/messages).
// The token comes only from the step's `whatsapp` connection. The Cloud API takes no idempotency key, so a step that has
// started before (ctx.stepStarts > 1: a crash or timeout after it began) sends nothing and answers maybe_sent.
import { connection, fail, post, type Conn } from "../lib/graph.ts";

type Input = { to: string; body: string; previewUrl?: boolean };
type Ctx = { stepStarts?: number | null; connections?: { whatsapp?: Conn } };
type Output = { status: "sent" | "maybe_sent"; to: string; waId?: string; messageId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = connection(ctx);
  if (!input.to?.trim()) throw fail("invalid_input", "to is empty");
  if (!input.body?.trim()) throw fail("invalid_input", "body is empty");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", to: input.to };

  const payload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: input.to,
    type: "text",
    text: { body: input.body, preview_url: input.previewUrl ?? false },
  };
  const out = await post(conn, payload, "; the message may have been sent");
  return { status: "sent", to: input.to, waId: out.contacts?.[0]?.wa_id, messageId: out.messages?.[0]?.id };
}
