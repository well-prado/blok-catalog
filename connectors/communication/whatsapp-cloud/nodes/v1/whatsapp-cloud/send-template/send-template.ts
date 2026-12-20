// whatsapp-cloud/send-template@1: sends an approved message template through the WhatsApp Business Cloud API.
// The token comes only from the step's `whatsapp` connection. The Cloud API takes no idempotency key, so a step that has
// started before (ctx.stepStarts > 1: a crash or timeout after it began) sends nothing and answers maybe_sent.
import { connection, fail, post, type Conn } from "../lib/graph.ts";

type Input = { to: string; name: string; language: string; components?: object[] };
type Ctx = { stepStarts?: number | null; connections?: { whatsapp?: Conn } };
type Output = { status: "sent" | "maybe_sent"; to: string; waId?: string; messageId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = connection(ctx);
  if (!input.to?.trim()) throw fail("invalid_input", "to is empty");
  if (!input.name?.trim() || !input.language?.trim()) throw fail("invalid_input", "give the template's name and language");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", to: input.to };

  const payload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: input.to,
    type: "template",
    template: { name: input.name, language: { code: input.language }, components: input.components },
  };
  const out = await post(conn, payload, "; the message may have been sent");
  return { status: "sent", to: input.to, waId: out.contacts?.[0]?.wa_id, messageId: out.messages?.[0]?.id };
}
