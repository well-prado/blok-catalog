// zendesk/verify-webhook@1: Checks the X-Zendesk-Webhook-Signature of a webhook (5 minutes at most) and answers
// its event, parsed.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; timestamp: string; body: string };
type Output = { type: string; event: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.zendesk?.webhookSecret;
  if (!secret) throw new Error("the zendesk connection has no webhookSecret field");
  const want = Buffer.from(createHmac("sha256", secret).update(input.timestamp + input.body).digest("base64"));
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "X-Zendesk-Webhook-Signature does not match the body");
  const now = (ctx as { now?: number }).now ?? Date.now();
  if (Math.abs(now - Date.parse(input.timestamp)) > 300_000) throw fail("invalid_signature", "the webhook is more than 5 minutes old");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return { type: String(event?.type ?? ""), event };
}
