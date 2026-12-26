// clickup/ensure-webhook@1: Leaves one ClickUp webhook of a Workspace, or one space, folder, list or task at this address, however many times it runs.
import type { Ctx } from "../lib/client.ts";
import { ensure, type Key, sealer } from "../lib/registration.ts";
import { type Place, webhooks } from "../lib/webhooks.ts";

type Input = { url: string; teamId: string; events: string[] } & Place & { webhookId?: string | null; aad?: string };
type Output = { status: "created" | "updated"; webhookId: string; secretSealed: string };

export default async function execute(input: Input, ctx: Ctx & { connections?: { key?: Key } }): Promise<Output> {
  const seal = sealer(ctx.connections?.key, input.aad);
  const { status, webhookId, secret } = await ensure(input, webhooks(ctx, input.teamId, input));
  return { status, webhookId, secretSealed: seal(secret!) };
}
