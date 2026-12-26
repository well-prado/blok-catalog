// woocommerce/ensure-webhook@1: Leaves one WooCommerce webhook of one topic of a store at this address, however many times it runs.
import type { Ctx } from "../lib/client.ts";
import { ensure } from "../lib/registration.ts";
import { secretOf, webhooks } from "../lib/webhooks.ts";

type Input = { url: string; topic: string; webhookId?: string | null };
type Output = { status: "created" | "updated"; webhookId: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  secretOf(ctx); // before anything is asked: no webhook goes without its secret
  const { status, webhookId } = await ensure(input, webhooks(ctx, input.topic, input));
  return { status, webhookId };
}
