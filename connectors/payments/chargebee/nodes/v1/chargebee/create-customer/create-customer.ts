// chargebee/create-customer@1: Creates a customer. A retry answers the same one.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  id?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  company?: string;
  phone?: string;
  autoCollection?: boolean;
};
type Output = { id: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/customers", {
    form: {
      id: input.id, email: input.email, first_name: input.firstName, last_name: input.lastName, company: input.company, phone: input.phone,
      auto_collection: input.autoCollection === undefined ? undefined : input.autoCollection ? "on" : "off",
    },
  });
  return { id: data.customer.id };
}
