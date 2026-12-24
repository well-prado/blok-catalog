// clickup/verify-webhook@1: Checks the X-Signature of a webhook and answers its event, parsed.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; body: string };
type Output = { type: string; taskId: string | null; event: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.clickup?.webhookSecret;
  if (!secret) throw new Error("the clickup connection has no webhookSecret field");
  const want = Buffer.from(createHmac("sha256", secret).update(input.body).digest("hex"));
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "X-Signature does not match the body");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return { type: String(event?.event ?? ""), taskId: event?.task_id ?? null, event };
}
