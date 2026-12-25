// gitea/verify-webhook@1: Checks a Gitea or Forgejo webhook's signature and answers its event.
import { fail, type Ctx } from "../lib/client.ts";
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { signature: string; event: string; body: string };
type Output = {
  event: string;
  action: string | null;
  repo: string | null;
  number: number | null;
  sender: string | null;
  ref: string | null;
  data: unknown;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.gitea?.webhookSecret;
  if (!secret) throw new Error("the gitea connection has no webhookSecret field");
  const want = Buffer.from(createHmac("sha256", secret).update(input.body).digest("hex"));
  const got = Buffer.from(input.signature);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw fail("invalid_signature", "X-Gitea-Signature does not match the body");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return {
    event: input.event, action: event.action ?? null, repo: event.repository?.full_name ?? null, number: event.number ?? event.issue?.number ?? event.pull_request?.number ?? null,
    sender: event.sender?.login ?? null, ref: event.ref ?? null, data: event,
  };
}
