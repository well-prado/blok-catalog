// stripe/create-customer@1: creates a Stripe customer. ctx.stepKey is the Idempotency-Key (lib/client.ts), so a
// retried step answers the customer its first start created.
import { type Ctx, post } from "../lib/client";

type Input = { email?: string; name?: string; phone?: string; description?: string; metadata?: Record<string, string> };

export default async function execute(input: Input, ctx: Ctx) {
  const c = await post(ctx, "/v1/customers", input);
  return { customerId: String(c.id), email: c.email ?? null, name: c.name ?? null, created: c.created };
}
