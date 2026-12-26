// calcom/ensure-webhook@1: Leaves one Cal.com webhook of the user at this address, however many times it runs.
import type { CalcomCtx } from "../lib/client.ts";
import { ensure } from "../lib/registration.ts";
import { secretOf, webhooks } from "../lib/webhooks.ts";

type Input = { url: string; events: string[]; webhookId?: string | null };
type Output = { status: "created" | "updated"; webhookId: string };

export default async function execute(input: Input, ctx: CalcomCtx): Promise<Output> {
  secretOf(ctx); // before anything is asked: no webhook goes without its secret
  const { status, webhookId } = await ensure(input, webhooks(ctx, input));
  return { status, webhookId };
}
