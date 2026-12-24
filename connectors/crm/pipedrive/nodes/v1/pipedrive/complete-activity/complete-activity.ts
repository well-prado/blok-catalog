// pipedrive/complete-activity@1: Marks an activity done, or not done again.
import { call, defined, type Ctx } from "../lib/pipedrive.ts";

type Input = { activityId: number; done?: boolean; note?: string };
type Output = {
  activityId: number;
  subject: string;
  type: string;
  done: boolean;
  dueDate: string | null;
  dueTime: string | null;
  dealId: number | null;
  personId: number | null;
  orgId: number | null;
  ownerId: number;
  note: string | null;
};

const ERRORS = ["invalid_input", "unauthorized", "forbidden", "not_found", "conflict", "provider_rejected", "quota_exceeded", "rate_limited", "upstream_unavailable", "timeout"];

const activityOf = (x: any) => ({
  activityId: x.id, subject: x.subject ?? "", type: x.type ?? "", done: Boolean(x.done), dueDate: x.due_date || null, dueTime: x.due_time || null,
  dealId: x.deal_id ?? null, personId: x.person_id ?? null, orgId: x.org_id ?? null, ownerId: x.owner_id, note: x.note || null,
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  return activityOf(await call(ctx, "PATCH", `/api/v2/activities/${input.activityId}`, ERRORS, { body: defined({ done: input.done ?? true, note: input.note }) }));
}
