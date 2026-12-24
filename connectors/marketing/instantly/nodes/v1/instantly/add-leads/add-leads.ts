// instantly/add-leads@1: Puts up to 1,000 leads in a campaign or a list. One already there is not added again.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  campaignId?: string;
  listId?: string;
  leads: { email: string; firstName?: string; lastName?: string; company?: string; title?: string; phone?: string; website?: string; personalization?: string; variables?: Record<string, unknown> }[];
  skipIfInWorkspace?: boolean;
};
type Output = {
  added: { id: string; email: string | null }[];
  duplicated: number;
  blocked: number;
  invalid: number;
  skipped: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (Boolean(input.campaignId) === Boolean(input.listId)) throw fail("invalid_input", "give either campaignId or listId");
  const { data } = await call(ctx, "POST", "/api/v2/leads/add", {
    json: {
      campaign_id: input.campaignId, list_id: input.listId, skip_if_in_workspace: input.skipIfInWorkspace, idempotency_key: ctx.stepKey ?? undefined,
      leads: input.leads.map((l) => ({
        email: l.email, first_name: l.firstName, last_name: l.lastName, company_name: l.company, job_title: l.title, phone: l.phone, website: l.website, personalization: l.personalization, custom_variables: l.variables,
      })),
    },
  });
  return {
    added: data.created_leads.map((l: any) => ({ id: l.id, email: l.email ?? null })), duplicated: data.duplicated_leads + data.duplicate_email_count, blocked: data.in_blocklist,
    invalid: data.invalid_email_count + data.incomplete_count, skipped: data.skipped_count,
  };
}
