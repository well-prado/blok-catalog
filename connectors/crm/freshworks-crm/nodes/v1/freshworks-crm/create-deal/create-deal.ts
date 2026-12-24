// freshworks-crm/create-deal@1: Opens a deal, for an account and its people.
// Freshworks CRM takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, dealOf } from "../lib/client.ts";

type Input = {
  name: string;
  amount?: number;
  accountId?: string;
  stageId?: string;
  expectedClose?: string;
  customFields?: Record<string, unknown>;
  contactIds?: string[];
};
type Output = {
  status: "created" | "maybe_created";
  deal?: { dealId: string; name: string; amount: number | null; expectedClose: string | null; closedAt: string | null; probability: number | null; updatedAt: string | null; customFields: unknown };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/api/deals", {
    json: { deal: { name: input.name, amount: input.amount, sales_account_id: input.accountId, deal_stage_id: input.stageId, expected_close: input.expectedClose, custom_field: input.customFields, contacts_added_list: input.contactIds } },
    write: true,
  });
  return { status: "created", deal: dealOf(data.deal) };
}
