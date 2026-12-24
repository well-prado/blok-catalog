// freshworks-crm/get-deal@1: Reads a deal.
import { call, type Ctx, dealOf } from "../lib/client.ts";

type Input = { dealId: string };
type Output = {
  deal: { dealId: string; name: string; amount: number | null; expectedClose: string | null; closedAt: string | null; probability: number | null; updatedAt: string | null; customFields: unknown };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/api/deals/${encodeURIComponent(input.dealId)}`);
  return { deal: dealOf(data.deal) };
}
