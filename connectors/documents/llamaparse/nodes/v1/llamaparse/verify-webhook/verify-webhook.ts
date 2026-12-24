// llamaparse/verify-webhook@1: Checks a webhook's signature over the raw body and answers which job it is about.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; body: string };
type Output = { eventId: string; type: string; jobId: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.llamaparse?.webhookSecret;
  if (!secret) throw new Error("the llamaparse connection has no webhookSecret field");
  const want = Buffer.from(`sha256=${createHmac("sha256", secret).update(input.body).digest("hex")}`);
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "LC-Signature does not match the body");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return { eventId: event.event_id, type: event.event_type, jobId: event.data?.job_id ?? event.data?.id ?? null };
}
