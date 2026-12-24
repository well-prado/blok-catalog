// dropbox/verify-webhook@1: Checks the X-Dropbox-Signature of a webhook and answers whose files changed.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; body: string };
type Output = { accounts: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.dropbox?.appSecret;
  if (!secret) throw new Error("the dropbox connection has no appSecret field");
  const want = Buffer.from(createHmac("sha256", secret).update(input.body).digest("hex"));
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "X-Dropbox-Signature does not match the body");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return { accounts: event?.list_folder?.accounts ?? [] };
}
