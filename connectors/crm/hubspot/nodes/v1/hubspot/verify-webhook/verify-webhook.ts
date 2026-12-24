// hubspot/verify-webhook@1: Checks the X-HubSpot-Signature-v3 of a webhook (5 minutes at most) and answers its
// events, parsed.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; timestamp: string; url: string; method?: string; body: string };
type Output = { events: unknown[] };

// HubSpot signs the address with these characters of its query string decoded, and no others.
const DECODED = /%(3A|2F|3F|40|21|24|27|28|29|2A|2C|3B)/gi;
const signedUrl = (url: string) => url.replace(DECODED, (x) => decodeURIComponent(x));

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.hubspot?.clientSecret;
  if (!secret) throw new Error("the hubspot connection has no clientSecret field");
  const want = Buffer.from(createHmac("sha256", secret).update(`${input.method ?? "POST"}${signedUrl(input.url)}${input.body}${input.timestamp}`).digest("base64"));
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "X-HubSpot-Signature-v3 does not match the body");
  const now = (ctx as { now?: number }).now ?? Date.now();
  if (Math.abs(now - Number(input.timestamp)) > 300_000) throw fail("invalid_signature", "the webhook is more than 5 minutes old");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return { events: Array.isArray(event) ? event : [event] };
}
