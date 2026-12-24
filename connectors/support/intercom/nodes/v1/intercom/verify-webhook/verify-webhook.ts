// intercom/verify-webhook@1: Checks the X-Hub-Signature of a webhook and answers its event, parsed.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; body: string };
type Output = { topic: string; event: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.intercom?.clientSecret;
  if (!secret) throw new Error("the intercom connection has no clientSecret field");
  const want = Buffer.from(`sha1=${createHmac("sha1", secret).update(input.body).digest("hex")}`);
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "X-Hub-Signature does not match the body");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return { topic: String(event?.topic ?? ""), event };
}
