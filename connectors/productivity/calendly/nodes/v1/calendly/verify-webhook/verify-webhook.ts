// calendly/verify-webhook@1: Checks the Calendly-Webhook-Signature of a webhook and answers its event: somebody
// booked, or cancelled.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; body: string };
type Output = { type: string; at: string; payload: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.calendly?.webhookSecret;
  if (!secret) throw new Error("the calendly connection has no webhookSecret field");
  const parts = Object.fromEntries(input.signature.split(",").map((x) => x.trim().split("=", 2))) as { t?: string; v1?: string };
  const want = Buffer.from(createHmac("sha256", secret).update(`${parts.t}.${input.body}`).digest("hex"));
  const same = (x: string) => Buffer.byteLength(x) === want.length && timingSafeEqual(Buffer.from(x), want);
  if (![parts.v1 ?? ""].some(same)) throw fail("invalid_signature", "Calendly-Webhook-Signature does not match the body");
  const now = (ctx as { now?: number }).now ?? Date.now();
  if (Math.abs(now - Number(parts.t) * 1000) > 300_000) throw fail("invalid_signature", "the webhook is more than 5 minutes old");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return { type: String(event?.event ?? ""), at: String(event?.created_at ?? ""), payload: event?.payload ?? null };
}
