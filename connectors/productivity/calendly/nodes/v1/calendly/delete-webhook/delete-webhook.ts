// calendly/delete-webhook@1: Deletes a Calendly webhook of a person or the whole organization by its id, or every one at a url.
import type { Ctx } from "../lib/client.ts";
import { drop } from "../lib/registration.ts";
import { webhooks } from "../lib/webhooks.ts";

type Input = { webhookId?: string; url?: string; everyone?: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<{ deleted: number }> {
  return drop(input, await webhooks(ctx, input.everyone));
}
