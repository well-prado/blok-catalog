// instantly/update-lead@1: Changes the fields given of a lead.
import { call, type Ctx, leadOf } from "../lib/client.ts";

type Input = {
  leadId: string;
  firstName?: string;
  lastName?: string;
  company?: string;
  title?: string;
  phone?: string;
  website?: string;
  personalization?: string;
  variables?: Record<string, unknown>;
  interest?: number;
};
type Output = {
  lead: { id: string; email: string | null; firstName: string | null; lastName: string | null; company: string | null; campaignId: string | null; status: "active" | "paused" | "completed" | "bounced" | "unsubscribed" | "skipped" | "unknown"; interest: number | null; opens: number; replies: number; clicks: number };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PATCH", `/api/v2/leads/${encodeURIComponent(input.leadId)}`, {
    json: {
      first_name: input.firstName, last_name: input.lastName, company_name: input.company, job_title: input.title, phone: input.phone, website: input.website, personalization: input.personalization, custom_variables: input.variables,
      lt_interest_status: input.interest,
    },
  });
  return { lead: leadOf(data) };
}
