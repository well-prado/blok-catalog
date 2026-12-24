// freshworks-crm/update-deal@1: Changes a deal: its stage, amount, date or fields. What you leave out stays.
import { call, type Ctx, dealOf } from "../lib/client.ts";

type Input = {
  dealId: string;
  name?: string;
  amount?: number;
  accountId?: string;
  stageId?: string;
  expectedClose?: string;
  customFields?: Record<string, unknown>;
};
type Output = {
  deal: { dealId: string; name: string; amount: number | null; expectedClose: string | null; closedAt: string | null; probability: number | null; updatedAt: string | null; customFields: unknown };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PUT", `/api/deals/${encodeURIComponent(input.dealId)}`, { json: { deal: { name: input.name, amount: input.amount, sales_account_id: input.accountId, deal_stage_id: input.stageId, expected_close: input.expectedClose, custom_field: input.customFields } } });
  return { deal: dealOf(data.deal) };
}
