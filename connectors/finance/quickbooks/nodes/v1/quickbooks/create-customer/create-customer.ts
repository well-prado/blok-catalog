// quickbooks/create-customer@1: Creates a customer. The display name is unique among customers, vendors and
// employees.
import { call, type Ctx, company, requestId } from "../lib/client.ts";

type Input = { displayName: string; email?: string; phone?: string; companyName?: string; notes?: string };
type Output = { id: string; displayName: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `${company(ctx)}/customer`, {
    query: { requestid: requestId(ctx) },
    json: {
      DisplayName: input.displayName, CompanyName: input.companyName, Notes: input.notes,
      PrimaryEmailAddr: input.email && { Address: input.email }, PrimaryPhone: input.phone && { FreeFormNumber: input.phone },
    },
  });
  return { id: data.Customer.Id, displayName: data.Customer.DisplayName };
}
