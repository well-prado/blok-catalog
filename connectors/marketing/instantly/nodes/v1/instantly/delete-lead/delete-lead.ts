// instantly/delete-lead@1: Deletes a lead: no more e-mails go to it from its campaign.
import { call, type Ctx } from "../lib/client.ts";

type Input = { leadId: string };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "DELETE", `/api/v2/leads/${encodeURIComponent(input.leadId)}`);
  return { deleted: true };
}
