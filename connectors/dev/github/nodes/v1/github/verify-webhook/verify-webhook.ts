// github/verify-webhook@1: checks X-Hub-Signature-256, the HMAC-SHA256 of the raw body under the webhook secret
// (from the step's `github` connection, field webhookSecret), in constant time. A mismatch is github_bad_signature.
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { payload: string; signature: string };
type Ctx = { connections?: { github?: { webhookSecret?: string } } };
type Output = { verified: true };

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.github?.webhookSecret;
  if (!secret) throw new Error("the github connection has no webhookSecret field");
  const want = Buffer.from(`sha256=${createHmac("sha256", secret).update(input.payload, "utf8").digest("hex")}`);
  const got = Buffer.from(String(input.signature ?? ""));
  // The length is public (sha256= and 64 hex digits); only equal lengths reach the constant-time compare.
  if (got.length !== want.length || !timingSafeEqual(got, want))
    throw fail("github_bad_signature", "X-Hub-Signature-256 does not match the payload and the webhook secret");
  return { verified: true };
}
