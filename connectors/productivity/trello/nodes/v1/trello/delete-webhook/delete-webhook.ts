// trello/delete-webhook@1: Deletes a Trello webhook of a board, list, card or member by its id, or every one at a url.
import type { Ctx } from "../lib/client.ts";
import { drop } from "../lib/registration.ts";
import { webhooks } from "../lib/webhooks.ts";

type Input = { webhookId?: string; url?: string; modelId: string };

export default async function execute(input: Input, ctx: Ctx): Promise<{ deleted: number }> {
  return drop(input, webhooks(ctx, input.modelId));
}
