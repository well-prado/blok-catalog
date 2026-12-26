// stripe/ensure-webhook@1: Leaves one Stripe webhook of an account at this address, however many times it runs.
import type { Ctx } from "../lib/client.ts";
import { ensure, type Key, sealer } from "../lib/registration.ts";
import { webhooks } from "../lib/webhooks.ts";

type Input = { url: string; events: string[]; connect?: boolean; apiVersion?: string; renew?: boolean; webhookId?: string | null; aad?: string };
type Output = { status: "created" | "updated"; webhookId: string; secretSealed: string | null };

export default async function execute(input: Input, ctx: Ctx & { connections?: { key?: Key } }): Promise<Output> {
  const seal = sealer(ctx.connections?.key, input.aad);
  const { status, webhookId, secret } = await ensure(input, webhooks(ctx, input));
  return { status, webhookId, secretSealed: secret ? seal(secret) : null };
}
