// woocommerce/delete-webhook@1: Deletes a WooCommerce webhook of one topic of a store by its id, or every one at a url.
import type { Ctx } from "../lib/client.ts";
import { drop } from "../lib/registration.ts";
import { webhooks } from "../lib/webhooks.ts";

type Input = { webhookId?: string; url?: string; topic: string };

export default async function execute(input: Input, ctx: Ctx): Promise<{ deleted: number }> {
  return drop(input, webhooks(ctx, input.topic));
}
