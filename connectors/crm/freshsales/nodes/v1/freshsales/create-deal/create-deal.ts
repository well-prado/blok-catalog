// freshsales/create-deal@1: Opens a deal.
// Freshsales takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  name: string;
  amount: number;
  contactIds?: number[];
  accountId?: number;
  stageId?: number;
  ownerId?: number;
  expectedClose?: string;
  customFields?: Record<string, unknown>;
};
type Output = { status: "created" | "maybe_created"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/deals", {
    json: {
      deal: {
        name: input.name, amount: input.amount, contacts_added_list: input.contactIds, sales_account_id: input.accountId, deal_stage_id: input.stageId, owner_id: input.ownerId,
        expected_close: input.expectedClose, custom_field: input.customFields,
      },
    },
    write: true,
  });
  return { status: "created", id: String(data.deal.id) };
}
