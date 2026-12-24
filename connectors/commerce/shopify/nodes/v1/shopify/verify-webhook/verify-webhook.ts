// shopify/verify-webhook@1: Checks a Shopify webhook's X-Shopify-Hmac-Sha256 over the raw body and answers the
// parsed event.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; body: string };
type Output = { event: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.shopify?.webhookSecret;
  if (!secret) throw new Error("the shopify connection has no webhookSecret field");
  const want = createHmac("sha256", secret).update(input.body).digest();
  const got = Buffer.from(input.signature, "base64");
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "X-Shopify-Hmac-Sha256 does not match the body");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return { event };
}
