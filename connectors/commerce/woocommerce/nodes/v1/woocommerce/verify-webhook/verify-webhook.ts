// woocommerce/verify-webhook@1: Checks a WooCommerce webhook's X-WC-Webhook-Signature over the raw body and
// answers the parsed event.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; body: string };
type Output = { event: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.woocommerce?.webhookSecret;
  if (!secret) throw new Error("the woocommerce connection has no webhookSecret field");
  const want = createHmac("sha256", secret).update(input.body).digest();
  const got = Buffer.from(input.signature, "base64");
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "X-WC-Webhook-Signature does not match the body");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return { event };
}
