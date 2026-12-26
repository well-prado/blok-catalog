// asana/ensure-webhook@1: Leaves one Asana webhook of a project, task or other resource at this address, however many times it runs.
import type { Ctx } from "../lib/client.ts";
import { ensure, type Key, sealer } from "../lib/registration.ts";
import { type Filter, webhooks } from "../lib/webhooks.ts";

type Input = { url: string; workspace: string; resource: string; filters?: Filter[]; renew?: boolean; webhookId?: string | null; aad?: string };
type Output = { status: "created" | "updated"; webhookId: string; secretSealed: string | null };

export default async function execute(input: Input, ctx: Ctx & { connections?: { key?: Key } }): Promise<Output> {
  const seal = sealer(ctx.connections?.key, input.aad);
  const { status, webhookId, secret } = await ensure(input, webhooks(ctx, input, input));
  return { status, webhookId, secretSealed: secret ? seal(secret) : null };
}
