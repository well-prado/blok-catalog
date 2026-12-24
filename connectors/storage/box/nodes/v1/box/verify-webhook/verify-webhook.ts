// box/verify-webhook@1: Checks a webhook's Box signatures and answers its event, parsed. One of the two signatures
// is enough, so a key can be changed without losing events.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; timestamp: string; secondary?: string; body: string };
type Output = { trigger: string; source: unknown; event: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.box?.webhookSecret;
  if (!secret) throw new Error("the box connection has no webhookSecret field");
  const want = Buffer.from(createHmac("sha256", secret).update(input.body + input.timestamp).digest("base64"));
  const same = (x: string) => Buffer.byteLength(x) === want.length && timingSafeEqual(Buffer.from(x), want);
  if (![input.signature, input.secondary ?? ""].some(same)) throw fail("invalid_signature", "BOX-SIGNATURE-PRIMARY does not match the body");
  const now = (ctx as { now?: number }).now ?? Date.now();
  if (Math.abs(now - Date.parse(input.timestamp)) > 300_000) throw fail("invalid_signature", "the webhook is more than 5 minutes old");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return { trigger: String(event?.trigger ?? ""), source: event?.source ?? null, event };
}
