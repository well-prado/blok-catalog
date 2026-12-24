// zoom/verify-webhook@1: Checks a Zoom webhook's x-zm-signature over the raw body, refuses one older than 5
// minutes, and makes the reply Zoom's URL validation asks for.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; timestamp: string; body: string };
type Output = { type: string; event: unknown; validation: { plainToken: string; encryptedToken: string } | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.zoom?.webhookSecret;
  if (!secret) throw new Error("the zoom connection has no webhookSecret field");
  const hmac = (text: string) => createHmac("sha256", secret).update(text).digest("hex");
  const want = Buffer.from(`v0=${hmac(`v0:${input.timestamp}:${input.body}`)}`);
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "x-zm-signature does not match the body");
  const now = (ctx as { now?: number }).now ?? Date.now();
  if (Math.abs(now - Number(input.timestamp) * 1000) > 300_000) throw fail("invalid_signature", "the webhook is more than 5 minutes old");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  const plainToken = event?.event === "endpoint.url_validation" ? String(event.payload?.plainToken ?? "") : null;
  return { type: String(event?.event ?? ""), event, validation: plainToken === null ? null : { plainToken, encryptedToken: hmac(plainToken) } };
}
