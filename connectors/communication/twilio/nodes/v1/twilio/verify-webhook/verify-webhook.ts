// twilio/verify-webhook@1: checks X-Twilio-Signature (base64 HMAC-SHA1, keyed by the auth token, of the URL followed by
// each POST parameter's name and value sorted by name) in constant time. The token comes only from the `twilio` connection.
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { url: string; params?: Record<string, string>; signature: string };
type Ctx = { connections?: { twilio?: { authToken?: string } } };
type Output = { status: "valid" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const authToken = ctx.connections?.twilio?.authToken;
  if (!authToken) throw new Error("the twilio connection has no authToken field");
  const params = input.params ?? {};
  // Default sort compares UTF-16 code units: Twilio's case-sensitive (Unix-style) order for parameter names.
  const data = input.url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  const expected = createHmac("sha1", authToken).update(data, "utf8").digest();
  // A SHA-1 MAC is 20 bytes: exactly 28 base64 characters (Node's decoder would ignore anything after the padding).
  const header = /^[A-Za-z0-9+/]{27}=$/.exec(String(input.signature ?? "").trim())?.[0];
  if (!header || !timingSafeEqual(Buffer.from(header, "base64"), expected)) {
    throw Object.assign(new Error("the X-Twilio-Signature does not match this URL and these parameters"), { code: "twilio_bad_signature" });
  }
  return { status: "valid" };
}
