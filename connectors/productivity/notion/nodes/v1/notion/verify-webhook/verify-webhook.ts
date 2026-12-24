// notion/verify-webhook@1: Checks the X-Notion-Signature of a webhook (HMAC-SHA256 of the raw body under the
// webhook's verification token) and answers the event, parsed.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; body: string };
type Output = { type: string; entityId: string | null; event: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.notion?.webhookToken;
  if (!secret) throw new Error("the notion connection has no webhookToken field");
  const want = Buffer.from(`sha256=${createHmac("sha256", secret).update(input.body).digest("hex")}`);
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "X-Notion-Signature does not match the body");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return { type: String(event.type ?? ""), entityId: event.entity?.id ?? null, event };
}
