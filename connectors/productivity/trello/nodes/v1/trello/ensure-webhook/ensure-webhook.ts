// trello/ensure-webhook@1: Leaves one Trello webhook of a board, list, card or member at this address, however many times it runs.
import type { Ctx } from "../lib/client.ts";
import { ensure } from "../lib/registration.ts";
import { webhooks } from "../lib/webhooks.ts";

type Input = { url: string; modelId: string; description?: string; webhookId?: string | null };
type Output = { status: "created" | "updated"; webhookId: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { status, webhookId } = await ensure(input, webhooks(ctx, input.modelId, input));
  return { status, webhookId };
}
