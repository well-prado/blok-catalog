// trello/verify-webhook@1: Checks the X-Trello-Webhook of a webhook and answers its event, parsed.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; callbackUrl: string; body: string };
type Output = { type: string; event: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.trello?.appSecret;
  if (!secret) throw new Error("the trello connection has no appSecret field");
  const want = Buffer.from(createHmac("sha1", secret).update(input.body + input.callbackUrl).digest("base64"));
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "X-Trello-Webhook does not match the body");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return { type: String(event?.action?.type ?? ""), event };
}
