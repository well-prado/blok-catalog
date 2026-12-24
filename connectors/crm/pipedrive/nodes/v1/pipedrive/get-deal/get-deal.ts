// pipedrive/get-deal@1: Reads a deal.
import { call, type Ctx } from "../lib/pipedrive.ts";

type Input = { dealId: number };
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
  return dealOf(await call(ctx, "GET", `/api/v2/deals/${input.dealId}`, ERRORS));
}
