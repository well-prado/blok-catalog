// pipedrive/list-deals@1: Lists deals by status, stage, person or when they last changed.
import { list, type Ctx } from "../lib/pipedrive.ts";

type Input = {
  status?: ("open" | "won" | "lost")[];
  pipelineId?: number;
  stageId?: number;
  personId?: number;
  orgId?: number;
  ownerId?: number;
  updatedSince?: string;
  limit?: number;
  cursor?: string;
};
type Output = {
  deals: { dealId: number; title: string; status: string; value: number; currency: string; personId: number | null; orgId: number | null; pipelineId: number; stageId: number; ownerId: number; addTime: string; updateTime: string | null; customFields: unknown }[];
  cursor: string | null;
};

const ERRORS = ["invalid_input", "unauthorized", "forbidden", "not_found", "conflict", "provider_rejected", "quota_exceeded", "rate_limited", "upstream_unavailable", "timeout"];

const dealOf = (d: any) => ({
  dealId: d.id, title: d.title ?? "", status: d.status, value: d.value ?? 0, currency: d.currency ?? "", personId: d.person_id ?? null, orgId: d.org_id ?? null,
  pipelineId: d.pipeline_id, stageId: d.stage_id, ownerId: d.owner_id, addTime: d.add_time, updateTime: d.update_time ?? null, customFields: d.custom_fields ?? {},
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, cursor } = await list(ctx, "/api/v2/deals", ERRORS, {
    status: input.status?.join(","), pipeline_id: input.pipelineId, stage_id: input.stageId, person_id: input.personId, org_id: input.orgId, owner_id: input.ownerId,
    updated_since: input.updatedSince, limit: input.limit ?? 100, cursor: input.cursor,
  });
  return { deals: (data ?? []).map(dealOf), cursor };
}
