// calcom/delete-webhook@1: Deletes a Cal.com webhook of the user by its id, or every one at a url.
import type { CalcomCtx } from "../lib/client.ts";
import { drop } from "../lib/registration.ts";
import { webhooks } from "../lib/webhooks.ts";

type Input = { webhookId?: string; url?: string };

export default async function execute(input: Input, ctx: CalcomCtx): Promise<{ deleted: number }> {
  return drop(input, webhooks(ctx));
}
