// chatwoot/verify-webhook@1: Checks a Chatwoot webhook's signature and answers its event.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; timestamp: string; body: string };
type Output = {
  event: string;
  conversationId: number | null;
  messageId: number | null;
  kind: string | null;
  private: boolean;
  text: string | null;
  senderName: string | null;
  data: unknown;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.chatwoot?.webhookSecret;
  if (!secret) throw new Error("the chatwoot connection has no webhookSecret field");
  const want = Buffer.from(`sha256=${createHmac("sha256", secret).update(`${input.timestamp}.${input.body}`).digest("hex")}`);
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "X-Chatwoot-Signature does not match the body");
  const now = (ctx as { now?: number }).now ?? Date.now();
  if (Math.abs(now - Number(input.timestamp) * 1000) > 300_000) throw fail("invalid_signature", "the webhook is more than 5 minutes old");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return {
    event: event.event ?? "", conversationId: event.conversation?.id ?? (String(event.event).startsWith("conversation_") ? event.id : undefined) ?? null,
    messageId: String(event.event).startsWith("message_") ? event.id : null, kind: event.message_type ?? null, private: event.private === true, text: event.content ?? null,
    senderName: event.sender?.name ?? null, data: event,
  };
}
