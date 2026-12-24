// linear/verify-webhook@1: Checks the Linear-Signature of a webhook (5 minutes at most) and answers its event,
// parsed.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; body: string };
type Output = { type: string; action: string; event: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.linear?.webhookSecret;
  if (!secret) throw new Error("the linear connection has no webhookSecret field");
  const want = Buffer.from(createHmac("sha256", secret).update(input.body).digest("hex"));
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "Linear-Signature does not match the body");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  const now = (ctx as { now?: number }).now ?? Date.now();
  if (Math.abs(now - Number(event?.webhookTimestamp)) > 300_000) throw fail("invalid_signature", "the webhook is more than 5 minutes old");
  return { type: String(event.type ?? ""), action: String(event.action ?? ""), event };
}
