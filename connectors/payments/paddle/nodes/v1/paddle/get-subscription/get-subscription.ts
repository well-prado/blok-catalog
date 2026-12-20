// paddle/get-subscription@1: reads a subscription (GET /subscriptions/{id}). Changes nothing.
import { type Ctx, call, toSubscription } from "../lib/client.ts";

export default async function execute(input: { id: string }, ctx: Ctx) {
  const r = await call(ctx, "GET", `/subscriptions/${encodeURIComponent(input.id)}`);
  return toSubscription(r.data);
}
