// pipedrive/update-deal@1: Moves a deal to another stage, wins or loses it, or changes its fields. Only what is
// given changes.
import { call, defined, fail, ownAndCustom, type Ctx } from "../lib/pipedrive.ts";

type Input = {
  dealId: number;
  title?: string;
  stageId?: number;
  status?: "open" | "won" | "lost";
  lostReason?: string;
  value?: number;
  currency?: string;
  personId?: number;
  orgId?: number;
  ownerId?: number;
  expectedCloseDate?: string;
  fields?: Record<string, unknown>;
};
type Output = {
  dealId: number;
  title: string;
  status: string;
  value: number;
  currency: string;
  personId: number | null;
  orgId: number | null;
  pipelineId: number;
  stageId: number;
  ownerId: number;
  addTime: string;
  updateTime: string | null;
  customFields: unknown;
};

const ERRORS = ["invalid_input", "unauthorized", "forbidden", "not_found", "conflict", "provider_rejected", "quota_exceeded", "rate_limited", "upstream_unavailable", "timeout"];

const dealOf = (d: any) => ({
  dealId: d.id, title: d.title ?? "", status: d.status, value: d.value ?? 0, currency: d.currency ?? "", personId: d.person_id ?? null, orgId: d.org_id ?? null,
  pipelineId: d.pipeline_id, stageId: d.stage_id, ownerId: d.owner_id, addTime: d.add_time, updateTime: d.update_time ?? null, customFields: d.custom_fields ?? {},
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const body = defined({
    ...ownAndCustom(input.fields), title: input.title, stage_id: input.stageId, status: input.status, lost_reason: input.lostReason, value: input.value, currency: input.currency,
    person_id: input.personId, org_id: input.orgId, owner_id: input.ownerId, expected_close_date: input.expectedCloseDate,
  });
  if (!Object.keys(body).length) throw fail("invalid_input", "nothing to change was given");
  return dealOf(await call(ctx, "PATCH", `/api/v2/deals/${input.dealId}`, ERRORS, { body }));
}
