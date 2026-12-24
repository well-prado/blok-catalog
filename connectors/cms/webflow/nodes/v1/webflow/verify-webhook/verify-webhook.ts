// webflow/verify-webhook@1: Checks the x-webflow-signature of a webhook and answers its event: a sent form, a
// published site, an order.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; timestamp: string; body: string };
type Output = { type: string; payload: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.webflow?.webhookSecret;
  if (!secret) throw new Error("the webflow connection has no webhookSecret field");
  const want = Buffer.from(createHmac("sha256", secret).update(`${input.timestamp}:${input.body}`).digest("hex"));
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "x-webflow-signature does not match the body");
  const now = (ctx as { now?: number }).now ?? Date.now();
  if (Math.abs(now - Number(input.timestamp)) > 300_000) throw fail("invalid_signature", "the webhook is more than 5 minutes old");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return { type: String(event?.triggerType ?? ""), payload: event?.payload ?? null };
}
