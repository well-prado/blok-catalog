// woocommerce/create-customer@1: Creates a customer's account. The email is unique in the shop, so a repeat is
// refused instead of making a second one.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  email: string;
  firstName?: string;
  lastName?: string;
  username?: string;
  billing?: { firstName?: string; lastName?: string; company?: string; address1?: string; address2?: string; city?: string; state?: string; postcode?: string; country?: string; email?: string; phone?: string };
  shipping?: { firstName?: string; lastName?: string; company?: string; address1?: string; address2?: string; city?: string; state?: string; postcode?: string; country?: string; email?: string; phone?: string };
};
type Output = { customerId: number };

const snake = (o: Record<string, unknown> | undefined) =>
  o && Object.fromEntries(Object.entries(o).map(([k, v]) => [k.replace(/address(\d)/, "address_$1").replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`), v]));

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/wp-json/wc/v3/customers", {
    json: { email: input.email, first_name: input.firstName, last_name: input.lastName, username: input.username, billing: snake(input.billing), shipping: snake(input.shipping) },
  });
  return { customerId: data.id };
}
