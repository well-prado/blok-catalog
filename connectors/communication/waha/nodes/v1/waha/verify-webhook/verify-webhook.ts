// waha/verify-webhook@1: Checks WAHA's signature over the raw body and answers the message or event it brings.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; body: string };
type Output = {
  eventId: string;
  type: string;
  session: string;
  chatId: string | null;
  messageId: string | null;
  fromMe: boolean | null;
  text: string | null;
  payload: unknown;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.waha?.webhookSecret;
  if (!secret) throw new Error("the waha connection has no webhookSecret field");
  const want = Buffer.from(createHmac("sha512", secret).update(input.body).digest("hex"));
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "X-Webhook-Hmac does not match the body");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return {
    eventId: String(event?.id ?? ""), type: String(event?.event ?? ""), session: String(event?.session ?? ""), chatId: event?.payload?.from ?? null,
    messageId: event?.payload?.id ?? null, fromMe: event?.payload?.fromMe ?? null, text: event?.payload?.body ?? null, payload: event?.payload ?? null,
  };
}
