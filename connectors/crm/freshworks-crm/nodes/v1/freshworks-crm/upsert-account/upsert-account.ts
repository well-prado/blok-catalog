// freshworks-crm/upsert-account@1: Creates a company (a sales account), or changes the one with the same name.
// Safe to repeat.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  name: string;
  phone?: string;
  website?: string;
  address?: string;
  city?: string;
  country?: string;
  customFields?: Record<string, unknown>;
};
type Output = { accountId: string; name: string; created: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, status } = await call(ctx, "POST", "/api/sales_accounts/upsert", {
    json: {
      unique_identifier: { name: input.name },
      sales_account: { name: input.name, phone: input.phone, website: input.website, address: input.address, city: input.city, country: input.country, custom_field: input.customFields },
    },
  });
  return { accountId: String(data.sales_account.id), name: data.sales_account.name, created: status === 201 };
}
