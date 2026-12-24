// resend/verify-webhook@1: Checks the svix-signature of a webhook and answers its event: delivered, bounced,
// complained, opened, received.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; timestamp: string; id: string; body: string };
type Output = { eventId: string; type: string; data: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.resend?.webhookSecret;
  if (!secret) throw new Error("the resend connection has no webhookSecret field");
  // A space between signatures, more than one while the secret changes: v1,<base64> v1,<base64>.
  const given = input.signature.split(" ").filter((x) => x.startsWith("v1,")).map((x) => x.slice(3));
  const want = Buffer.from(createHmac("sha256", Buffer.from(secret.replace(/^whsec_/, ""), "base64")).update(`${input.id}.${input.timestamp}.${input.body}`).digest("base64"));
  const same = (x: string) => Buffer.byteLength(x) === want.length && timingSafeEqual(Buffer.from(x), want);
  if (!given.some(same)) throw fail("invalid_signature", "svix-signature does not match the body");
  const now = (ctx as { now?: number }).now ?? Date.now();
  if (Math.abs(now - Number(input.timestamp) * 1000) > 300_000) throw fail("invalid_signature", "the webhook is more than 5 minutes old");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return { eventId: input.id, type: String(event?.type ?? ""), data: event?.data ?? null };
}
