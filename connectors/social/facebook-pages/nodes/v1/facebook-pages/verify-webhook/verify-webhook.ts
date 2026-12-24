// facebook-pages/verify-webhook@1: Checks the X-Hub-Signature-256 of a webhook and answers its events, one by one:
// messages and changes.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; body: string };
type Output = { object: string; events: { accountId: string; at: number; kind: string; value: unknown }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.["facebook-pages"]?.appSecret;
  if (!secret) throw new Error("the facebook-pages connection has no appSecret field");
  const want = Buffer.from(`sha256=${createHmac("sha256", secret).update(input.body).digest("hex")}`);
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "X-Hub-Signature-256 does not match the body");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  const events = (event?.entry ?? []).flatMap((x: any) => [
    ...(x.messaging ?? []).map((m: any) => ({ accountId: String(x.id), at: m.timestamp ?? x.time, kind: "message", value: m })),
    ...(x.changes ?? []).map((c: any) => ({ accountId: String(x.id), at: x.time * (x.time < 1e12 ? 1000 : 1), kind: c.field, value: c.value })),
  ]);
  return { object: String(event?.object ?? ""), events };
}
