// gitlab/verify-webhook@1: Checks a GitLab webhook's X-Gitlab-Token against the connection's webhookSecret and
// answers the parsed event.
import { fail, type Ctx } from "../lib/client.ts";
import { createHash, timingSafeEqual } from "node:crypto";

type Input = { token: string; body: string };
type Output = { kind: string; event: unknown };

const digest = (text: string) => createHash("sha256").update(text).digest();

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const secret = ctx.connections?.gitlab?.webhookSecret;
  if (!secret) throw new Error("the gitlab connection has no webhookSecret field");
  if (!timingSafeEqual(digest(input.token), digest(secret))) throw fail("invalid_signature", "X-Gitlab-Token does not match the webhook's secret");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  return { kind: String(event?.object_kind ?? ""), event };
}
