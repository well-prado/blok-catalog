// pagerduty/verify-webhook@1: Checks the X-PagerDuty-Signature of a V3 webhook and answers what happened to an
// incident.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; body: string };
type Output = { type: string; at: string; data: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.pagerduty?.webhookSecret;
  if (!secret) throw new Error("the pagerduty connection has no webhookSecret field");
  const want = Buffer.from(`v1=${createHmac("sha256", secret).update(input.body).digest("hex")}`);
  const same = (x: string) => Buffer.byteLength(x) === want.length && timingSafeEqual(Buffer.from(x), want);
  if (!input.signature.split(",").map((x) => x.trim()).some(same)) throw fail("invalid_signature", "X-PagerDuty-Signature does not match the body");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return { type: String(event?.event?.event_type ?? ""), at: String(event?.event?.occurred_at ?? ""), data: event?.event?.data ?? null };
}
