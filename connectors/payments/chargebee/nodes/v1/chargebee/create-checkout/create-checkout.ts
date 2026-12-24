// chargebee/create-checkout@1: Opens a hosted page where a new customer subscribes and pays.
import { call, type Ctx, itemsForm } from "../lib/client.ts";

type Input = {
  items: { priceId: string; quantity?: number }[];
  customerId?: string;
  email?: string;
  redirectUrl?: string;
  cancelUrl?: string;
  passThrough?: string;
};
type Output = { id: string; url: string; expiresAt: number | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/hosted_pages/checkout_new_for_items", {
    form: {
      ...itemsForm(input.items), "customer[id]": input.customerId, "customer[email]": input.email, redirect_url: input.redirectUrl, cancel_url: input.cancelUrl, pass_thru_content: input.passThrough,
    },
  });
  return { id: data.hosted_page.id, url: data.hosted_page.url, expiresAt: data.hosted_page.expires_at ?? null };
}
