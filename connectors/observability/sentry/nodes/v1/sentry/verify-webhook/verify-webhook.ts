// sentry/verify-webhook@1: Checks the Sentry-Hook-Signature of an integration's webhook and answers its event: a
// new issue, a triggered alert.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; resource?: string; body: string };
type Output = { resource: string; action: string; data: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.sentry?.webhookSecret;
  if (!secret) throw new Error("the sentry connection has no webhookSecret field");
  const want = Buffer.from(createHmac("sha256", secret).update(input.body).digest("hex"));
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "Sentry-Hook-Signature does not match the body");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return { resource: input.resource ?? "", action: String(event?.action ?? ""), data: event?.data ?? null };
}
