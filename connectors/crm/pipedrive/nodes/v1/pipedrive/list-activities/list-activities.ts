// pipedrive/list-activities@1: Lists activities, the first due first.
import { list, type Ctx } from "../lib/pipedrive.ts";

type Input = {
  done?: boolean;
  dealId?: number;
  personId?: number;
  orgId?: number;
  ownerId?: number;
  updatedSince?: string;
  limit?: number;
  cursor?: string;
};
type Output = {
  activities: { activityId: number; subject: string; type: string; done: boolean; dueDate: string | null; dueTime: string | null; dealId: number | null; personId: number | null; orgId: number | null; ownerId: number; note: string | null }[];
  cursor: string | null;
};

const ERRORS = ["invalid_input", "unauthorized", "forbidden", "not_found", "conflict", "provider_rejected", "quota_exceeded", "rate_limited", "upstream_unavailable", "timeout"];

const activityOf = (x: any) => ({
  activityId: x.id, subject: x.subject ?? "", type: x.type ?? "", done: Boolean(x.done), dueDate: x.due_date || null, dueTime: x.due_time || null,
  dealId: x.deal_id ?? null, personId: x.person_id ?? null, orgId: x.org_id ?? null, ownerId: x.owner_id, note: x.note || null,
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, cursor } = await list(ctx, "/api/v2/activities", ERRORS, {
    done: input.done, deal_id: input.dealId, person_id: input.personId, org_id: input.orgId, owner_id: input.ownerId, updated_since: input.updatedSince,
    sort_by: "due_date", limit: input.limit ?? 100, cursor: input.cursor,
  });
  return { activities: (data ?? []).map(activityOf), cursor };
}
