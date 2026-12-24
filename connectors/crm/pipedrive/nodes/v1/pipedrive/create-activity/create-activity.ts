// pipedrive/create-activity@1: Schedules a call, meeting, task or email with a person or about a deal.
// Pipedrive takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, defined, type Ctx } from "../lib/pipedrive.ts";

type Input = {
  subject: string;
  type?: string;
  dueDate?: string;
  dueTime?: string;
  duration?: string;
  dealId?: number;
  personId?: number;
  orgId?: number;
  ownerId?: number;
  note?: string;
  done?: boolean;
};
type Output = { status: "created" | "maybe_created"; activityId?: number };

const ERRORS = ["invalid_input", "unauthorized", "forbidden", "not_found", "conflict", "provider_rejected", "quota_exceeded", "rate_limited", "upstream_unavailable", "timeout"];

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const body = defined({
    subject: input.subject, type: input.type ?? "task", due_date: input.dueDate, due_time: input.dueTime, duration: input.duration, deal_id: input.dealId, org_id: input.orgId,
    participants: input.personId === undefined ? undefined : [{ person_id: input.personId, primary: true }], owner_id: input.ownerId, note: input.note, done: input.done,
  });
  const activity = await call(ctx, "POST", "/api/v2/activities", ERRORS, { body });
  return { status: "created", activityId: activity.id };
}
