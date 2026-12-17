// whatsapp-cloud/verify-webhook@1: checks a webhook's X-Hub-Signature-256 (sha256=<hex HMAC-SHA256 of the raw body,
// keyed by the app secret>) in constant time. The app secret comes only from the step's `whatsapp` connection.
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { body: string; signature: string };
type Ctx = { connections?: { whatsapp?: { appSecret?: string } } };
type Output = { status: "valid" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const appSecret = ctx.connections?.whatsapp?.appSecret;
  if (!appSecret) throw new Error("the whatsapp connection has no appSecret field");
  const given = /^sha256=([0-9a-f]{64})$/i.exec(String(input.signature ?? "").trim())?.[1];
  const expected = createHmac("sha256", appSecret).update(input.body, "utf8").digest();
  // Both are 32 bytes once the header parsed, so timingSafeEqual compares every byte whatever matches.
  if (!given || !timingSafeEqual(Buffer.from(given, "hex"), expected)) {
    throw Object.assign(new Error("the X-Hub-Signature-256 does not match this body"), { code: "whatsapp_bad_signature" });
  }
  return { status: "valid" };
}
