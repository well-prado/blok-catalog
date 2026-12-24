// customer-io/verify-webhook@1: Checks the X-CIO-Signature of a reporting webhook and answers what happened to a
// message.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; timestamp: string; body: string };
type Output = { objectType: string; metric: string; event: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.["customer-io"]?.webhookSecret;
  if (!secret) throw new Error("the customer-io connection has no webhookSecret field");
  const want = Buffer.from(createHmac("sha256", secret).update(`v0:${input.timestamp}:${input.body}`).digest("hex"));
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "X-CIO-Signature does not match the body");
  const now = (ctx as { now?: number }).now ?? Date.now();
  if (Math.abs(now - Number(input.timestamp) * 1000) > 300_000) throw fail("invalid_signature", "the webhook is more than 5 minutes old");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return { objectType: String(event?.object_type ?? ""), metric: String(event?.metric ?? ""), event };
}
