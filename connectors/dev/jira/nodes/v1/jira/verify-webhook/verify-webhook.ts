// jira/verify-webhook@1: Checks the X-Hub-Signature of a webhook Jira sends (HMAC-SHA256 of the raw body under the
// webhook's secret) and answers the event, parsed.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; body: string };
type Output = { type: string; issueKey: string | null; event: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.jira?.webhookSecret;
  if (!secret) throw new Error("the jira connection has no webhookSecret field");
  const want = Buffer.from(`sha256=${createHmac("sha256", secret).update(input.body).digest("hex")}`);
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "X-Hub-Signature does not match the body");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return { type: String(event.webhookEvent ?? ""), issueKey: event.issue?.key ?? null, event };
}
