// stripe/create-portal-session@1: Makes a link where a customer sees their invoices, changes card or cancels,
// hosted by Stripe.
import { post, type Ctx } from "../lib/client.ts";

type Input = { customer: string; returnUrl: string };
type Output = { url: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const session = await post(ctx, "/v1/billing_portal/sessions", { customer: input.customer, return_url: input.returnUrl });
  return { url: session.url };
}
